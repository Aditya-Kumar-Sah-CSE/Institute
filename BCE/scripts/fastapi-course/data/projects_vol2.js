// Volume 2 Hands-on Projects (P1-P5) + Unified Capstone + Appendix for FastAPI & Python Backend Mastery

const fs = require('fs');
const path = require('path');

const LAB_ROOT = path.join('d:', 'smart learn', 'BCE', 'fastapi-lab');
const readLab = (rel) => fs.readFileSync(path.join(LAB_ROOT, rel), 'utf8');

const P1_CODE = readLab('project1_notes_api/main.py');
const P2_CODE = readLab('project2_todo_sqlite/main.py');
const P3_CODE = readLab('project3_bookmark_jwt/main.py');
const P4_CODE = readLab('project4_miniblog_rbac/main.py');
const P5_CODE = readLab('project5_url_shortener/main.py');
const CAPSTONE_CODE = readLab('unified_mastery_api/main.py');

const project1Lesson = {
  week: 4,
  title: 'P1: Notes API (In-Memory CRUD + Swagger /docs)',
  xp: 75,
  assignment: {
    title: 'Project 1 Submission: Notes API + Search & Timestamp Challenges',
    type: 'any',
    xp_reward: 80,
    requires_github: true,
    requires_deploy: false,
    description: 'Complete Project 1 Notes CRUD API plus the 3 Volume 2 Challenges (GET /notes/search?q=..., explicit null-title guard in PATCH, and created_at timestamp on NoteOut). Paste your code or submit a GitHub repo link.'
  },
  steps: [
    {
      id: 'p1-1',
      stepNumber: 1,
      kind: 'project_overview',
      badge: 'Project 1/5 • Blueprint',
      title: 'Project 1: Notes API (In-Memory CRUD + Full Swagger /docs)',
      keywords: ['NoteIn', 'NotePatch', 'NoteOut', 'get_or_404', 'exclude_unset=True', '201 / 204 / 404'],
      summary: 'Build a complete create, read, replace, patch, and delete API with live Swagger /docs verification.',
      definition: 'This application uses `NoteIn` (request body), `NotePatch` (optional fields), and `NoteOut` (server-assigned `id`), persisted in an in-memory dictionary with a shared `get_or_404()` helper. Click Run Server / Docs ▶ to exercise all 6 endpoints in Swagger UI!',
      sections: [
        {
          heading: 'What You Will Practice',
          points: [
            'Models -> Separate client input (NoteIn) from server output (NoteOut adding id)',
            'Full CRUD -> POST (201), GET list & single, PUT replace, PATCH exclude_unset, DELETE (204)',
            'Curl Lab -> Run every HTTP verb in Smart Terminal and inspect Swagger /docs & /openapi.json'
          ]
        }
      ],
      tableRows: [
        { col1: `curl -X POST http://127.0.0.1:8000/notes -H 'Content-Type: application/json' -d '{"title":"Shop","body":"milk"}'`, col2: 'Create note #1 (expect 201)', col3: 'POST' },
        { col1: 'curl http://127.0.0.1:8000/notes', col2: 'List all notes', col3: 'GET' },
        { col1: `curl -X PATCH http://127.0.0.1:8000/notes/1 -H 'Content-Type: application/json' -d '{"body":"bread"}'`, col2: 'Update only body (title kept)', col3: 'PATCH' },
        { col1: 'curl -i -X DELETE http://127.0.0.1:8000/notes/1', col2: 'Delete note #1 (expect 204)', col3: 'DELETE' },
        { col1: 'curl -i http://127.0.0.1:8000/notes/1', col2: 'Confirm note #1 removed (expect 404)', col3: 'GET 404' }
      ],
      starterCode: P1_CODE,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
client = TestClient(app)
r1 = client.post("/notes", json={"title": "Shop", "body": "milk"})
_check("POST /notes returns 201", lambda: r1.status_code == 201 or (_ for _ in ()).throw(AssertionError(f"Got {r1.status_code}")))
nid = r1.json().get("id")
_check("PATCH updates body only", lambda: client.patch(f"/notes/{nid}", json={"body": "bread"}).json()["title"] == "Shop" or (_ for _ in ()).throw(AssertionError("Title lost")))
_check("DELETE returns 204 & 404 afterwards", lambda: client.delete(f"/notes/{nid}").status_code == 204 and client.get(f"/notes/{nid}").status_code == 404 or (_ for _ in ()).throw(AssertionError("Delete lifecycle failed")))
`,
      runMode: 'fastapi'
    },
    {
      id: 'p1-2',
      stepNumber: 2,
      kind: 'project_milestone',
      badge: 'Challenges • Extend Project 1',
      title: 'Challenges: Search Endpoint, Explicit Null Guard & created_at',
      keywords: ['/notes/search?q=', 'created_at', '422 Null Guard', 'Route Ordering'],
      summary: 'Extend Project 1 with search filtering, null-title rejection, and UTC timestamps.',
      definition: 'Implement all 3 Volume 2 Challenges cleanly: (1) Place `GET /notes/search?q=...` BEFORE `/notes/{note_id}` so `"search"` isn’t parsed as `{note_id: int}`, (2) reject `{"title": null}` in PATCH with `422`, and (3) include UTC `created_at` on `NoteOut`.',
      hints: [
        { step: 1, text: 'Declare `@app.get("/notes/search")` above `@app.get("/notes/{note_id}")`!' },
        { step: 2, text: 'In PATCH, inspect `payload = changes.model_dump(exclude_unset=True)`; if `"title" in payload and payload["title"] is None`, raise 422.' }
      ],
      starterCode: `from datetime import datetime, timezone
from itertools import count
from fastapi import FastAPI, HTTPException, Query, Response
from pydantic import BaseModel, Field

app = FastAPI(title="Notes API + Challenges")
notes: dict[int, dict] = {}
next_id = count(1)

class NoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    body: str = ""

class NotePatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=100)
    body: str | None = None

class NoteOut(NoteIn):
    id: int
    created_at: str

def get_or_404(note_id: int) -> dict:
    if note_id not in notes:
        raise HTTPException(status_code=404, detail="Note not found")
    return notes[note_id]

@app.post("/notes", response_model=NoteOut, status_code=201)
def create_note(note: NoteIn):
    nid = next(next_id)
    # TODO 1: include created_at ISO string
    notes[nid] = {"id": nid, **note.model_dump(), "created_at": datetime.now(timezone.utc).isoformat()}
    return notes[nid]

# TODO 2: Add GET /notes/search?q=... matching case-insensitive title substring

@app.get("/notes/{note_id}", response_model=NoteOut)
def read_note(note_id: int):
    return get_or_404(note_id)

@app.patch("/notes/{note_id}", response_model=NoteOut)
def update_note(note_id: int, changes: NotePatch):
    note = get_or_404(note_id)
    data = changes.model_dump(exclude_unset=True)
    # TODO 3: Reject explicit null title if "title" in data and data["title"] is None
    note.update(data)
    return note
`,
      solutionCode: `from datetime import datetime, timezone
from itertools import count
from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field

app = FastAPI(title="Notes API + Challenges")
notes: dict[int, dict] = {}
next_id = count(1)

class NoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    body: str = ""

class NotePatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=100)
    body: str | None = None

class NoteOut(NoteIn):
    id: int
    created_at: str

def get_or_404(note_id: int) -> dict:
    if note_id not in notes:
        raise HTTPException(status_code=404, detail="Note not found")
    return notes[note_id]

@app.post("/notes", response_model=NoteOut, status_code=201)
def create_note(note: NoteIn):
    nid = next(next_id)
    notes[nid] = {"id": nid, **note.model_dump(), "created_at": datetime.now(timezone.utc).isoformat()}
    return notes[nid]

@app.get("/notes/search", response_model=list[NoteOut])
def search_notes(q: str = Query(min_length=1)):
    term = q.lower()
    return [n for n in notes.values() if term in n["title"].lower()]

@app.get("/notes/{note_id}", response_model=NoteOut)
def read_note(note_id: int):
    return get_or_404(note_id)

@app.patch("/notes/{note_id}", response_model=NoteOut)
def update_note(note_id: int, changes: NotePatch):
    note = get_or_404(note_id)
    data = changes.model_dump(exclude_unset=True)
    if "title" in data and data["title"] is None:
        raise HTTPException(status_code=422, detail="title cannot be null")
    note.update(data)
    return note
`,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
client = TestClient(app)
r = client.post("/notes", json={"title": "FastAPI Launch", "body": "docs"})
nid = r.json()["id"]
_check("NoteOut contains created_at", lambda: bool(r.json().get("created_at")) or (_ for _ in ()).throw(AssertionError("Missing created_at")))
_check("GET /notes/search?q=fast returns match", lambda: len(client.get("/notes/search?q=fast").json()) == 1 or (_ for _ in ()).throw(AssertionError("Search failed")))
_check("PATCH explicit title=null -> 422", lambda: client.patch(f"/notes/{nid}", json={"title": None}).status_code == 422 or (_ for _ in ()).throw(AssertionError("Null title accepted!")))
`,
      runMode: 'fastapi'
    }
  ]
};

