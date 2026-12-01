import datetime as dt
import os
from enum import Enum
from itertools import count

import jwt
from fastapi import Depends, FastAPI, HTTPException, Response, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from passlib.context import CryptContext
from pydantic import BaseModel, Field

SECRET = os.environ.get("JWT_SECRET", "smartlearn-dev-jwt-secret-change-me-32b")
ALGO = "HS256"

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2 = OAuth2PasswordBearer(tokenUrl="/login")
app = FastAPI(title="Project 4: Mini Blog with Roles (RBAC)", version="1.0.0")


class Role(str, Enum):
    admin = "admin"
    author = "author"
    reader = "reader"


users: dict[str, dict] = {}
posts: dict[int, dict] = {}
next_post_id = count(1)


class UserIn(BaseModel):
    username: str = Field(min_length=3, max_length=30)
    password: str = Field(min_length=8)


class PostIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1)


def make_token(username: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    claims = {"sub": username, "iat": now, "exp": now + dt.timedelta(hours=1)}
    return jwt.encode(claims, SECRET, algorithm=ALGO)


def current_user(token: str = Depends(oauth2)) -> dict:
    try:
        payload = jwt.decode(token, SECRET, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    record = users.get(payload["sub"])
    if record is None:
        raise HTTPException(status_code=401, detail="User no longer exists")
    return {"username": payload["sub"], "role": record["role"]}


def require_roles(*allowed: Role):
    def checker(user: dict = Depends(current_user)) -> dict:
        if user["role"] not in allowed:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return checker


@app.post("/register", status_code=201, tags=["auth"])
def register(data: UserIn):
    if data.username in users:
        raise HTTPException(status_code=409, detail="Username taken")
    # First-user-is-admin bootstrap (for local practice only; never in production!)
    role = Role.admin if not users else Role.reader
    users[data.username] = {"password_hash": pwd.hash(data.password), "role": role}
    return {"username": data.username, "role": role}


@app.post("/login", tags=["auth"])
def login(form: OAuth2PasswordRequestForm = Depends()):
    record = users.get(form.username)
    if record is None or not pwd.verify(form.password, record["password_hash"]):
        raise HTTPException(status_code=401, detail="Wrong username or password")
    return {"access_token": make_token(form.username), "token_type": "bearer"}


@app.put("/users/{username}/role", tags=["admin"])
def set_role(username: str, role: Role, user: dict = Depends(require_roles(Role.admin))):
    if username not in users:
        raise HTTPException(status_code=404, detail="User not found")
    users[username]["role"] = role
    return {"username": username, "role": role}


@app.post("/posts", status_code=201, tags=["posts"])
def create_post(data: PostIn, user: dict = Depends(require_roles(Role.admin, Role.author))):
    pid = next(next_post_id)
    posts[pid] = {"id": pid, "author": user["username"], **data.model_dump()}
    return posts[pid]


@app.get("/posts", tags=["posts"])
def list_posts(user: dict = Depends(current_user)):
    return list(posts.values())


@app.delete("/posts/{post_id}", status_code=204, tags=["posts"])
def delete_post(post_id: int, user: dict = Depends(current_user)):
    post = posts.get(post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="Post not found")
    is_owner = post["author"] == user["username"]
    if user["role"] != Role.admin and not is_owner:
        raise HTTPException(status_code=403, detail="Not allowed to delete this post")
    del posts[post_id]
    return Response(status_code=204)

