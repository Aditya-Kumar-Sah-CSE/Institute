import os
import sqlite3
from contextlib import asynccontextmanager
from typing import Iterator

from fastapi import Depends, FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

DB_PATH = os.environ.get("TODO_DB_PATH", "todos.db")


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
            done INTEGER NOT NULL DEFAULT 0)"""
    )
    conn.commit()
    conn.close()
    yield


app = FastAPI(title="Project 2: Todo API with SQLite", lifespan=lifespan, version="1.0.0")


class TodoIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class TodoPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    done: bool | None = None


class TodoOut(BaseModel):
    id: int
    title: str
    done: bool


def to_out(row: sqlite3.Row) -> TodoOut:
    return TodoOut(id=row["id"], title=row["title"], done=bool(row["done"]))


def fetch_or_404(conn: sqlite3.Connection, todo_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM todos WHERE id = ?", (todo_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Todo not found")
    return row


@app.post("/todos", response_model=TodoOut, status_code=201, tags=["todos"])
def create_todo(todo: TodoIn, conn: sqlite3.Connection = Depends(get_db)):
    cur = conn.execute("INSERT INTO todos (title) VALUES (?)", (todo.title,))
    conn.commit()
    return to_out(fetch_or_404(conn, cur.lastrowid))


@app.get("/todos", response_model=list[TodoOut], tags=["todos"])
def list_todos(done: bool | None = None, conn: sqlite3.Connection = Depends(get_db)):
    if done is None:
        rows = conn.execute("SELECT * FROM todos ORDER BY id").fetchall()
    else:
        rows = conn.execute("SELECT * FROM todos WHERE done = ? ORDER BY id", (int(done),)).fetchall()
    return [to_out(r) for r in rows]


@app.get("/todos/{todo_id}", response_model=TodoOut, tags=["todos"])
def read_todo(todo_id: int, conn: sqlite3.Connection = Depends(get_db)):
    return to_out(fetch_or_404(conn, todo_id))


@app.patch("/todos/{todo_id}", response_model=TodoOut, tags=["todos"])
def update_todo(todo_id: int, patch: TodoPatch, conn: sqlite3.Connection = Depends(get_db)):
    row = fetch_or_404(conn, todo_id)
    data = patch.model_dump(exclude_unset=True)
    title = data.get("title") or row["title"]
    done = data.get("done")
    done = bool(row["done"]) if done is None else done
    conn.execute("UPDATE todos SET title = ?, done = ? WHERE id = ?", (title, int(done), todo_id))
    conn.commit()
    return to_out(fetch_or_404(conn, todo_id))


@app.delete("/todos/{todo_id}", status_code=204, tags=["todos"])
def delete_todo(todo_id: int, conn: sqlite3.Connection = Depends(get_db)):
    fetch_or_404(conn, todo_id)
    conn.execute("DELETE FROM todos WHERE id = ?", (todo_id,))
    conn.commit()
    return Response(status_code=204)

