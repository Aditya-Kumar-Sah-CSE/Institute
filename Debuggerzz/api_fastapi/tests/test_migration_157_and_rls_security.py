"""
Verification suite for Draft Migration 157 (public.institutions, public.message_deliveries,
public.security_audit_logs).

Does NOT connect to or mutate production Supabase. Parses the actual SQL draft and validates
privileges, RLS policies, ownership isolation, indexes, idempotency, and retention docs.
"""

from pathlib import Path
import re
import pytest

SQL_PATH = Path(__file__).resolve().parents[2] / "supabase" / "proposed" / "157_phase1_security_and_audit_logs.sql"


def _sql_text() -> str:
    assert SQL_PATH.exists(), f"Missing draft SQL file at {SQL_PATH}"
    return SQL_PATH.read_text(encoding="utf-8")


def test_migration_157_is_additive_idempotent_and_safe():
    sql = _sql_text()
    # Must never execute destructive DDL
    assert not re.search(r"\bDROP\s+(TABLE|SCHEMA|DATABASE|COLUMN)\b", sql, re.IGNORECASE)
    assert not re.search(r"\bTRUNCATE\s+TABLE\b", sql, re.IGNORECASE)
    assert "DELETE FROM" not in sql.upper()

    # Must use idempotent constructs
    assert "CREATE TABLE IF NOT EXISTS public.security_audit_logs" in sql
    assert sql.count("IF NOT EXISTS") >= 10
    assert sql.count("ENABLE ROW LEVEL SECURITY") == 3


def test_institutions_grants_and_rls_policies():
    sql = _sql_text()
    # Narrowed grants: anon read-only, no truncate/trigger/references for authenticated
    assert re.search(r"REVOKE ALL ON TABLE public\.institutions FROM PUBLIC,\s*anon;", sql)
    assert re.search(
        r"REVOKE INSERT,\s*UPDATE,\s*DELETE,\s*TRUNCATE,\s*REFERENCES,\s*TRIGGER ON TABLE public\.institutions FROM authenticated;",
        sql,
    )
    assert re.search(r"GRANT SELECT ON TABLE public\.institutions TO anon,\s*authenticated;", sql)

    # Active rows readable anonymously and by authenticated users (students/instructors/admins)
    assert "institutions_public_read_active" in sql
    assert "COALESCE(is_active, true) = true" in sql

    # Inactive read & writes restricted strictly to active super_admin / superadmin
    for pol in (
        "institutions_super_admin_read_all",
        "institutions_super_admin_insert",
        "institutions_super_admin_update",
        "institutions_super_admin_delete",
    ):
        assert pol in sql
    assert "lower(p.role) IN ('super_admin', 'superadmin')" in sql


def test_message_deliveries_privileges_and_ownership_isolation():
    sql = _sql_text()
    assert re.search(r"REVOKE ALL ON TABLE public\.message_deliveries FROM PUBLIC,\s*anon;", sql)
    assert re.search(
        r"REVOKE DELETE,\s*TRUNCATE,\s*REFERENCES,\s*TRIGGER ON TABLE public\.message_deliveries FROM authenticated;",
        sql,
    )
    assert re.search(r"GRANT SELECT,\s*INSERT,\s*UPDATE ON TABLE public\.message_deliveries TO authenticated;", sql)
    assert "idx_message_deliveries_user_updated" in sql

    # Ownership policies must bind user_id = auth.uid() and chat membership for mutations
    assert "message_deliveries_select_own" in sql
    assert "message_deliveries_insert_own" in sql
    assert "message_deliveries_update_own" in sql
    assert sql.count("user_id = auth.uid()") >= 4
    assert sql.count("public.is_chat_member(cm.conversation_id, auth.uid())") >= 2