const project2Lesson = {
  week: 4,
  title: 'P2: Todo API with SQLite, Lifespan & Inspectable DB',
  xp: 80,
  assignment: {
    title: 'Project 2 Submission: Persistent SQLite Todo API + /todos/stats',
    type: 'any',
    xp_reward: 85,
    requires_github: true,
    requires_deploy: false,
    description: 'Implement the SQLite Todo API with lifespan table initialization, yield get_db(), ? SQL injection protection, ?done filtering, plus Challenges (GET /todos/stats and due_date).'
  },
  steps: [
    {
      id: 'p2-1',
      stepNumber: 1,
      kind: 'project_overview',
      badge: 'Project 2/5 • Blueprint',
      title: 'Project 2: Todo API with SQLite & Live Table Browser',
      keywords: ['sqlite3', '@asynccontextmanager lifespan', 'get_db()', '? placeholders', 'conn.commit()', 'todos.db'],
      summary: 'Persist tasks in SQLite using lifespan table initialization, yield DB dependencies, and parameterized queries.',
      definition: 'Start the server and open the `SQLite` tab inside Swagger /docs to inspect `todos.db` schema and live table rows updating in real time as you `POST`, `PATCH`, and `DELETE` tasks!',
      tableRows: [
        { col1: `curl -X POST http://127.0.0.1:8000/todos -H 'Content-Type: application/json' -d '{"title":"Learn SQL"}'`, col2: 'Insert row into todos.db (201)', col3: 'SQLite INSERT' },
        { col1: "curl 'http://127.0.0.1:8000/todos?done=false'", col2: 'Filter unfinished todos via done=0', col3: 'Query param filter' },
        { col1: `curl -X PATCH http://127.0.0.1:8000/todos/1 -H 'Content-Type: application/json' -d '{"done":true}'`, col2: 'Mark todo #1 done (done=1)', col3: 'SQLite UPDATE' },
        { col1: "sqlite3 todos.db '.schema'", col2: 'Inspect live CREATE TABLE SQLite DDL', col3: 'CLI DB inspection' },
        { col1: "sqlite3 todos.db 'SELECT * FROM todos;'", col2: 'Query live SQLite rows from terminal', col3: 'CLI SELECT' }
      ],
      starterCode: P2_CODE,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
with TestClient(app) as client:
    r = client.post("/todos", json={"title": "Learn SQLite"})
    _check("POST /todos inserts & returns 201", lambda: r.status_code == 201 and r.json()["done"] is False or (_ for _ in ()).throw(AssertionError("Insert failed")))
    tid = r.json()["id"]
    _check("PATCH marks todo done=True", lambda: client.patch(f"/todos/{tid}", json={"done": True}).json()["done"] is True or (_ for _ in ()).throw(AssertionError("Patch failed")))
    _check("GET ?done=true finds item", lambda: any(t["id"] == tid for t in client.get("/todos?done=true").json()) or (_ for _ in ()).throw(AssertionError("Filter missed item")))
    _check("DELETE removes row (204)", lambda: client.delete(f"/todos/{tid}").status_code == 204 or (_ for _ in ()).throw(AssertionError("Delete failed")))
`,
      runMode: 'fastapi'
    },
    {
      id: 'p2-2',
      stepNumber: 2,
      kind: 'project_milestone',
      badge: 'Challenges • Extend Project 2',
      title: 'Challenges: /todos/stats Aggregation & due_date Column',
      keywords: ['COUNT(*)', '/todos/stats', 'due_date', 'SQLite Schema'],
      summary: 'Add an aggregation endpoint returning `{ done, not_done, total }` and optional `due_date` persistence.',
      definition: 'Declare `GET /todos/stats` BEFORE `/todos/{todo_id}`, add `due_date TEXT` to SQLite `CREATE TABLE` (`ALTER TABLE` safe helper if existing), and include `due_date` in `TodoIn`/`TodoPatch`/`TodoOut`.',
      starterCode: P2_CODE.replace(
        '@app.get("/todos/{todo_id}", response_model=TodoOut)',
        '# TODO: Add @app.get("/todos/stats") BEFORE /todos/{todo_id} returning {"done": ..., "not_done": ...}\n\n@app.get("/todos/{todo_id}", response_model=TodoOut)'
      ),
      solutionCode: `import sqlite3
from contextlib import asynccontextmanager
from typing import Iterator
from fastapi import Depends, FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

DB_PATH = "todos.db"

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
    cols = {r[1] for r in conn.execute("PRAGMA table_info(todos)").fetchall()}
    if "due_date" not in cols:
        conn.execute("ALTER TABLE todos ADD COLUMN due_date TEXT")
    conn.commit()
    conn.close()
    yield

app = FastAPI(title="Todo API + Challenges", lifespan=lifespan)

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

def to_out(row: sqlite3.Row) -> TodoOut:
    return TodoOut(id=row["id"], title=row["title"], done=bool(row["done"]), due_date=row["due_date"])

def fetch_or_404(conn: sqlite3.Connection, todo_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM todos WHERE id = ?", (todo_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Todo not found")
    return row

@app.post("/todos", response_model=TodoOut, status_code=201)
def create_todo(todo: TodoIn, conn: sqlite3.Connection = Depends(get_db)):
    cur = conn.execute("INSERT INTO todos (title, due_date) VALUES (?, ?)", (todo.title, todo.due_date))
    conn.commit()
    return to_out(fetch_or_404(conn, cur.lastrowid))

@app.get("/todos/stats")
def todo_stats(conn: sqlite3.Connection = Depends(get_db)):
    done_cnt = conn.execute("SELECT COUNT(*) FROM todos WHERE done = 1").fetchone()[0]
    pending_cnt = conn.execute("SELECT COUNT(*) FROM todos WHERE done = 0").fetchone()[0]
    return {"done": done_cnt, "not_done": pending_cnt, "total": done_cnt + pending_cnt}

@app.get("/todos/{todo_id}", response_model=TodoOut)
def read_todo(todo_id: int, conn: sqlite3.Connection = Depends(get_db)):
    return to_out(fetch_or_404(conn, todo_id))

@app.patch("/todos/{todo_id}", response_model=TodoOut)
def update_todo(todo_id: int, patch: TodoPatch, conn: sqlite3.Connection = Depends(get_db)):
    row = fetch_or_404(conn, todo_id)
    data = patch.model_dump(exclude_unset=True)
    title = data.get("title") or row["title"]
    done = bool(row["done"]) if data.get("done") is None else data["done"]
    due = data["due_date"] if "due_date" in data else row["due_date"]
    conn.execute("UPDATE todos SET title = ?, done = ?, due_date = ? WHERE id = ?", (title, int(done), due, todo_id))
    conn.commit()
    return to_out(fetch_or_404(conn, todo_id))
`,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
with TestClient(app) as client:
    r = client.post("/todos", json={"title": "Due task", "due_date": "2026-12-10"})
    _check("due_date persisted", lambda: r.json().get("due_date") == "2026-12-10" or (_ for _ in ()).throw(AssertionError("due_date missing")))
    stats = client.get("/todos/stats").json()
    _check("/todos/stats counts returned", lambda: "done" in stats and "not_done" in stats or (_ for _ in ()).throw(AssertionError(f"Got {stats}")))
`,
      runMode: 'fastapi'
    }
  ]
};

