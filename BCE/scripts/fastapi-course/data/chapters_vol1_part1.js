// Volume 1 Chapters 1-5 + Orientation (Weeks 1-3) for FastAPI & Python Backend Mastery

function makeOrientationSteps(meta) {
  return [
    {
      id: 'w1-0-1',
      stepNumber: 1,
      kind: 'overview',
      badge: 'Module 1/3 • Blueprint',
      title: 'Welcome to FastAPI & Python Backend Mastery',
      keywords: ['FastAPI', 'Swagger /docs', 'Pydantic v2', 'JWT Auth', 'RBAC', 'SQLite'],
      summary: 'Master production Python backend APIs across 10 chapters, 5 complete projects, live Swagger /docs, and 105 verified MCQs.',
      definition: 'This hands-on course runs real Python 3, FastAPI ASGI servers, Swagger UI (/docs), ReDoc (/redoc), OpenAPI schemas, and SQLite databases directly inside your browser workspace—and ships with a runnable local .venv lab (`BCE/fastapi-lab`).',
      examples: [
        {
          title: 'Quick Live FastAPI Server + Swagger /docs Test',
          language: 'python',
          code: `from fastapi import FastAPI

app = FastAPI(
    title="SmartLearn FastAPI Sandbox",
    description="Your live backend server powering /docs and /redoc",
    version="1.0.0",
)

@app.get("/", tags=["health"])
def root():
    return {
        "message": "Hello FastAPI!",
        "swagger_ui": "/docs",
        "redoc": "/redoc",
        "openapi": "/openapi.json",
    }

@app.get("/greet/{name}", tags=["greetings"])
def greet_developer(name: str, excited: bool = False):
    text = f"Welcome to FastAPI, {name}"
    return {"greeting": text + ("!" if excited else ".")}
`,
          explanation: 'Click "Load in IDE ->" and "Run Server / Docs" to boot FastAPI inside your browser. Then open Swagger /docs, expand `GET /greet/{name}`, click Execute, or run `curl -i http://127.0.0.1:8000/greet/Asha?excited=true` in Smart Terminal.'
        }
      ],
      sections: [
        {
          heading: 'What You Will Build Practically',
          points: [
            'Vol 1 (Ch 1-10) -> Python type hints, REST semantics, HTTP verbs, APIRouter, Pydantic v2, PyJWT, Passlib bcrypt, Middleware & RBAC',
            'Vol 2 (5 Projects) -> Notes CRUD API, Todo SQLite API, Bookmark JWT Auth API, Mini Blog RBAC & URL Shortener (307 Redirects)',
            'Swagger & Virtual Env -> Real .venv workflows + live Swagger UI (/docs), ReDoc (/redoc), /openapi.json & SQLite Inspector'
          ]
        }
      ],
      starterCode: `from fastapi import FastAPI\n\napp = FastAPI(title="SmartLearn FastAPI Sandbox", version="1.0.0")\n\n@app.get("/")\ndef root():\n    return {"message": "Hello FastAPI", "docs": "/docs"}\n`,
      testScript: `from fastapi.testclient import TestClient
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})
client = TestClient(app)
_check("GET / returns 200 JSON", lambda: client.get("/").status_code == 200 or (_ for _ in ()).throw(AssertionError("Expected 200")))
_check("GET /docs renders Swagger UI", lambda: client.get("/docs").status_code == 200 or (_ for _ in ()).throw(AssertionError("Swagger /docs missing")))
_check("GET /openapi.json exports schema", lambda: "paths" in client.get("/openapi.json").json() or (_ for _ in ()).throw(AssertionError("Missing paths")))
`,
      runMode: 'fastapi',
      analysisFocus: 'Course overview and first live FastAPI Swagger UI launch'
    },
    {
      id: 'w1-0-2',
      stepNumber: 2,
      kind: 'concept',
      badge: 'Module 2/3 • Virtual Env Lab',
      title: 'Setting Up .venv & Package Isolation (Interactive Terminal)',
      keywords: ['python3 -m venv .venv', 'activate', 'pip install', 'requirements.txt', 'uvicorn'],
      summary: 'Isolate project dependencies using Python virtual environments before installing FastAPI, Uvicorn, PyJWT & Passlib.',
      definition: 'A virtual environment gives every Python backend project its own packages and versions so upgrading one project never breaks another. Practice every setup command below directly in the Smart Terminal tab!',
      syntax: `python3 -m venv .venv\nsource .venv/bin/activate      # macOS/Linux\n.venv\\Scripts\\activate        # Windows PowerShell/CMD\npip install fastapi uvicorn\npython3 -m pip freeze > requirements.txt`,
      tableRows: [
        { col1: 'python3 --version', col2: 'Check active Python interpreter version', col3: 'Python 3.12+' },
        { col1: 'python3 -m venv .venv', col2: 'Create isolated virtual env folder', col3: '~/workspace/.venv' },
        { col1: 'source .venv/bin/activate', col2: 'Activate .venv (macOS/Linux shell)', col3: 'Prompt shows (.venv)' },
        { col1: 'pip install fastapi uvicorn', col2: 'Install FastAPI & ASGI server into .venv', col3: 'Isolated packages' },
        { col1: 'pip install pyjwt passlib[bcrypt] email-validator python-multipart', col2: 'Install auth, email & form packages', col3: 'Full backend stack' },
        { col1: 'python3 -m pip freeze > requirements.txt', col2: 'Pin installed package versions to disk', col3: 'Saved in workspace' },
        { col1: 'uvicorn main:app --reload', col2: 'Start FastAPI ASGI server from Smart Terminal', col3: 'Serves /docs & /openapi.json' },
        { col1: 'deactivate', col2: 'Exit active virtual environment', col3: 'Restores default prompt' }
      ],
      sections: [
        { heading: 'How to Use This Course', points: meta.howToUse }
      ],
      runMode: 'fastapi',
      starterCode: `from fastapi import FastAPI\n\napp = FastAPI(title="Virtual Env Ready API")\n\n@app.get("/health")\ndef health():\n    return {"env": ".venv", "status": "healthy"}\n`,
      analysisFocus: 'Virtual environment isolation and uvicorn setup'
    },
    {
      id: 'w1-0-3',
      stepNumber: 3,
      kind: 'overview',
      badge: 'Module 3/3 • 8-Week Plan',
      title: '8-Week Practical Curriculum Roadmap & 105 MCQs',
      keywords: ['8 Weeks', '10 Chapters', '5 Projects', 'Capstone', '105 MCQs'],
      summary: 'Follow the syllabus week by week in the left sidebar—theory first, live Swagger lab second, curl verification third.',
      tableRows: meta.studyPlan.map((w) => ({
        col1: `Week ${w.week}`,
        col2: w.focus,
        col3: w.output,
      })),
      runMode: 'none'
    }
  ];
}

