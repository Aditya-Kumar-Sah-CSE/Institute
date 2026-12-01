from fastapi import APIRouter, FastAPI

users_router = APIRouter(prefix="/users", tags=["users"])


@users_router.get("/")
def list_users():
    return [
        {"id": 1, "name": "Asha", "role": "admin"},
        {"id": 2, "name": "Ravi", "role": "student"},
    ]


@users_router.get("/{user_id}")
def get_user(user_id: int, verbose: bool = False):
    return {"user_id": user_id, "verbose": verbose}


app = FastAPI(
    title="Chapter 4 Demo — FastAPI Routes & APIRouter",
    description="Interactive Swagger UI at /docs, ReDoc at /redoc, OpenAPI schema at /openapi.json",
    version="1.0.0",
)


@app.get("/", tags=["health"])
def root():
    return {"message": "Hello FastAPI", "docs": "/docs", "redoc": "/redoc", "openapi": "/openapi.json"}


app.include_router(users_router)

