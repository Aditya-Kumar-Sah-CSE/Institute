"""Regression checks for Migration 160's SQL security contract.

These tests are local/static and do not connect to any Supabase project.
"""

from pathlib import Path
import re

SQL_PATH = (
    Path(__file__).resolve().parents[2]
    / "supabase"
    / "migrations"
    / "160_security_remediation_hardening.sql"
)


def _sql() -> str:
    assert SQL_PATH.is_file(), f"Missing migration: {SQL_PATH}"
    return SQL_PATH.read_text(encoding="utf-8")


def test_migration_160_is_transactional_idempotent_and_non_destructive():
    sql = _sql()
    assert re.search(r"\bBEGIN\s*;", sql, re.I)
    assert re.search(r"\bCOMMIT\s*;", sql, re.I)
    assert "CREATE SCHEMA IF NOT EXISTS internal" in sql
    assert "DROP TABLE" not in sql.upper()
    assert "DROP SCHEMA" not in sql.upper()
    assert "TRUNCATE" not in sql.upper()
    assert "DELETE FROM" not in sql.upper()


def test_profile_trigger_reverts_sensitive_fields_for_non_privileged_users():
    sql = _sql()
    trigger = sql.split("CREATE OR REPLACE FUNCTION public.protect_profile_fields()", 1)[1]
    trigger = trigger.split("$$;", 1)[0]
    for field in (
        "id", "role", "xp", "level", "status", "coins", "is_verified", "email",
        "institution_id", "instructor_id", "streak_days", "total_active_days",
        "last_active_at", "last_login_at",
    ):
        assert f"NEW.{field} := OLD.{field};" in trigger
    assert "super_admin" in trigger and "developer" in trigger
    assert "auth.uid() IS NOT DISTINCT FROM OLD.id" in trigger
    assert 'DROP POLICY IF EXISTS "Users can update own profile"' in sql
    assert "CREATE POLICY \"Users can update own profile\" ON public.profiles" in sql


def test_arbitrary_uuid_helpers_bind_subject_to_auth_uid_and_revoke_public_rpc():
    sql = _sql()
    helpers = (
        "is_chat_member", "is_chat_admin", "code_arena_is_battle_creator",
        "code_arena_is_battle_participant", "code_arena_is_battle_live_participant",
        "code_arena_can_join_battle",
    )
    assert "CREATE SCHEMA IF NOT EXISTS internal" in sql
    assert "GRANT USAGE ON SCHEMA internal TO authenticated, service_role" in sql
    assert "student_uuid IS DISTINCT FROM auth.uid()" in sql
    assert "user_uuid IS DISTINCT FROM auth.uid()" in sql
    assert "p_user_id IS DISTINCT FROM auth.uid()" in sql
    for helper in helpers:
        assert f"CREATE OR REPLACE FUNCTION internal.{helper}" in sql
        assert f"REVOKE ALL ON FUNCTION public.{helper}" in sql
        assert f"GRANT EXECUTE ON FUNCTION internal.{helper}" in sql
    assert "Enforce caller identity BEFORE taking any row lock" in sql


def test_chat_blocks_batch_access_and_sheet_counts_enforce_identity_and_null_safety():
    sql = _sql()
    block_fn = sql.split("CREATE OR REPLACE FUNCTION public.is_chat_blocked", 1)[1]
    assert "auth.uid() IS DISTINCT FROM user1 AND auth.uid() IS DISTINCT FROM user2" in block_fn
    batch_fn = sql.split("CREATE OR REPLACE FUNCTION public.has_batch_access", 1)[1]
    assert "IF auth.uid() IS NULL THEN" in batch_fn
    assert "COALESCE(user_batch = target_batch, FALSE)" in batch_fn
    assert "'super_admin'" in batch_fn and "'developer'" in batch_fn
    counts_fn = sql.split("CREATE OR REPLACE FUNCTION public.get_user_sheet_solved_counts", 1)[1]
    assert "p_user_id IS DISTINCT FROM auth.uid()" in counts_fn
    assert "USING ERRCODE = '42501'" in counts_fn
