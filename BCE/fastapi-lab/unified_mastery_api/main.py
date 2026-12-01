"""Unified FastAPI Backend Mastery Capstone API.

Combines Volume 1 (APIRouter, Pydantic v2 extra='forbid', PyJWT, Passlib bcrypt,
Middleware, CORS, RBAC + IDOR ownership) and Volume 2 Projects 1-5 + Challenges,
serving complete interactive Swagger UI (/docs), ReDoc (/redoc), and /openapi.json.
"""

from contextlib import asynccontextmanager
import datetime as dt
from enum import Enum
from itertools import count
import os
import secrets
import sqlite3
import string
import time
from typing import Annotated, Iterator

import jwt
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from passlib.context import CryptContext
from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl

DB_PATH = os.environ.get("UNIFIED_DB_PATH", "unified_lab.db")
SECRET = os.environ.get("JWT_SECRET", "smartlearn-dev-jwt-secret-change-me-32b")
ALGO = "HS256"

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2 = OAuth2PasswordBearer(tokenUrl="/auth/login")

# Shared stores
notes_store: dict[int, dict] = {}
next_note_id = count(1)

users_store: dict[str, dict] = {}
revoked_tokens: set[str] = set()
bookmarks_store: dict[int, dict] = {}
next_bookmark_id = count(1)

posts_store: dict[int, dict] = {}
next_post_id = count(1)

short_links: dict[str, dict] = {}
ALPHABET = string.ascii_letters + string.digits


class Role(str, Enum):
    admin = "admin"
    author = "author"
    reader = "reader"


def get_db() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """CREATE TABLE IF NOT EXISTS todos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            done INTEGER NOT NULL DEFAULT 0,
            due_date TEXT)"""
    )
    conn.commit()
    conn.close()
    yield


