import posixpath
from fastapi import status

from app.core.database import DatabaseManager
from app.core.dependencies import AuthenticatedProfile
from app.core.exceptions import ApiError
from app.modules.runtimes.schemas import RuntimeTemplateOut, WorkspaceFileOut

RUNTIME_TEMPLATES: list[RuntimeTemplateOut] = [
    RuntimeTemplateOut(
        id="node-express-api",
        runtime="node",
        title="Node.js + Express Starter Server (/node WebContainer)",
        description="Boot a live Node.js HTTP server inside WebContainer with package.json & hot reload.",
        files={
            "package.json": '{\n  "name": "smartlearn-node-api",\n  "type": "module",\n  "scripts": { "start": "node index.mjs" },\n  "dependencies": { "express": "^4.21.2" }\n}\n',
            "index.mjs": "import express from 'express';\nconst app = express();\napp.use(express.json());\napp.get('/', (_req, res) => res.json({ ok: true, runtime: 'Node WebContainer' }));\napp.listen(3000, () => console.log('Node server listening on http://localhost:3000'));\n",
        },
    ),
    RuntimeTemplateOut(
        id="python-fastapi-venv",
        runtime="python_fastapi",
        title="Python 3.12 + FastAPI Swagger /docs (.venv Ready)",
        description="Practice REST routing, Pydantic v2 validation, and OpenAPI Swagger /docs inside Pyodide or local .venv.",
        files={
            "requirements.txt": "fastapi>=0.116.0\nuvicorn[standard]>=0.34.0\npydantic>=2.11.0\n",
            "main.py": 'from fastapi import FastAPI\nfrom pydantic import BaseModel\n\napp = FastAPI(title="SmartLearn Runtime API", version="1.0.0")\n\nclass Item(BaseModel):\n    name: str\n\n@app.get("/health")\ndef health():\n    return {"status": "healthy", "docs": "/docs"}\n',
        },
    ),
]


def sanitize_workspace_path(raw_path: str) -> str:
    cleaned = raw_path.strip().replace("\\", "/")
    if not cleaned or "\x00" in cleaned or cleaned.startswith("/") or ":" in cleaned.split("/")[0]:
        raise ApiError(status.HTTP_400_BAD_REQUEST, "INVALID_PATH", "Invalid workspace path.")
    normalized = posixpath.normpath(cleaned)
    if normalized in {".", ".."} or normalized.startswith("../") or "/../" in normalized:
        raise ApiError(status.HTTP_400_BAD_REQUEST, "PATH_TRAVERSAL_BLOCKED", "Path traversal is forbidden.")
    return normalized


async def list_workspace_files(db: DatabaseManager, profile: AuthenticatedProfile) -> list[WorkspaceFileOut]:
    if db.pool is None:
        return []
    async with db.connection() as conn:
        rows = await conn.fetch(
            """
            SELECT id, path, kind, COALESCE(content, '') AS content, updated_at
            FROM public.student_workspace_files
            WHERE student_id = $1
            ORDER BY kind ASC, path ASC
            LIMIT 250
            """,
            profile.id,
        )
    return [
        WorkspaceFileOut(
            id=r["id"],
            path=r["path"],
            kind=r["kind"],
            content=r["content"],
            updated_at=r["updated_at"],
        )
        for r in rows
    ]


async def upsert_workspace_file(
    db: DatabaseManager,
    profile: AuthenticatedProfile,
    raw_path: str,
    kind: str,
    content: str,
) -> WorkspaceFileOut:
    safe_path = sanitize_workspace_path(raw_path)
    normalized_kind = "directory" if kind == "dir" else kind
    if db.pool is None:
        raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE", "Database unavailable.")

    async with db.connection() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO public.student_workspace_files (student_id, path, kind, content)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (student_id, path)
            DO UPDATE SET kind = EXCLUDED.kind, content = EXCLUDED.content, updated_at = NOW()
            RETURNING id, path, kind, content, updated_at
            """,
            profile.id,
            safe_path,
            normalized_kind,
            content,
        )
    return WorkspaceFileOut(
        id=row["id"],
        path=row["path"],
        kind=row["kind"],
        content=row["content"],
        updated_at=row["updated_at"],
    )


async def delete_workspace_file(
    db: DatabaseManager,
    profile: AuthenticatedProfile,
    raw_path: str,
) -> str:
    safe_path = sanitize_workspace_path(raw_path)
    if db.pool is None:
        raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE", "Database unavailable.")

    async with db.connection() as conn:
        deleted = await conn.fetchrow(
            """
            DELETE FROM public.student_workspace_files
            WHERE student_id = $1 AND path = $2
            RETURNING path
            """,
            profile.id,
            safe_path,
        )
    if not deleted:
        raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Workspace file not found.")
    return deleted["path"]