const project3Lesson = {
  week: 6,
  title: 'P3: Bookmark API with Login (JWT + Passlib + Privacy 404)',
  xp: 85,
  assignment: {
    title: 'Project 3 Submission: Authenticated Bookmark API + Tag/Logout Challenges',
    type: 'any',
    xp_reward: 90,
    requires_github: true,
    requires_deploy: false,
    description: 'Submit your JWT + bcrypt Bookmark API including EmailStr validation, HttpUrl bookmarks, 404 privacy isolation across owners, and Challenges (tags filter, POST /logout token blacklist, GET /me).'
  },
  steps: [
    {
      id: 'p3-1',
      stepNumber: 1,
      kind: 'project_overview',
      badge: 'Project 3/5 • Blueprint',
      title: 'Project 3: Private Bookmark API with Swagger Authorize 🔒',
      keywords: ['EmailStr', 'HttpUrl', 'OAuth2PasswordBearer', 'CryptContext', 'pyjwt', 'Privacy 404'],
      summary: 'Let users register & log in, then create, list, and delete private bookmarks using Bearer JWT tokens.',
      definition: 'Users authenticate via `POST /login` (`OAuth2PasswordRequestForm`) receiving an `HS256` JWT token. Every `/bookmarks` route requires `Depends(current_email)`, returning **404 instead of 403** if someone accesses another user’s bookmark so IDs never leak existence!',
      tableRows: [
        { col1: `curl -X POST http://127.0.0.1:8000/register -H 'Content-Type: application/json' -d '{"email":"a@test.com","password":"strongpass1"}'`, col2: 'Register account (hashed password, 201)', col3: 'Register' },
        { col1: `TOKEN=$(curl -s -X POST http://127.0.0.1:8000/login -d 'username=a@test.com&password=strongpass1')`, col2: 'Login & capture JWT into $TOKEN', col3: 'OAuth2 login' },
        { col1: `curl -X POST http://127.0.0.1:8000/bookmarks -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"url":"https://fastapi.tiangolo.com","title":"FastAPI docs"}'`, col2: 'Add private bookmark (201)', col3: 'Protected POST' },
        { col1: `curl -i http://127.0.0.1:8000/bookmarks`, col2: 'Missing token rejected (401)', col3: 'Unauthenticated' }
      ],
      starterCode: P3_CODE,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
client = TestClient(app)
_check("Duplicate registration returns 409", lambda: client.post("/register", json={"email": "u1@test.com", "password": "strongpass1"}).status_code == 201 and client.post("/register", json={"email": "u1@test.com", "password": "strongpass1"}).status_code == 409 or (_ for _ in ()).throw(AssertionError("409 check failed")))
client.post("/register", json={"email": "u2@test.com", "password": "strongpass1"})
tok1 = client.post("/login", data={"username": "u1@test.com", "password": "strongpass1"}).json()["access_token"]
tok2 = client.post("/login", data={"username": "u2@test.com", "password": "strongpass1"}).json()["access_token"]
bm_id = client.post("/bookmarks", json={"url": "https://fastapi.tiangolo.com", "title": "Docs"}, headers={"Authorization": f"Bearer {tok1}"}).json()["id"]
_check("User2 deleting User1 bookmark returns 404 (privacy)", lambda: client.delete(f"/bookmarks/{bm_id}", headers={"Authorization": f"Bearer {tok2}"}).status_code == 404 or (_ for _ in ()).throw(AssertionError("Privacy leak or wrong status")))
`,
      runMode: 'fastapi'
    },
    {
      id: 'p3-2',
      stepNumber: 2,
      kind: 'project_milestone',
      badge: 'Challenges • Extend Project 3',
      title: 'Challenges: Tag Filtering, POST /logout Blacklist & GET /me',
      keywords: ['tag filter', 'POST /logout', 'revoked_tokens', 'GET /me'],
      summary: 'Extend Bookmark API with bookmark tags filtering, JWT logout revocation, and a `/me` identity route.',
      definition: 'Add `tags: list[str] = []` to `BookmarkIn` + `GET /bookmarks?tag=python`, maintain `revoked_tokens: set[str]` checked inside `current_email`, add `POST /logout`, and expose `GET /me`.',
      starterCode: `import datetime as dt
import os
import jwt
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field, HttpUrl

SECRET = os.environ.get("JWT_SECRET", "dev-secret")
ALGO = "HS256"
pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2 = OAuth2PasswordBearer(tokenUrl="/login")
app = FastAPI(title="Bookmark API + Challenges")

users = {}
bookmarks = {}
revoked_tokens: set[str] = set()
next_id = 1

class UserIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)

class BookmarkIn(BaseModel):
    url: HttpUrl
    title: str = Field(min_length=1, max_length=200)
    tags: list[str] = Field(default_factory=list)

def current_email(token: str = Depends(oauth2)) -> str:
    # TODO 1: reject if token in revoked_tokens -> 401
    payload = jwt.decode(token, SECRET, algorithms=[ALGO])
    return payload["sub"]

# TODO 2: Add @app.get("/me"), @app.post("/logout"), and ?tag= filter on @app.get("/bookmarks")
`,
      solutionCode: `import datetime as dt
import os
import jwt
from fastapi import Depends, FastAPI, HTTPException, Response, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field, HttpUrl

SECRET = os.environ.get("JWT_SECRET", "dev-secret")
ALGO = "HS256"
pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2 = OAuth2PasswordBearer(tokenUrl="/login")
app = FastAPI(title="Bookmark API + Challenges")

users: dict[str, dict] = {}
bookmarks: dict[int, dict] = {}
revoked_tokens: set[str] = set()
next_id = 1

class UserIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)

class BookmarkIn(BaseModel):
    url: HttpUrl
    title: str = Field(min_length=1, max_length=200)
    tags: list[str] = Field(default_factory=list)

def make_token(email: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    return jwt.encode({"sub": email, "iat": now, "exp": now + dt.timedelta(hours=1)}, SECRET, algorithm=ALGO)

def current_auth(token: str = Depends(oauth2)) -> tuple[str, str]:
    if token in revoked_tokens:
        raise HTTPException(status_code=401, detail="Token logged out", headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = jwt.decode(token, SECRET, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token", headers={"WWW-Authenticate": "Bearer"})
    return payload["sub"], token

@app.post("/register", status_code=201)
def register(data: UserIn):
    if data.email in users:
        raise HTTPException(409, "Email already registered")
    users[data.email] = {"password_hash": pwd.hash(data.password)}
    return {"email": data.email}

@app.post("/login")
def login(form: OAuth2PasswordRequestForm = Depends()):
    rec = users.get(form.username)
    if rec is None or not pwd.verify(form.password, rec["password_hash"]):
        raise HTTPException(401, "Wrong email or password")
    return {"access_token": make_token(form.username), "token_type": "bearer"}

@app.get("/me")
def me(auth=Depends(current_auth)):
    return {"email": auth[0]}

@app.post("/logout")
def logout(auth=Depends(current_auth)):
    revoked_tokens.add(auth[1])
    return {"logged_out": True}

@app.post("/bookmarks", status_code=201)
def add_bookmark(bm: BookmarkIn, auth=Depends(current_auth)):
    global next_id
    item = {"id": next_id, "owner": auth[0], "url": str(bm.url), "title": bm.title, "tags": bm.tags}
    bookmarks[next_id] = item
    next_id += 1
    return item

@app.get("/bookmarks")
def list_bookmarks(tag: str | None = None, auth=Depends(current_auth)):
    mine = [b for b in bookmarks.values() if b["owner"] == auth[0]]
    return [b for b in mine if tag in b["tags"]] if tag else mine
`,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
client = TestClient(app)
client.post("/register", json={"email": "t@test.com", "password": "strongpass1"})
tok = client.post("/login", data={"username": "t@test.com", "password": "strongpass1"}).json()["access_token"]
h = {"Authorization": f"Bearer {tok}"}
client.post("/bookmarks", json={"url": "https://python.org", "title": "Py", "tags": ["python"]}, headers=h)
client.post("/bookmarks", json={"url": "https://sqlite.org", "title": "SQLite", "tags": ["db"]}, headers=h)
_check("GET /me returns logged-in email", lambda: client.get("/me", headers=h).json()["email"] == "t@test.com" or (_ for _ in ()).throw(AssertionError("/me failed")))
_check("GET /bookmarks?tag=python filters cleanly", lambda: len(client.get("/bookmarks?tag=python", headers=h).json()) == 1 or (_ for _ in ()).throw(AssertionError("Tag filter failed")))
_check("POST /logout revokes active JWT", lambda: client.post("/logout", headers=h).status_code == 200 and client.get("/me", headers=h).status_code == 401 or (_ for _ in ()).throw(AssertionError("Blacklist failed")))
`,
      runMode: 'fastapi'
    }
  ]
};

const project4Lesson = {
  week: 7,
  title: 'P4: Mini Blog with Roles (RBAC, Bootstrap Admin & Ownership)',
  xp: 85,
  assignment: {
    title: 'Project 4 Submission: Role-Based Mini Blog + Draft/Edit Challenges',
    type: 'any',
    xp_reward: 90,
    requires_github: true,
    requires_deploy: false,
    description: 'Implement Role Enum (admin, author, reader), fresh DB role lookup per request, require_roles() enforcement, owner-or-admin deletion, plus PATCH own-post editing & unpublished drafts challenge.'
  },
  steps: [
    {
      id: 'p4-1',
      stepNumber: 1,
      kind: 'project_overview',
      badge: 'Project 4/5 • Blueprint',
      title: 'Project 4: Mini Blog with Roles (RBAC) & Immediate Demotion',
      keywords: ['Role(str, Enum)', 'require_roles(*allowed)', 'Fresh DB Role Lookup', '403 Forbidden', 'Owner-or-Admin'],
      summary: 'Assign admin, author, and reader roles enforced by reusable Depends() checkers and owner-or-admin checks.',
      definition: 'The JWT carries ONLY `sub` (username); `current_user()` looks up the user’s live role in `users` on every request so role promotions/demotions take effect immediately rather than waiting for token expiration. (First registered user becomes admin for learning—never ship auto-admin bootstrap in production!)',
      tableRows: [
        { col1: `curl -X POST http://127.0.0.1:8000/register -H 'Content-Type: application/json' -d '{"username":"boss","password":"adminpass1"}'`, col2: '1st registered user becomes admin', col3: 'Bootstrap admin' },
        { col1: `curl -X POST http://127.0.0.1:8000/register -H 'Content-Type: application/json' -d '{"username":"ravi","password":"readerpass1"}'`, col2: '2nd user registered as reader', col3: 'Role.reader' },
        { col1: `ADMIN=$(curl -s -X POST http://127.0.0.1:8000/login -d 'username=boss&password=adminpass1')`, col2: 'Store admin token into $ADMIN', col3: 'Admin JWT' },
        { col1: `curl -X PUT 'http://127.0.0.1:8000/users/ravi/role?role=author' -H "Authorization: Bearer $ADMIN"`, col2: 'Admin promotes ravi to author', col3: 'Immediate role change' }
      ],
      starterCode: P4_CODE,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
client = TestClient(app)
r_admin = client.post("/register", json={"username": "boss1", "password": "adminpass1"})
r_reader = client.post("/register", json={"username": "ravi1", "password": "readerpass1"})
_check("1st user admin, 2nd user reader", lambda: r_admin.json()["role"] == "admin" and r_reader.json()["role"] == "reader" or (_ for _ in ()).throw(AssertionError("Bootstrap failed")))
t_admin = client.post("/login", data={"username": "boss1", "password": "adminpass1"}).json()["access_token"]
t_ravi = client.post("/login", data={"username": "ravi1", "password": "readerpass1"}).json()["access_token"]
_check("Reader cannot create post (403)", lambda: client.post("/posts", json={"title": "Hi", "content": "x"}, headers={"Authorization": f"Bearer {t_ravi}"}).status_code == 403 or (_ for _ in ()).throw(AssertionError("Reader allowed to post!")))
client.put("/users/ravi1/role?role=author", headers={"Authorization": f"Bearer {t_admin}"})
_check("Promoted author creates post immediately (201)", lambda: client.post("/posts", json={"title": "Hi", "content": "ok"}, headers={"Authorization": f"Bearer {t_ravi}"}).status_code == 201 or (_ for _ in ()).throw(AssertionError("Role promotion not live")))
`,
      runMode: 'fastapi'
    }
  ]
};

const project5Lesson = {
  week: 8,
  title: 'P5: URL Shortener with Cryptographic Codes & 307 Redirects',
  xp: 80,
  assignment: {
    title: 'Project 5 Submission: URL Shortener API + Custom Code & Expiry 410 Challenges',
    type: 'any',
    xp_reward: 85,
    requires_github: true,
    requires_deploy: false,
    description: 'Submit your URL Shortener using secrets.choice(), /stats/{code} placed before /{code}, RedirectResponse(status_code=307), plus Challenges (optional custom_code returning 409 on conflict + expires_at returning 410 Gone).'
  },
  steps: [
    {
      id: 'p5-1',
      stepNumber: 1,
      kind: 'project_overview',
      badge: 'Project 5/5 • Blueprint',
      title: 'Project 5: URL Shortener, Route Ordering & 307 Location Redirects',
      keywords: ['secrets.choice', 'RedirectResponse', 'status_code=307', 'Location Header', 'Route Ordering', '410 Gone'],
      summary: 'Generate unpredictable short codes with `secrets`, order `/stats/{code}` before `/{code}`, and track clicks across 307 redirects.',
      definition: 'Always define `/stats/{code}` BEFORE catch-all `/{code}`—FastAPI evaluates paths top-to-bottom. Use `secrets.choice()` (cryptographically strong) rather than `random.choice()`. Execute `GET /{code}` in Swagger with `Follow Redirects (-L)` unchecked to observe `307 Temporary Redirect` and `Location:` header!',
      tableRows: [
        { col1: `curl -X POST http://127.0.0.1:8000/shorten -H 'Content-Type: application/json' -d '{"url":"https://fastapi.tiangolo.com"}'`, col2: 'Create 6-char short link (201)', col3: 'Returns { code, short_path }' },
        { col1: 'curl -i http://127.0.0.1:8000/doesnotexist', col2: 'Unknown code returns 404 Not Found', col3: '404' }
      ],
      starterCode: P5_CODE,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
client = TestClient(app)
code = client.post("/shorten", json={"url": "https://fastapi.tiangolo.com"}).json()["code"]
redir = client.get(f"/{code}", follow_redirects=False)
_check("GET /{code} returns 307 + Location header", lambda: redir.status_code == 307 and "fastapi.tiangolo.com" in redir.headers.get("location", "") or (_ for _ in ()).throw(AssertionError(f"Got {redir.status_code}")))
_check("GET /stats/{code} increments click count", lambda: client.get(f"/stats/{code}").json()["clicks"] == 1 or (_ for _ in ()).throw(AssertionError("Click counter mismatch")))
`,
      runMode: 'fastapi'
    },
    {
      id: 'p5-2',
      stepNumber: 2,
      kind: 'project_milestone',
      badge: 'Challenges • Extend Project 5',
      title: 'Challenges: Custom Code (409 Conflict) & Expiration (410 Gone)',
      keywords: ['custom_code', '409 Conflict', 'expires_at', '410 Gone'],
      summary: 'Allow optional custom codes (reject duplicates with 409) and enforce expiration timestamps returning 410 Gone.',
      definition: 'Extend `ShortenIn` with `custom_code: str | None = None` and `expires_at: datetime | None = None`. Reject duplicate `custom_code` with `409 Conflict`, and raise `HTTPException(410, "Link expired")` if current UTC time is past `expires_at`.',
      starterCode: `import secrets, string
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, HttpUrl

app = FastAPI(title="URL Shortener + Challenges")
ALPHABET = string.ascii_letters + string.digits
links: dict[str, dict] = {}

class ShortenIn(BaseModel):
    url: HttpUrl
    custom_code: str | None = None
    expires_at: datetime | None = None

@app.post("/shorten", status_code=201)
def shorten(data: ShortenIn):
    # TODO 1: If data.custom_code is taken -> 409; else generate random code & store expires_at
    return {}

@app.get("/stats/{code}")
def stats(code: str):
    if code not in links:
        raise HTTPException(404, "Not found")
    return {"code": code, **links[code]}

@app.get("/{code}")
def follow(code: str):
    link = links.get(code)
    if not link:
        raise HTTPException(404, "Not found")
    # TODO 2: If expires_at is in the past -> raise HTTPException(410, "Short link expired")
    link["clicks"] += 1
    return RedirectResponse(url=link["target"], status_code=307)
`,
      solutionCode: `import secrets, string
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, HttpUrl

app = FastAPI(title="URL Shortener + Challenges")
ALPHABET = string.ascii_letters + string.digits
links: dict[str, dict] = {}

class ShortenIn(BaseModel):
    url: HttpUrl
    custom_code: str | None = None
    expires_at: datetime | None = None

def new_code(length: int = 6) -> str:
    while True:
        code = "".join(secrets.choice(ALPHABET) for _ in range(length))
        if code not in links:
            return code

@app.post("/shorten", status_code=201)
def shorten(data: ShortenIn):
    if data.custom_code:
        if data.custom_code in links:
            raise HTTPException(409, "Custom code already taken")
        code = data.custom_code
    else:
        code = new_code()
    links[code] = {
        "target": str(data.url),
        "clicks": 0,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "expires_at": data.expires_at.isoformat() if data.expires_at else None,
    }
    return {"code": code, "short_path": f"/{code}"}

@app.get("/stats/{code}")
def stats(code: str):
    if code not in links:
        raise HTTPException(404, "Not found")
    return {"code": code, **links[code]}

@app.get("/{code}")
def follow(code: str):
    link = links.get(code)
    if not link:
        raise HTTPException(404, "Not found")
    if link["expires_at"]:
        exp = datetime.fromisoformat(link["expires_at"])
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) >= exp:
            raise HTTPException(410, "Short link expired")
    link["clicks"] += 1
    return RedirectResponse(url=link["target"], status_code=307)
`,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
client = TestClient(app)
_check("Custom code rejects duplicate with 409", lambda: client.post("/shorten", json={"url": "https://example.com", "custom_code": "mycode"}).status_code == 201 and client.post("/shorten", json={"url": "https://example.com", "custom_code": "mycode"}).status_code == 409 or (_ for _ in ()).throw(AssertionError("409 check failed")))
client.post("/shorten", json={"url": "https://example.com", "custom_code": "old", "expires_at": "2020-01-01T00:00:00Z"})
_check("Expired link returns 410 Gone", lambda: client.get("/old", follow_redirects=False).status_code == 410 or (_ for _ in ()).throw(AssertionError("Expected 410")))
`,
      runMode: 'fastapi'
    }
  ]
};