def test_security_audit_logs_privileges_read_roles_indexes_and_retention():
    sql = _sql_text()
    # Explicit strict privileges: authenticated only SELECT (via super_admin RLS), no client writes/deletes
    assert re.search(r"REVOKE ALL ON TABLE public\.security_audit_logs FROM PUBLIC,\s*anon,\s*authenticated;", sql)
    assert re.search(r"GRANT SELECT ON TABLE public\.security_audit_logs TO authenticated;", sql)
    assert re.search(r"GRANT INSERT,\s*SELECT ON TABLE public\.security_audit_logs TO service_role;", sql)

    # Read restricted strictly to active super_admin / superadmin (matches /api/super-admin/audit-logs)
    assert "security_audit_logs_super_admin_read" in sql
    # Ensure no permissive write policy exists on security_audit_logs
    audit_section = sql.split("-- 3. Persistent Append-Only public.security_audit_logs")[1]
    assert "FOR INSERT" not in audit_section
    assert "FOR UPDATE" not in audit_section
    assert "FOR DELETE" not in audit_section
    assert "FOR ALL" not in audit_section

    # Performance indexes and retention docs present
    for idx_name in (
        "idx_security_audit_logs_created_at",
        "idx_security_audit_logs_actor",
        "idx_security_audit_logs_action_created",
        "idx_security_audit_logs_request_id",
    ):
        assert idx_name in sql
    assert "Retention" in sql and "180 days" in sql


# --- Behavioral policy model tests verifying role & ownership matrix ---

def _can_select_institution(role: str, status: str, is_active: bool) -> bool:
    if is_active:
        return True
    return role in {"super_admin", "superadmin"} and status == "active"


def _can_write_institution(role: str, status: str) -> bool:
    return role in {"super_admin", "superadmin"} and status == "active"


def _can_access_delivery(caller_uid: str | None, row_uid: str, is_member: bool, op: str) -> bool:
    if caller_uid is None or op == "DELETE":
        return False
    if caller_uid != row_uid:
        return False
    if op in {"INSERT", "UPDATE"}:
        return is_member
    return op == "SELECT"


def _can_access_audit_log(caller_role: str, caller_status: str, op: str) -> bool:
    if caller_role == "service_role" and op in {"SELECT", "INSERT"}:
        return True
    if op != "SELECT":
        return False
    return caller_role in {"super_admin", "superadmin"} and caller_status == "active"


@pytest.mark.parametrize(
    "role,status,is_active,expected_read,expected_write",
    [
        ("anon", "active", True, True, False),
        ("anon", "active", False, False, False),
        ("student", "active", True, True, False),
        ("instructor", "active", True, True, False),
        ("admin", "active", True, True, False),
        ("admin", "active", False, False, False),
        ("super_admin", "suspended", False, False, False),
        ("super_admin", "active", False, True, True),
        ("super_admin", "active", True, True, True),
    ],
)
def test_institutions_access_matrix(role, status, is_active, expected_read, expected_write):
    assert _can_select_institution(role, status, is_active) is expected_read
    assert _can_write_institution(role, status) is expected_write


def test_message_deliveries_ownership_matrix():
    assert _can_access_delivery(None, "user-a", True, "SELECT") is False
    assert _can_access_delivery("user-a", "user-a", False, "SELECT") is True
    assert _can_access_delivery("user-b", "user-a", True, "SELECT") is False
    assert _can_access_delivery("user-a", "user-a", False, "INSERT") is False
    assert _can_access_delivery("user-a", "user-a", True, "INSERT") is True
    assert _can_access_delivery("user-b", "user-a", True, "UPDATE") is False
    assert _can_access_delivery("user-a", "user-a", True, "DELETE") is False


@pytest.mark.parametrize(
    "role,status,op,expected",
    [
        ("anon", "active", "SELECT", False),
        ("student", "active", "SELECT", False),
        ("instructor", "active", "SELECT", False),
        ("admin", "active", "SELECT", False),
        ("developer", "active", "SELECT", False),
        ("super_admin", "suspended", "SELECT", False),
        ("super_admin", "active", "SELECT", True),
        ("super_admin", "active", "INSERT", False),
        ("super_admin", "active", "UPDATE", False),
        ("super_admin", "active", "DELETE", False),
        ("service_role", "active", "INSERT", True),
    ],
)
def test_audit_log_restriction_matrix(role, status, op, expected):
    assert _can_access_audit_log(role, status, op) is expected

