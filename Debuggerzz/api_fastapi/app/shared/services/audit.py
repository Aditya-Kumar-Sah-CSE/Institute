import json
import logging
from uuid import UUID

from app.core.database import DatabaseManager
from app.core.logging import request_id_ctx

logger = logging.getLogger("security.audit")


async def record_audit_event(
    db: DatabaseManager,
    *,
    actor_id: UUID | None,
    actor_email: str | None,
    action: str,
    target: str,
    old_value: dict | None = None,
    new_value: dict | None = None,
    ip_address: str | None = None,
) -> None:
    """
    Persists security audit events into PostgreSQL public.security_audit_logs when present,
    while always emitting structured JSON audit logs.
    """
    req_id = request_id_ctx.get("-")
    logger.info(
        json.dumps(
            {
                "event": "AUDIT",
                "actor_id": str(actor_id) if actor_id else None,
                "action": action,
                "target": target,
                "request_id": req_id,
            }
        )
    )
    if db.pool is None:
        return

    try:
        async with db.connection() as conn:
            await conn.execute(
                """
                INSERT INTO public.security_audit_logs (
                  actor_id, actor_email, action, target, old_value, new_value, ip_address, request_id
                )
                VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)
                """,
                actor_id,
                actor_email,
                action,
                target,
                json.dumps(old_value) if old_value is not None else None,
                json.dumps(new_value) if new_value is not None else None,
                ip_address,
                req_id,
            )
    except Exception as exc:
        # Graceful if proposed SQL 157 has not yet been applied
        logger.debug("Audit table insert deferred (%s)", type(exc).__name__)