const capstoneLesson = {
  week: 8,
  title: 'Capstone: Unified FastAPI System (All Routers + Swagger /docs)',
  xp: 100,
  assignment: {
    title: 'Capstone Submission: Unified Modular FastAPI Portfolio Backend',
    type: 'github',
    xp_reward: 120,
    requires_github: true,
    requires_deploy: true,
    description: 'Assemble all 5 services (Notes, Todo SQLite, Auth + Bookmarks JWT, RBAC Mini Blog, URL Shortener) behind APIRouter prefixes, Timing Middleware, CORS, and Swagger /docs + ReDoc.'
  },
  steps: [
    {
      id: 'cap-1',
      stepNumber: 1,
      kind: 'project_overview',
      badge: 'Capstone • Full Production API',
      title: 'Unified Backend API: 6 APIRouters + Middleware + Swagger /docs',
      keywords: ['APIRouter', 'CORSMiddleware', 'X-Process-Time', 'OAuth2 Bearer', 'SQLite', 'OpenAPI 3.1'],
      summary: 'Boot the entire 5-in-1 FastAPI backend and test every single API router in Swagger UI /docs!',
      definition: 'This complete production architecture mounts `auth_router`, `notes_router`, `todos_router`, `bookmarks_router`, `blog_router`, and `short_router` onto one FastAPI app with CORS, `X-Process-Time` middleware, SQLite lifespan setup, and unified OAuth2 Authorize 🔒.',
      starterCode: CAPSTONE_CODE,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
with TestClient(app) as client:
    _check("Swagger /docs, /redoc & /openapi.json healthy", lambda: client.get("/docs").status_code == 200 and client.get("/redoc").status_code == 200 and len(client.get("/openapi.json").json()["paths"]) >= 18 or (_ for _ in ()).throw(AssertionError("Swagger checks failed")))
    _check("Timing middleware X-Process-Time header present", lambda: "x-process-time" in client.get("/").headers or (_ for _ in ()).throw(AssertionError("Missing timing header")))
    _check("Notes CRUD & SQLite /todos/stats operational", lambda: client.post("/notes/", json={"title": "Capstone", "body": "ok"}).status_code == 201 and client.post("/todos/", json={"title": "Verify"}).status_code == 201 and client.get("/todos/stats").json()["total"] >= 1 or (_ for _ in ()).throw(AssertionError("CRUD/SQLite failed")))
`,
      runMode: 'fastapi'
    }
  ]
};

function makeAppendixLesson(meta, mcqs) {
  return {
    week: 8,
    title: 'Appendix: FastAPI Cheatsheet, Security Audit & 105-MCQ Key',
    xp: 45,
    steps: [
      {
        id: 'app-1',
        stepNumber: 1,
        kind: 'checklist',
        badge: 'Appendix 1/2 • Security Gate',
        title: '7-Point Production Readiness & Security Checklist',
        keywords: ['.venv', 'JWT_SECRET', 'HS256', 'bcrypt', 'extra="forbid"', 'IDOR', 'Swagger /docs'],
        summary: 'Verify every production guardrail before shipping FastAPI services.',
        sections: [
          {
            heading: 'Production Security Checklist',
            points: meta.checklist.map((c, idx) => `Gate ${idx + 1} -> ${c}`)
          },
          {
            heading: 'Official Documentation References',
            points: meta.freeResources.map((r) => `${r.name} -> ${r.desc} (${r.url})`)
          }
        ],
        runMode: 'none'
      },
      {
        id: 'app-2',
        stepNumber: 2,
        kind: 'overview',
        badge: 'Appendix 2/2 • 105 MCQ Key',
        title: 'Complete 105 MCQ Answer Key & Explanations (Vol. 1 + Vol. 2)',
        keywords: ['105 MCQs', 'Vol 1 (1-80)', 'Vol 2 (81-105)', 'Course MCQs Tab'],
        summary: 'Attempt the interactive Course MCQs tab on the course page first, then audit answers below.',
        tableRows: mcqs.map((m) => ({
          col1: `Q${m.num} (${m.correct_option})`,
          col2: m.category,
          col3: m.explanation
        })),
        runMode: 'none'
      }
    ]
  };
}

module.exports = {
  projectsVol2: [project1Lesson, project2Lesson, project3Lesson, project4Lesson, project5Lesson, capstoneLesson],
  makeAppendixLesson
};