app = FastAPI(
    title="FastAPI & Python Backend Mastery — Unified Capstone API",
    description=(
        "Complete hands-on FastAPI backend uniting Notes CRUD, SQLite Todos, "
        "JWT + bcrypt Bookmark Manager, RBAC Mini Blog, and 307 Redirect URL Shortener."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://institute-ashen.vercel.app",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def add_process_time(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time"] = f"{time.perf_counter() - start:.6f}"
    return response


@app.get("/", tags=["system"])
def health_root():
    return {
        "service": "FastAPI & Python Backend Mastery",
        "status": "ok",
        "swagger_ui": "/docs",
        "redoc": "/redoc",
        "openapi_schema": "/openapi.json",
    }


# ── Auth & Security Helpers ───────────────────────────────────────────────────
def make_token(subject: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    claims = {"sub": subject, "iat": now, "exp": now + dt.timedelta(hours=1)}
    return jwt.encode(claims, SECRET, algorithm=ALGO)


def current_user(token: str = Depends(oauth2)) -> dict:
    if token in revoked_tokens:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been logged out",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        payload = jwt.decode(token, SECRET, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    rec = users_store.get(payload["sub"])
    if rec is None:
        raise HTTPException(status_code=401, detail="User no longer exists")
    return {"email": payload["sub"], "role": rec["role"], "token": token}


def require_roles(*allowed: Role):
    def checker(user: dict = Depends(current_user)) -> dict:
        if user["role"] not in allowed:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return checker


# ── Auth Router ───────────────────────────────────────────────────────────────
auth_router = APIRouter(prefix="/auth", tags=["Auth & JWT"])


class RegisterIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: str = Field(min_length=8)


class UserPublic(BaseModel):
    email: EmailStr
    role: Role


@auth_router.post("/register", response_model=UserPublic, status_code=201)
def register(data: RegisterIn):
    if data.email in users_store:
        raise HTTPException(status_code=409, detail="Email already registered")
    role = Role.admin if not users_store else Role.reader
    users_store[data.email] = {"password_hash": pwd.hash(data.password), "role": role}
    return {"email": data.email, "role": role}


@auth_router.post("/login")
def login(form: OAuth2PasswordRequestForm = Depends()):
    record = users_store.get(form.username)
    if record is None or not pwd.verify(form.password, record["password_hash"]):
        raise HTTPException(status_code=401, detail="Wrong email or password")
    return {"access_token": make_token(form.username), "token_type": "bearer"}


@auth_router.get("/me", response_model=UserPublic)
def read_me(user: dict = Depends(current_user)):
    return {"email": user["email"], "role": user["role"]}


@auth_router.post("/logout")
def logout(user: dict = Depends(current_user)):
    revoked_tokens.add(user["token"])
    return {"logged_out": True}


@auth_router.put("/users/{email}/role", response_model=UserPublic)
def promote_user(email: str, role: Role, _admin: dict = Depends(require_roles(Role.admin))):
    if email not in users_store:
        raise HTTPException(status_code=404, detail="User not found")
    users_store[email]["role"] = role
    return {"email": email, "role": role}


# ── Project 1: Notes CRUD Router ──────────────────────────────────────────────
notes_router = APIRouter(prefix="/notes", tags=["Project 1: Notes CRUD"])


class NoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=100)
    body: str = ""


class NotePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=100)
    body: str | None = None


class NoteOut(NoteIn):
    id: int
    created_at: str


def note_or_404(note_id: int) -> dict:
    if note_id not in notes_store:
        raise HTTPException(status_code=404, detail="Note not found")
    return notes_store[note_id]


@notes_router.post("/", response_model=NoteOut, status_code=201)
def create_note(note: NoteIn):
    nid = next(next_note_id)
    notes_store[nid] = {
        "id": nid,
        **note.model_dump(),
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    return notes_store[nid]


@notes_router.get("/search", response_model=list[NoteOut])
def search_notes(q: Annotated[str, Query(min_length=1)]):
    term = q.lower()
    return [n for n in notes_store.values() if term in n["title"].lower()]


@notes_router.get("/", response_model=list[NoteOut])
def list_notes():
    return list(notes_store.values())


@notes_router.get("/{note_id}", response_model=NoteOut)
def read_note(note_id: int):
    return note_or_404(note_id)


@notes_router.put("/{note_id}", response_model=NoteOut)
def replace_note(note_id: int, note: NoteIn):
    existing = note_or_404(note_id)
    notes_store[note_id] = {"id": note_id, **note.model_dump(), "created_at": existing["created_at"]}
    return notes_store[note_id]


@notes_router.patch("/{note_id}", response_model=NoteOut)
def update_note(note_id: int, changes: NotePatch):
    note = note_or_404(note_id)
    payload = changes.model_dump(exclude_unset=True)
    if "title" in payload and payload["title"] is None:
        raise HTTPException(status_code=422, detail="title cannot be null")
    note.update(payload)
    return note


@notes_router.delete("/{note_id}", status_code=204)
def delete_note(note_id: int):
    note_or_404(note_id)
    del notes_store[note_id]
    return Response(status_code=204)


# ── Project 2: Todo SQLite Router ─────────────────────────────────────────────
todos_router = APIRouter(prefix="/todos", tags=["Project 2: Todo SQLite"])


class TodoIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    due_date: str | None = None


class TodoPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    done: bool | None = None
    due_date: str | None = None


class TodoOut(BaseModel):
    id: int
    title: str
    done: bool
    due_date: str | None = None


def row_to_todo(row: sqlite3.Row) -> TodoOut:
    return TodoOut(id=row["id"], title=row["title"], done=bool(row["done"]), due_date=row["due_date"])


def todo_or_404(conn: sqlite3.Connection, todo_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM todos WHERE id = ?", (todo_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Todo not found")
    return row


@todos_router.post("/", response_model=TodoOut, status_code=201)
def create_todo(todo: TodoIn, conn: sqlite3.Connection = Depends(get_db)):
    cur = conn.execute("INSERT INTO todos (title, due_date) VALUES (?, ?)", (todo.title, todo.due_date))
    conn.commit()
    return row_to_todo(todo_or_404(conn, cur.lastrowid))


@todos_router.get("/stats")
def todo_stats(conn: sqlite3.Connection = Depends(get_db)):
    done_count = conn.execute("SELECT COUNT(*) FROM todos WHERE done = 1").fetchone()[0]
    pending_count = conn.execute("SELECT COUNT(*) FROM todos WHERE done = 0").fetchone()[0]
    return {"done": done_count, "not_done": pending_count, "total": done_count + pending_count}


@todos_router.get("/", response_model=list[TodoOut])
def list_todos(done: bool | None = None, conn: sqlite3.Connection = Depends(get_db)):
    if done is None:
        rows = conn.execute("SELECT * FROM todos ORDER BY id").fetchall()
    else:
        rows = conn.execute("SELECT * FROM todos WHERE done = ? ORDER BY id", (int(done),)).fetchall()
    return [row_to_todo(r) for r in rows]


@todos_router.get("/{todo_id}", response_model=TodoOut)
def read_todo(todo_id: int, conn: sqlite3.Connection = Depends(get_db)):
    return row_to_todo(todo_or_404(conn, todo_id))


@todos_router.patch("/{todo_id}", response_model=TodoOut)
def update_todo(todo_id: int, patch: TodoPatch, conn: sqlite3.Connection = Depends(get_db)):
    row = todo_or_404(conn, todo_id)
    data = patch.model_dump(exclude_unset=True)
    title = data.get("title") or row["title"]
    done = bool(row["done"]) if data.get("done") is None else data["done"]
    due_date = data["due_date"] if "due_date" in data else row["due_date"]
    conn.execute("UPDATE todos SET title = ?, done = ?, due_date = ? WHERE id = ?", (title, int(done), due_date, todo_id))
    conn.commit()
    return row_to_todo(todo_or_404(conn, todo_id))


@todos_router.delete("/{todo_id}", status_code=204)
def delete_todo(todo_id: int, conn: sqlite3.Connection = Depends(get_db)):
    todo_or_404(conn, todo_id)
    conn.execute("DELETE FROM todos WHERE id = ?", (todo_id,))
    conn.commit()
    return Response(status_code=204)


# ── Project 3: Private Bookmarks Router ───────────────────────────────────────
bookmarks_router = APIRouter(prefix="/bookmarks", tags=["Project 3: Private Bookmarks"])


class BookmarkIn(BaseModel):
    url: HttpUrl
    title: str = Field(min_length=1, max_length=200)
    tags: list[str] = Field(default_factory=list)


@bookmarks_router.post("/", status_code=201)
def add_bookmark(bm: BookmarkIn, user: dict = Depends(current_user)):
    bid = next(next_bookmark_id)
    item = {
        "id": bid,
        "owner": user["email"],
        "url": str(bm.url),
        "title": bm.title,
        "tags": bm.tags,
    }
    bookmarks_store[bid] = item
    return item


@bookmarks_router.get("/")
def list_bookmarks(tag: str | None = None, user: dict = Depends(current_user)):
    mine = [b for b in bookmarks_store.values() if b["owner"] == user["email"]]
    if tag:
        mine = [b for b in mine if tag in b["tags"]]
    return mine


@bookmarks_router.delete("/{bm_id}", status_code=204)
def remove_bookmark(bm_id: int, user: dict = Depends(current_user)):
    item = bookmarks_store.get(bm_id)
    if item is None or item["owner"] != user["email"]:
        raise HTTPException(status_code=404, detail="Bookmark not found")
    del bookmarks_store[bm_id]
    return Response(status_code=204)


# ── Project 4: RBAC Mini Blog Router ──────────────────────────────────────────
blog_router = APIRouter(prefix="/posts", tags=["Project 4: RBAC Mini Blog"])


class PostIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1)
    is_draft: bool = False


class PostPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    content: str | None = Field(default=None, min_length=1)
    is_draft: bool | None = None


@blog_router.post("/", status_code=201)
def create_post(data: PostIn, user: dict = Depends(require_roles(Role.admin, Role.author))):
    pid = next(next_post_id)
    posts_store[pid] = {"id": pid, "author": user["email"], **data.model_dump()}
    return posts_store[pid]


@blog_router.get("/")
def list_posts(user: dict = Depends(current_user)):
    if user["role"] == Role.reader:
        return [p for p in posts_store.values() if not p["is_draft"]]
    return list(posts_store.values())


@blog_router.patch("/{post_id}")
def edit_own_post(post_id: int, patch: PostPatch, user: dict = Depends(require_roles(Role.admin, Role.author))):
    post = posts_store.get(post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="Post not found")
    if post["author"] != user["email"] and user["role"] != Role.admin:
        raise HTTPException(status_code=403, detail="Not your post")
    post.update(patch.model_dump(exclude_unset=True))
    return post


@blog_router.delete("/{post_id}", status_code=204)
def delete_post(post_id: int, user: dict = Depends(current_user)):
    post = posts_store.get(post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="Post not found")
    is_owner = post["author"] == user["email"]
    if user["role"] != Role.admin and not is_owner:
        raise HTTPException(status_code=403, detail="Not allowed to delete this post")
    del posts_store[post_id]
    return Response(status_code=204)


# ── Project 5: URL Shortener Router ───────────────────────────────────────────
short_router = APIRouter(prefix="/short", tags=["Project 5: URL Shortener"])


class ShortenIn(BaseModel):
    url: HttpUrl
    custom_code: str | None = Field(default=None, min_length=3, max_length=24, pattern="^[A-Za-z0-9_-]+$")
    expires_at: dt.datetime | None = None


def generate_code(length: int = 6) -> str:
    while True:
        code = "".join(secrets.choice(ALPHABET) for _ in range(length))
        if code not in short_links:
            return code


@short_router.post("/shorten", status_code=201)
def create_short_url(data: ShortenIn):
    if data.custom_code:
        if data.custom_code in short_links:
            raise HTTPException(status_code=409, detail="Custom code already taken")
        code = data.custom_code
    else:
        code = generate_code()
    short_links[code] = {
        "target": str(data.url),
        "clicks": 0,
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "expires_at": data.expires_at.isoformat() if data.expires_at else None,
    }
    return {"code": code, "short_path": f"/short/{code}"}


@short_router.get("/stats/{code}")
def short_stats(code: str):
    if code not in short_links:
        raise HTTPException(status_code=404, detail="Short link not found")
    return {"code": code, **short_links[code]}


@short_router.get("/{code}")
def follow_short_link(code: str):
    link = short_links.get(code)
    if link is None:
        raise HTTPException(status_code=404, detail="Short link not found")
    if link["expires_at"]:
        exp = dt.datetime.fromisoformat(link["expires_at"])
        if dt.datetime.now(dt.timezone.utc) >= exp:
            raise HTTPException(status_code=410, detail="Short link expired")
    link["clicks"] += 1
    return RedirectResponse(url=link["target"], status_code=307)


app.include_router(auth_router)
app.include_router(notes_router)
app.include_router(todos_router)
app.include_router(bookmarks_router)
app.include_router(blog_router)
app.include_router(short_router)