const chapter1Lesson = {
  week: 1,
  title: '1. Python Fundamentals for FastAPI',
  xp: 45,
  assignment: {
    title: 'Week 1 Lab: Typed Models, Comprehensions & Async Coroutine',
    type: 'code',
    xp_reward: 40,
    requires_github: false,
    requires_deploy: false,
    description: 'Write typed Python code combining: (1) an Account class with deposit(), (2) an even-square comprehension [n * n for n in nums if n % 2 == 0], and (3) an async def fetch(n: int) coroutine executed via asyncio.run().'
  },
  steps: [
    {
      id: 'ch1-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/4',
      title: 'Variables, PEP 484 Type Hints & f-Strings',
      keywords: ['int', 'float', 'str', 'bool', 'None', 'f-strings', 'PEP 484'],
      summary: 'Write clear typed Python variables and f-strings that FastAPI inspects automatically.',
      definition: 'Python is dynamically typed: a name binds to an object and the object carries its type. PEP 484 type hints document intent for mypy and are read by FastAPI at runtime to validate HTTP parameters and generate OpenAPI schemas.',
      syntax: `name: str = "Asha"\nage: int = 24\nscore: float = 98.5\nactive: bool = True\nprint(f"{name} is {age} years old")`,
      examples: [
        {
          title: 'Example 1: Scalar Types & Type Hints',
          language: 'python',
          code: `name: str = "Asha"
age: int = 24
gpa: float = 9.2
is_active: bool = True
mentor: str | None = None

print(f"{name} is {age} years old")
print("type(3.0):", type(3.0))
print("type(age):", type(age))`,
          explanation: 'A literal with a decimal point like `3.0` is `<class \'float\'>`. Note that Python ignores annotations at runtime—FastAPI uses them explicitly during route inspection.'
        },
        {
          title: 'Example 2: Typed Function with Defaults',
          language: 'python',
          code: `def greet(name: str, excited: bool = False) -> str:
    msg = f"Hello, {name}"
    return msg + "!" if excited else msg

print(greet("Ravi"))
print(greet("Ravi", excited=True))
x = 4
print(f"{x + 1}")`,
          explanation: 'Inside `{x + 1}`, Python evaluates the arithmetic expression to `5` before formatting into string `"5"`.'
        }
      ],
      keyPoints: [
        'Scalars -> int, float, str, bool, and None form Python core scalar types',
        'f-Strings -> Evaluate expressions directly inside `{...}` cleanly',
        'PEP 484 -> Type hints are not enforced by CPython automatically, but FastAPI & mypy rely on them'
      ],
      starterCode: `name: str = "Asha"\nage: int = 24\nprint(f"{name} is {age} years old")\nprint(type(3.0))\n`,
      runMode: 'python',
      analysisFocus: 'Python scalar types, f-strings and PEP 484 type hints'
    },
    {
      id: 'ch1-2',
      stepNumber: 2,
      kind: 'concept',
      badge: 'Concept 2/4',
      title: 'Lists, Dicts, Comprehensions & Safe .get()',
      keywords: ['list', 'dict', 'comprehension', '.get()', 'KeyError'],
      summary: 'Filter and transform JSON-like collections safely using list comprehensions and dict.get().',
      definition: 'Lists store ordered mutable sequences; dicts map keys to JSON-compatible values. List comprehensions transform & filter collections in one expression, while `d.get(key, default)` prevents `KeyError` crashes when reading optional fields.',
      syntax: `squares = [n * n for n in nums if n % 2 == 0]\nemail = user.get("email", "not set")`,
      examples: [
        {
          title: 'Comprehensions & Safe Dict Access',
          language: 'python',
          code: `nums = [0, 1, 2, 3, 4]
evens = [n for n in range(5) if n % 2 == 0]
squares = [n * n for n in [1, 2, 3, 4] if n % 2 == 0]

user = {"id": 1, "role": "admin"}
print("Even range:", evens)
print("Even squares:", squares)
print("Email safely:", user.get("email", "not set"))`,
          explanation: '`range(5)` produces `0..4`, yielding `[0, 2, 4]`. `user.get("email", "not set")` safely returns `"not set"` instead of raising `KeyError`.'
        }
      ],
      runMode: 'python',
      starterCode: `nums = [1, 2, 3, 4, 5, 6]\neven_squares = [n * n for n in nums if n % 2 == 0]\nprint("Even squares:", even_squares)\n`,
      analysisFocus: 'Python list comprehensions and dict.get()'
    },
    {
      id: 'ch1-3',
      stepNumber: 3,
      kind: 'concept',
      badge: 'Concept 3/4',
      title: 'Classes, Objects & Async / Await Coroutines',
      keywords: ['class', '__init__', 'async def', 'await', 'asyncio.run'],
      summary: 'Model domain entities with classes and write non-blocking I/O coroutines with async/await.',
      definition: 'Classes bundle state and methods (Pydantic models extend classes with validation). `async def` defines a coroutine; `await` suspends I/O waits so FastAPI’s ASGI event loop can handle concurrent requests.',
      syntax: `class Account:\n    def __init__(self, owner: str, balance: float = 0.0):\n        self.owner = owner\n        self.balance = balance\n\nasync def fetch(n: int) -> int:\n    await asyncio.sleep(0.05)\n    return n * 2`,
      examples: [
        {
          title: 'Account Class + asyncio.run() Coroutine',
          language: 'python',
          code: `import asyncio

class Account:
    def __init__(self, owner: str, balance: float = 0.0):
        self.owner = owner
        self.balance = balance

    def deposit(self, amount: float) -> None:
        self.balance += amount

acc = Account("Asha", 100.0)
acc.deposit(50.0)
print(f"{acc.owner} balance: {acc.balance}")

async def fetch(n: int) -> int:
    await asyncio.sleep(0.05)
    return n * 2

print("asyncio.run(fetch(5)) =>", asyncio.run(fetch(5)))`,
          explanation: '`await asyncio.sleep(0.05)` pauses `fetch` without blocking the event loop, returning `10` once resolved.'
        }
      ],
      tableRows: [
        { col1: 'python3 --version', col2: 'Show installed Python version', col3: 'Terminal check' },
        { col1: 'python3 -m venv .venv', col2: 'Create virtual env in .venv', col3: 'Isolate deps' },
        { col1: 'source .venv/bin/activate', col2: 'Activate venv on macOS/Linux', col3: '(.venv) prompt' },
        { col1: 'python3 -c "print(\'hi\')"', col2: 'Execute one-line Python snippet', col3: 'Output: hi' },
        { col1: 'python3 -m pip install fastapi', col2: 'Install FastAPI inside active venv', col3: 'pip package' },
        { col1: 'python3 -m pip freeze > requirements.txt', col2: 'Save pinned dependency versions', col3: 'Reproducible builds' }
      ],
      runMode: 'python',
      starterCode: `import asyncio\n\nasync def fetch(n: int) -> int:\n    await asyncio.sleep(0.05)\n    return n * 2\n\nprint(asyncio.run(fetch(5)))\n`,
      analysisFocus: 'Python OOP and async/await coroutines'
    },
    {
      id: 'ch1-4',
      stepNumber: 4,
      kind: 'task',
      badge: 'Practice Task 1.1',
      title: 'Build Typed User Filter & Async Summary Helper',
      keywords: ['def', 'list comprehension', 'async def', '.get()'],
      summary: 'Implement `active_emails(users)` and `async def compute_bonus(score)` and verify both.',
      definition: 'Write two typed Python functions: (1) `active_emails(users: list[dict]) -> list[str]` returning `u.get("email", "missing")` only for dicts where `u.get("active")` is `True`, and (2) `async def double_after_wait(n: int) -> int` using `await asyncio.sleep(0.01)`.',
      testCases: [
        { label: 'Filters active users safely', input: 'active_emails([{"active": True, "email": "a@b.com"}, {"active": True}, {"active": False, "email": "x@y.com"}])', expected: '["a@b.com", "missing"]' },
        { label: 'Async coroutine returns 2*n', input: 'asyncio.run(double_after_wait(7))', expected: '14' }
      ],
      hints: [
        { step: 1, text: 'Use `[u.get("email", "missing") for u in users if u.get("active")]`' },
        { step: 2, text: 'Mark `double_after_wait` with `async def` and await `asyncio.sleep(0.01)` before returning `n * 2`' }
      ],
      starterCode: `import asyncio

def active_emails(users: list[dict]) -> list[str]:
    # TODO Step 1: Return email or "missing" for each user where u.get("active") is True
    return []

async def double_after_wait(n: int) -> int:
    # TODO Step 2: await asyncio.sleep(0.01) and return n * 2
    return 0

print(active_emails([{"active": True, "email": "a@b.com"}, {"active": True}, {"active": False}]))
print(asyncio.run(double_after_wait(7)))
`,
      solutionCode: `import asyncio

def active_emails(users: list[dict]) -> list[str]:
    return [u.get("email", "missing") for u in users if u.get("active")]

async def double_after_wait(n: int) -> int:
    await asyncio.sleep(0.01)
    return n * 2

print(active_emails([{"active": True, "email": "a@b.com"}, {"active": True}, {"active": False}]))
print(asyncio.run(double_after_wait(7)))
`,
      testScript: `import asyncio
__test_results__ = []
def _check(label, fn):
    try:
        detail = fn()
        __test_results__.append({"label": label, "passed": True, "detail": str(detail or "ok")})
    except Exception as e:
        __test_results__.append({"label": label, "passed": False, "detail": str(e)})

_check("active_emails filters and defaults safely", lambda: (lambda res: res == ["a@b.com", "missing"] or (_ for _ in ()).throw(AssertionError(f"Got {res}")))(active_emails([{"active": True, "email": "a@b.com"}, {"active": True}, {"active": False, "email": "x@y.com"}])))
_check("async double_after_wait returns 14", lambda: (lambda res: res == 14 or (_ for _ in ()).throw(AssertionError(f"Got {res}")))(asyncio.run(double_after_wait(7))))
`,
      runMode: 'python',
      analysisFocus: 'Python comprehension, dict.get default handling, and async def'
    }
  ]
};

