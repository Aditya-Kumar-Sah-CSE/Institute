from fastapi import APIRouter, Depends, Query

from app.core.database import DatabaseManager
from app.core.dependencies import (
    AuthenticatedProfile,
    get_current_profile,
    get_db_manager,
    rate_limit,
)
from app.core.logging import request_id_ctx
from app.modules.runtimes.schemas import (
    RuntimeTemplateOut,
    UpsertWorkspaceFileRequest,
    WorkspaceFileOut,
)
from app.modules.runtimes.service import (
    RUNTIME_TEMPLATES,
    delete_workspace_file,
    list_workspace_files,
    upsert_workspace_file,
)
from app.shared.schemas.base import Envelope

router = APIRouter(prefix="/runtimes", tags=["runtimes"])


@router.get("/capabilities", response_model=Envelope[dict[str, object]])
async def get_runtime_capabilities() -> Envelope[dict[str, object]]:
    return Envelope(
        data={
            "node_playground": {
                "engine": "@webcontainer/api",
                "route": "/node",
                "isolation": "browser_webcontainer",
                "requires_cross_origin_isolation": True,
            },
            "python_hub": {
                "browser_engine": "pyodide_v0.29.5",
                "local_venv_lab": "fastapi-lab/.venv",
                "server_host_shell_enabled": False,
            },
        },
        requestId=request_id_ctx.get("-"),
    )


@router.get("/templates", response_model=Envelope[list[RuntimeTemplateOut]])
async def get_runtime_templates() -> Envelope[list[RuntimeTemplateOut]]:
    return Envelope(data=RUNTIME_TEMPLATES, requestId=request_id_ctx.get("-"))


@router.get(
    "/workspace/files",
    response_model=Envelope[list[WorkspaceFileOut]],
    dependencies=[rate_limit("workspace_list", limit=60, window_seconds=60)],
)
async def get_workspace_files(
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[WorkspaceFileOut]]:
    files = await list_workspace_files(db, profile)
    return Envelope(data=files, meta={"count": len(files)}, requestId=request_id_ctx.get("-"))


@router.put(
    "/workspace/files",
    response_model=Envelope[WorkspaceFileOut],
    dependencies=[rate_limit("workspace_write", limit=60, window_seconds=60)],
)
async def save_workspace_file(
    payload: UpsertWorkspaceFileRequest,
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[WorkspaceFileOut]:
    saved = await upsert_workspace_file(db, profile, payload.path, payload.kind, payload.content)
    return Envelope(data=saved, requestId=request_id_ctx.get("-"))


@router.delete(
    "/workspace/files",
    response_model=Envelope[dict[str, str]],
    dependencies=[rate_limit("workspace_delete", limit=40, window_seconds=60)],
)
async def remove_workspace_file(
    path: str = Query(min_length=1, max_length=180),
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[dict[str, str]]:
    deleted_path = await delete_workspace_file(db, profile, path)
    return Envelope(data={"deleted": deleted_path}, requestId=request_id_ctx.get("-"))