const chapter2Lesson = {
  week: 1,
  title: '2. REST API Concepts & Status Codes',
  xp: 45,
  steps: [
    {
      id: 'ch2-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'Resources, Plural URLs, Statelessness & JSON',
      keywords: ['REST', '/users', 'Stateless', 'Content-Type: application/json', 'Accept'],
      summary: 'Design noun-based REST URLs and stateless request contracts.',
      definition: 'REST treats data as resources identified by URLs. Use plural nouns, never action verbs in paths (`/users`, `/users/42`). Every request is stateless—it carries its own Authorization header/token rather than relying on server session memory.',
      syntax: `GET    /users      # list users\nPOST   /users      # create user\nGET    /users/42   # read user 42\nDELETE /users/42   # remove user 42`,
      examples: [
        {
          title: 'Live REST Users Collection in FastAPI + Swagger /docs',
          language: 'python',
          code: `from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel

app = FastAPI(title="REST Concepts API")
USERS = {42: {"id": 42, "name": "Asha", "role": "viewer"}}

class UserCreate(BaseModel):
    name: str
    role: str = "viewer"

@app.get("/users", tags=["users"])
def list_users():
    return list(USERS.values())

@app.post("/users", status_code=201, tags=["users"])
def create_user(payload: UserCreate, response: Response):
    new_id = max(USERS.keys(), default=0) + 1
    USERS[new_id] = {"id": new_id, **payload.model_dump()}
    response.headers["Location"] = f"/users/{new_id}"
    return USERS[new_id]

@app.get("/users/{user_id}", tags=["users"])
def read_user(user_id: int):
    if user_id not in USERS:
        raise HTTPException(status_code=404, detail="User not found")
    return USERS[user_id]
`,
          explanation: 'Notice how `/users` and `/users/{user_id}` are plural nouns while the HTTP verb (`GET`, `POST`) specifies the action, and `POST /users` returns `201 Created` with a `Location` header.'
        }
      ],
      keyPoints: [
        'Noun Paths -> Prefer GET /users over /getUsers or /fetchAllUsers',
        'Statelessness -> Server stores zero conversational session; auth tokens travel on every request',
        'Headers -> Content-Type describes the request body being sent; Accept describes the desired response type'
      ],
      runMode: 'fastapi',
      starterCode: `from fastapi import FastAPI\n\napp = FastAPI(title="REST Concepts Demo")\n\n@app.get("/users")\ndef list_users():\n    return [{"id": 42, "name": "Asha"}]\n`
    },
    {
      id: 'ch2-2',
      stepNumber: 2,
      kind: 'concept',
      badge: 'Concept 2/3',
      title: 'HTTP Status Codes (2xx, 4xx, 5xx) & curl Inspection',
      keywords: ['200 OK', '201 Created', '204 No Content', '401', '403', '404', '422'],
      summary: 'Return accurate HTTP status codes and inspect headers and JSON with curl.',
      definition: '2xx indicates success (`200 OK`, `201 Created`, `204 No Content`). 4xx means client mistake (`401 Unauthorized` = missing/invalid token, `403 Forbidden` = authenticated but disallowed, `404 Not Found`, `422 Unprocessable Entity` = FastAPI validation error). 5xx means server failure.',
      examples: [
        {
          title: 'Observe 200, 204, 401, 403, 404 & 422 Live in Swagger /docs',
          language: 'python',
          code: `from fastapi import FastAPI, Header, HTTPException, Response
from pydantic import BaseModel

app = FastAPI(title="Status Codes Playground")

class Payload(BaseModel):
    age: int

@app.post("/validate-age", status_code=201)
def check_age(body: Payload):
    return {"accepted": body.age}

@app.get("/admin-only")
def admin_only(x_role: str | None = Header(default=None)):
    if x_role is None:
        raise HTTPException(status_code=401, detail="Identity missing (401)")
    if x_role != "admin":
        raise HTTPException(status_code=403, detail="Logged in as viewer, lacks permission (403)")
    return {"secret": "granted"}

@app.delete("/records/{rid}", status_code=204)
def remove_record(rid: int):
    if rid != 1:
        raise HTTPException(status_code=404, detail="Record not found (404)")
    return Response(status_code=204)
`,
          explanation: 'Try sending `{"age": "abc"}` to `/validate-age` in Swagger UI -> FastAPI automatically responds `422`. Call `/admin-only` with `x-role: viewer` -> `403`, or empty header -> `401`.'
        }
      ],
      tableRows: [
        { col1: 'curl -X GET http://localhost:8000/users', col2: 'Send explicit GET request', col3: '200 JSON' },
        { col1: 'curl -i http://localhost:8000/users', col2: 'Show status line, response headers & body', col3: '-i flag' },
        { col1: 'curl -I http://localhost:8000/users', col2: 'HEAD request showing headers only', col3: '-I flag' },
        { col1: "curl -s http://localhost:8000/users | python3 -m json.tool", col2: 'Pretty-print JSON output', col3: 'Formatted JSON' },
        { col1: "curl -o /dev/null -s -w '%{http_code}\\n' http://localhost:8000/users", col2: 'Print only HTTP status code', col3: 'Outputs 200' }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch2-3',
      stepNumber: 3,
      kind: 'task',
      badge: 'Practice Task 2.1',
      title: 'Implement REST Status Endpoints & Verify via TestClient',
      keywords: ['201 Created', '204 No Content', '403 Forbidden', '422'],
      summary: 'Complete `/books` REST routes returning 201 on create, 204 on delete, and 403/401 on protected action.',
      definition: 'Build a FastAPI app with: `POST /books` (status 201), `GET /books/{book_id}` (404 if missing), `DELETE /books/{book_id}` (status 204), and `GET /secret` requiring header `x-token == "secret"` (401 if missing, 403 if wrong token).',
      hints: [
        { step: 1, text: 'Use `@app.post("/books", status_code=201)` and increment an ID.' },
        { step: 2, text: 'Return `Response(status_code=204)` on DELETE and `raise HTTPException(404)` when absent.' }
      ],
      starterCode: `from fastapi import FastAPI, Header, HTTPException, Response
from pydantic import BaseModel

app = FastAPI(title="Books REST Practice")
BOOKS = {1: {"id": 1, "title": "FastAPI Guide"}}

class BookIn(BaseModel):
    title: str

@app.post("/books", status_code=201)
def create_book(book: BookIn):
    # TODO: store and return with id
    return {"id": 2, "title": book.title}

@app.get("/secret")
def secret(x_token: str | None = Header(default=None)):
    # TODO: raise 401 if x_token is None, raise 403 if x_token != "allow"
    return {"ok": True}

@app.delete("/books/{book_id}", status_code=204)
def delete_book(book_id: int):
    # TODO: raise 404 if book_id not in BOOKS, else delete & return Response(status_code=204)
    return Response(status_code=204)
`,
      solutionCode: `from fastapi import FastAPI, Header, HTTPException, Response
from pydantic import BaseModel

app = FastAPI(title="Books REST Practice")
BOOKS = {1: {"id": 1, "title": "FastAPI Guide"}}

class BookIn(BaseModel):
    title: str

@app.post("/books", status_code=201)
def create_book(book: BookIn):
    new_id = max(BOOKS.keys(), default=0) + 1
    BOOKS[new_id] = {"id": new_id, "title": book.title}
    return BOOKS[new_id]

@app.get("/secret")
def secret(x_token: str | None = Header(default=None)):
    if x_token is None:
        raise HTTPException(status_code=401, detail="Missing token")
    if x_token != "allow":
        raise HTTPException(status_code=403, detail="Forbidden")
    return {"ok": True}

@app.delete("/books/{book_id}", status_code=204)
def delete_book(book_id: int):
    if book_id not in BOOKS:
        raise HTTPException(status_code=404, detail="Book not found")
    del BOOKS[book_id]
    return Response(status_code=204)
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
_check("POST /books returns 201", lambda: client.post("/books", json={"title": "API Book"}).status_code == 201 or (_ for _ in ()).throw(AssertionError("Expected 201")))
_check("GET /secret without token returns 401", lambda: client.get("/secret").status_code == 401 or (_ for _ in ()).throw(AssertionError("Expected 401")))
_check("GET /secret wrong token returns 403", lambda: client.get("/secret", headers={"x-token": "nope"}).status_code == 403 or (_ for _ in ()).throw(AssertionError("Expected 403")))
_check("DELETE /books/999 returns 404", lambda: client.delete("/books/999").status_code == 404 or (_ for _ in ()).throw(AssertionError("Expected 404")))
_check("DELETE /books/1 returns 204", lambda: client.delete("/books/1").status_code == 204 or (_ for _ in ()).throw(AssertionError("Expected 204")))
`,
      runMode: 'fastapi'
    }
  ]
};

const chapter3Lesson = {
  week: 2,
  title: '3. HTTP Methods: GET, POST, PUT, PATCH, DELETE',
  xp: 50,
  steps: [
    {
      id: 'ch3-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'The Five HTTP Verbs & Idempotency Rules',
      keywords: ['GET safe', 'POST non-idempotent', 'PUT idempotent', 'PATCH partial', 'DELETE'],
      summary: 'Pick the semantically right HTTP method and know which retries are safe after timeouts.',
      definition: '`GET` reads (safe, no side effects). `POST` creates or triggers actions (repeating creates duplicates). `PUT` replaces an entire resource (idempotent). `PATCH` partially updates only sent fields. `DELETE` removes a resource (idempotent).',
      syntax: `@app.get("/items/{item_id}")\n@app.post("/items", status_code=201)\n@app.put("/items/{item_id}")\n@app.patch("/items/{item_id}")\n@app.delete("/items/{item_id}", status_code=204)`,
      examples: [
        {
          title: 'Complete Five-Method Item Resource API',
          language: 'python',
          code: `from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel

app = FastAPI(title="HTTP Methods Demo")
ITEMS: dict[int, dict] = {1: {"id": 1, "name": "pen", "price": 10}}

class Item(BaseModel):
    name: str
    price: int

class ItemPatch(BaseModel):
    name: str | None = None
    price: int | None = None

@app.get("/items/{item_id}")
def read_item(item_id: int):
    if item_id not in ITEMS:
        raise HTTPException(404, "Item not found")
    return ITEMS[item_id]

@app.post("/items", status_code=201)
def create_item(item: Item):
    nid = max(ITEMS.keys(), default=0) + 1
    ITEMS[nid] = {"id": nid, **item.model_dump()}
    return ITEMS[nid]

@app.put("/items/{item_id}")
def replace_item(item_id: int, item: Item):
    ITEMS[item_id] = {"id": item_id, **item.model_dump()}
    return ITEMS[item_id]

@app.patch("/items/{item_id}")
def update_item(item_id: int, patch: ItemPatch):
    if item_id not in ITEMS:
        raise HTTPException(404, "Item not found")
    ITEMS[item_id].update(patch.model_dump(exclude_unset=True))
    return ITEMS[item_id]

@app.delete("/items/{item_id}", status_code=204)
def delete_item(item_id: int):
    if item_id not in ITEMS:
        raise HTTPException(404, "Item not found")
    del ITEMS[item_id]
    return Response(status_code=204)
`,
          explanation: 'Notice PUT replaces the whole record cleanly (retrying a failed network PUT leaves identical server state), while PATCH uses `exclude_unset=True` to mutate only supplied fields.'
        }
      ],
      tableRows: [
        { col1: `curl -X POST -H 'Content-Type: application/json' -d '{"name":"book","price":25}' http://localhost:8000/items`, col2: 'Create new resource (201)', col3: 'Non-idempotent' },
        { col1: `curl -X PUT -H 'Content-Type: application/json' -d '{"name":"pen","price":12}' http://localhost:8000/items/1`, col2: 'Replace entire item 1', col3: 'Idempotent' },
        { col1: `curl -X PATCH -H 'Content-Type: application/json' -d '{"price":9}' http://localhost:8000/items/1`, col2: 'Update only price field', col3: 'Partial update' },
        { col1: `curl -i -X DELETE http://localhost:8000/items/1`, col2: 'Delete item 1 (204)', col3: 'Idempotent' }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch3-2',
      stepNumber: 2,
      kind: 'task',
      badge: 'Practice Task 3.1',
      title: 'Implement Idempotent PUT and Partial PATCH',
      keywords: ['PUT', 'PATCH', 'exclude_unset', 'DELETE 204'],
      summary: 'Complete `replace_item` (PUT) and `patch_item` (PATCH) preserving existing fields during partial updates.',
      definition: 'Ensure `PUT /items/{item_id}` replaces both `name` and `price`, while `PATCH /items/{item_id}` applies only fields sent via `patch.model_dump(exclude_unset=True)`.',
      starterCode: `from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel

app = FastAPI(title="PUT vs PATCH Practice")
ITEMS = {1: {"id": 1, "name": "pen", "price": 10}}

class Item(BaseModel):
    name: str
    price: int

class ItemPatch(BaseModel):
    name: str | None = None
    price: int | None = None

@app.put("/items/{item_id}")
def replace_item(item_id: int, item: Item):
    # TODO: replace record completely
    return ITEMS[item_id]

@app.patch("/items/{item_id}")
def patch_item(item_id: int, patch: ItemPatch):
    # TODO: raise 404 if missing, then apply patch.model_dump(exclude_unset=True)
    return ITEMS[item_id]
`,
      solutionCode: `from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI(title="PUT vs PATCH Practice")
ITEMS = {1: {"id": 1, "name": "pen", "price": 10}}

class Item(BaseModel):
    name: str
    price: int

class ItemPatch(BaseModel):
    name: str | None = None
    price: int | None = None

@app.put("/items/{item_id}")
def replace_item(item_id: int, item: Item):
    ITEMS[item_id] = {"id": item_id, **item.model_dump()}
    return ITEMS[item_id]

@app.patch("/items/{item_id}")
def patch_item(item_id: int, patch: ItemPatch):
    if item_id not in ITEMS:
        raise HTTPException(404, "Not found")
    ITEMS[item_id].update(patch.model_dump(exclude_unset=True))
    return ITEMS[item_id]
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
_check("PUT replaces whole resource", lambda: client.put("/items/1", json={"name": "notebook", "price": 50}).json() == {"id": 1, "name": "notebook", "price": 50} or (_ for _ in ()).throw(AssertionError("PUT failed")))
_check("PATCH preserves untouched name", lambda: client.patch("/items/1", json={"price": 9}).json() == {"id": 1, "name": "notebook", "price": 9} or (_ for _ in ()).throw(AssertionError("PATCH overwrote name")))
`,
      runMode: 'fastapi'
    }
  ]
};

const chapter4Lesson = {
  week: 2,
  title: '4. FastAPI Routes, APIRouter & Swagger /docs',
  xp: 55,
  assignment: {
    title: 'Week 2 Coding Lab: Multi-Router FastAPI App + Swagger /docs',
    type: 'code',
    xp_reward: 50,
    requires_github: false,
    requires_deploy: false,
    description: 'Create an APIRouter with prefix="/users", tags=["users"], a typed path+query endpoint GET /users/{user_id}?verbose=bool, mount it onto app = FastAPI(title="..."), and verify /docs & /openapi.json.'
  },
  steps: [
    {
      id: 'ch4-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'FastAPI App, Path/Query Parameters & Swagger /docs',
      keywords: ['FastAPI()', '/docs', '/redoc', '/openapi.json', '{user_id}', 'uvicorn main:app --reload'],
      summary: 'Declare path & query parameters using Python type hints to unlock automatic 422 validation and Swagger /docs.',
      definition: 'Parameters inside curly braces (`/{user_id}`) become path parameters; extra typed arguments (`verbose: bool = False`) become query parameters. FastAPI automatically builds OpenAPI JSON at `/openapi.json`, Swagger UI at `/docs`, and ReDoc at `/redoc`.',
      syntax: `from fastapi import FastAPI\napp = FastAPI(title="Demo")\n\n@app.get("/users/{user_id}")\ndef get_user(user_id: int, verbose: bool = False):\n    return {"user_id": user_id, "verbose": verbose}`,
      examples: [
        {
          title: 'Modular APIRouter + Path/Query Params App',
          language: 'python',
          code: `from fastapi import APIRouter, FastAPI

users_router = APIRouter(prefix="/users", tags=["users"])

@users_router.get("/")
def list_users():
    return [{"id": 1, "name": "Asha"}, {"id": 5, "name": "Ravi"}]

@users_router.get("/{user_id}")
def get_user(user_id: int, verbose: bool = False):
    payload = {"user_id": user_id, "verbose": verbose}
    if verbose:
        payload["detail"] = f"Full profile trace for user #{user_id}"
    return payload

app = FastAPI(title="Chapter 4 Modular API", version="1.0.0")

@app.get("/", tags=["root"])
def root():
    return {"message": "Hello FastAPI"}

app.include_router(users_router)
`,
          explanation: 'APIRouter groups routes cleanly by domain (`prefix="/users"`, `tags=["users"]`) and attaches onto `app` with `app.include_router(users_router)`. Try calling `/users/abc` in Swagger `/docs` to trigger automatic `422` conversion errors.'
        }
      ],
      tableRows: [
        { col1: 'uvicorn main:app --reload', col2: 'Start ASGI server with hot auto-reload', col3: 'Development mode' },
        { col1: 'fastapi dev main.py', col2: 'Start dev server via FastAPI CLI', col3: 'FastAPI CLI' },
        { col1: 'curl http://127.0.0.1:8000/docs', col2: 'Fetch Swagger UI documentation HTML', col3: '200 OK' },
        { col1: 'curl http://127.0.0.1:8000/openapi.json', col2: 'Inspect raw OpenAPI 3.1 JSON spec', col3: 'Schema spec' },
        { col1: "curl 'http://127.0.0.1:8000/users/5?verbose=true'", col2: 'Call path param + query param', col3: 'user_id=5, verbose=true' },
        { col1: 'curl -i http://127.0.0.1:8000/users/abc', col2: 'Observe automatic 422 int coercion error', col3: '422 Validation' }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch4-2',
      stepNumber: 2,
      kind: 'task',
      badge: 'Practice Task 4.1',
      title: 'Mount an APIRouter with Typed Path & Query Filtering',
      keywords: ['APIRouter', 'prefix="/products"', 'tags', 'int', 'bool'],
      summary: 'Create `products_router = APIRouter(prefix="/products", tags=["products"])` and mount it onto `app`.',
      definition: 'Build `products_router` with `GET /products/` returning products (filterable by `in_stock: bool | None = None`) and `GET /products/{product_id}` accepting `product_id: int` and `include_tax: bool = False`.',
      hints: [
        { step: 1, text: 'Instantiate `products_router = APIRouter(prefix="/products", tags=["products"])`.' },
        { step: 2, text: 'Call `app.include_router(products_router)` after declaring routes.' }
      ],
      starterCode: `from fastapi import APIRouter, FastAPI

app = FastAPI(title="Catalog API")
PRODUCTS = [
    {"id": 1, "name": "Keyboard", "price": 1500, "in_stock": True},
    {"id": 2, "name": "Mouse", "price": 700, "in_stock": False},
]

# TODO 1: Create APIRouter(prefix="/products", tags=["products"])

# TODO 2: Add GET / with optional query in_stock: bool | None = None

# TODO 3: Add GET /{product_id} with include_tax: bool = False

# TODO 4: app.include_router(products_router)
`,
      solutionCode: `from fastapi import APIRouter, FastAPI, HTTPException

app = FastAPI(title="Catalog API")
PRODUCTS = [
    {"id": 1, "name": "Keyboard", "price": 1500, "in_stock": True},
    {"id": 2, "name": "Mouse", "price": 700, "in_stock": False},
]

products_router = APIRouter(prefix="/products", tags=["products"])

@products_router.get("/")
def list_products(in_stock: bool | None = None):
    if in_stock is None:
        return PRODUCTS
    return [p for p in PRODUCTS if p["in_stock"] == in_stock]

@products_router.get("/{product_id}")
def get_product(product_id: int, include_tax: bool = False):
    for p in PRODUCTS:
        if p["id"] == product_id:
            return {**p, "final_price": round(p["price"] * (1.18 if include_tax else 1), 2)}
    raise HTTPException(status_code=404, detail="Product not found")

app.include_router(products_router)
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
_check("GET /products/ returns 2 items", lambda: len(client.get("/products/").json()) == 2 or (_ for _ in ()).throw(AssertionError("Expected 2 products")))
_check("Query ?in_stock=true filters list", lambda: len(client.get("/products/?in_stock=true").json()) == 1 or (_ for _ in ()).throw(AssertionError("Filter failed")))
_check("Non-int path /products/abc returns 422", lambda: client.get("/products/abc").status_code == 422 or (_ for _ in ()).throw(AssertionError("Expected 422")))
_check("Swagger /openapi.json includes products tag", lambda: "/products/{product_id}" in client.get("/openapi.json").json()["paths"] or (_ for _ in ()).throw(AssertionError("Route missing in OpenAPI")))
`,
      runMode: 'fastapi'
    }
  ]
};

const chapter5Lesson = {
  week: 3,
  title: '5. Request Inputs, Response Models & Custom Responses',
  xp: 55,
  steps: [
    {
      id: 'ch5-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'Annotated Query/Header/Form/UploadFile & response_model',
      keywords: ['Annotated', 'Query', 'Header', 'response_model', 'HTTPException', 'JSONResponse'],
      summary: 'Validate inputs strictly with Annotated constraints and filter sensitive response fields with response_model.',
      definition: 'Use `Annotated[T, Query(...)]` and `Header()` to enforce constraints and map hyphenated headers (`x_client` -> `X-Client`). Use `response_model` to strip internal fields automatically, and `JSONResponse`/`FileResponse` for custom headers and streams.',
      syntax: `q: Annotated[str, Query(min_length=2, max_length=50)]\nx_client: Annotated[str | None, Header()] = None`,
      examples: [
        {
          title: 'Validated Query + Header + Response Model Filtering',
          language: 'python',
          code: `from typing import Annotated
from fastapi import FastAPI, Form, Header, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel

app = FastAPI(title="Request & Response Lab")

class ItemOut(BaseModel):
    id: int
    name: str
    # secret_cost omitted intentionally!

ITEMS_DB = {1: {"id": 1, "name": "Mechanical Keyboard", "secret_cost": 400}}

@app.get("/search")
def search(
    q: Annotated[str, Query(min_length=2, max_length=50)],
    x_client: Annotated[str | None, Header()] = None,
):
    return {"q": q, "client": x_client}

@app.get("/items/{item_id}", response_model=ItemOut)
def get_item(item_id: int):
    item = ITEMS_DB.get(item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Item not found")
    return item

@app.post("/profile-form")
def submit_form(name: Annotated[str, Form()], age: Annotated[int, Form()]):
    return {"name": name, "age": age}

@app.get("/ping")
def ping():
    return JSONResponse({"ok": True}, status_code=200, headers={"X-Service": "demo"})
`,
          explanation: '`ITEMS_DB[1]` holds `secret_cost: 400`, yet `response_model=ItemOut` strips it cleanly before serializing JSON to the client!'
        }
      ],
      tableRows: [
        { col1: "curl -H 'X-Client: web' 'http://127.0.0.1:8000/search?q=fastapi'", col2: 'Send custom header + validated query', col3: '200 JSON' },
        { col1: "curl -i 'http://127.0.0.1:8000/search?q=a'", col2: 'Violates min_length=2 constraint', col3: '422 error' },
        { col1: 'curl -i http://127.0.0.1:8000/items/999', col2: 'Trigger HTTPException 404 response', col3: '404 Not Found' },
        { col1: 'curl -i http://127.0.0.1:8000/items/1', col2: 'Confirm secret_cost is stripped by response_model', col3: 'Safe ItemOut' }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch5-2',
      stepNumber: 2,
      kind: 'task',
      badge: 'Practice Task 5.1',
      title: 'Filter Internal Fields & Validate Search Queries',
      keywords: ['response_model', 'Query(min_length=2)', 'JSONResponse'],
      summary: 'Hide `internal_note` using `response_model=PublicAccount` and validate `/find?q=...`.',
      definition: 'Define `PublicAccount(BaseModel)` with only `id: int` and `username: str` so `GET /accounts/{uid}` never leaks `internal_note`, and enforce `Query(min_length=2)` on `GET /find`.',
      starterCode: `from typing import Annotated
from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel

app = FastAPI(title="Response Filtering Task")
ACCOUNTS = {1: {"id": 1, "username": "asha", "internal_note": "VIP flagged"}}

# TODO 1: Define PublicAccount(BaseModel) with id and username only

# TODO 2: Add response_model=PublicAccount on GET /accounts/{uid}
@app.get("/accounts/{uid}")
def get_account(uid: int):
    if uid not in ACCOUNTS:
        raise HTTPException(status_code=404, detail="Account not found")
    return ACCOUNTS[uid]

# TODO 3: Enforce q: Annotated[str, Query(min_length=2)] on GET /find
@app.get("/find")
def find(q: str):
    return {"query": q}
`,
      solutionCode: `from typing import Annotated
from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel

app = FastAPI(title="Response Filtering Task")
ACCOUNTS = {1: {"id": 1, "username": "asha", "internal_note": "VIP flagged"}}

class PublicAccount(BaseModel):
    id: int
    username: str

@app.get("/accounts/{uid}", response_model=PublicAccount)
def get_account(uid: int):
    if uid not in ACCOUNTS:
        raise HTTPException(status_code=404, detail="Account not found")
    return ACCOUNTS[uid]

@app.get("/find")
def find(q: Annotated[str, Query(min_length=2)]):
    return {"query": q}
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
_check("response_model hides internal_note", lambda: "internal_note" not in client.get("/accounts/1").json() or (_ for _ in ()).throw(AssertionError("Secret leaked!")))
_check("GET /find?q=x returns 422", lambda: client.get("/find?q=x").status_code == 422 or (_ for _ in ()).throw(AssertionError("Expected 422 for short q")))
_check("GET /find?q=fast returns 200", lambda: client.get("/find?q=fast").status_code == 200 or (_ for _ in ()).throw(AssertionError("Expected 200")))
`,
      runMode: 'fastapi'
    }
  ]
};

module.exports = {
  makeOrientationSteps,
  chaptersPart1: [chapter1Lesson, chapter2Lesson, chapter3Lesson, chapter4Lesson, chapter5Lesson]
};

