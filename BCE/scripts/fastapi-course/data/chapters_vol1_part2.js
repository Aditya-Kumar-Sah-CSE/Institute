// Volume 1 Chapters 6-10 (Weeks 3, 5, 7) for FastAPI & Python Backend Mastery

const chapter6Lesson = {
  week: 3,
  title: '6. Pydantic v2 Schemas, Validation & Strict Updates',
  xp: 60,
  assignment: {
    title: 'Week 3 Coding Lab: Strict Pydantic v2 Schemas (extra="forbid")',
    type: 'code',
    xp_reward: 50,
    requires_github: false,
    requires_deploy: false,
    description: 'Build UserCreate (EmailStr, name length 2..50, age ge=13, le=120), UserOut (from_attributes=True hiding password_hash), and UserUpdate (extra="forbid", model_dump(exclude_unset=True)).'
  },
  steps: [
    {
      id: 'ch6-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'BaseModel, Field Constraints, Output Filtering & extra="forbid"',
      keywords: ['BaseModel', 'ConfigDict', 'extra="forbid"', 'from_attributes=True', 'exclude_unset=True', 'EmailStr'],
      summary: 'Enforce strict schema contracts with Pydantic v2 so invalid payloads fail early with 422 and secrets never leak.',
      definition: 'Use dedicated input (`UserCreate`), output (`UserOut` with `from_attributes=True` omitting `password_hash`), and patch (`UserUpdate` with `extra="forbid"` + `model_dump(exclude_unset=True)`) schemas to prevent mass-assignment bugs and secret exposure.',
      syntax: `class UserUpdate(BaseModel):\n    model_config = ConfigDict(extra="forbid")\n    name: str | None = None\n\ndata = payload.model_dump(exclude_unset=True)`,
      examples: [
        {
          title: 'Complete Pydantic v2 User Schema Pipeline + /docs Validation',
          language: 'python',
          code: `from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, EmailStr, Field

app = FastAPI(title="Pydantic v2 Schemas API")
USERS: dict[int, dict] = {}

class UserCreate(BaseModel):
    name: str = Field(min_length=2, max_length=50)
    email: EmailStr
    age: int = Field(ge=13, le=120)
    password: str = Field(min_length=8)

class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: str
    age: int
    # password_hash intentionally absent!

class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=2, max_length=50)
    age: int | None = Field(default=None, ge=13, le=120)

@app.post("/users", response_model=UserOut, status_code=201)
def create_user(data: UserCreate):
    uid = len(USERS) + 1
    USERS[uid] = {
        "id": uid,
        "name": data.name,
        "email": data.email,
        "age": data.age,
        "password_hash": f"hashed::{data.password}",
    }
    return USERS[uid]

@app.patch("/users/{uid}", response_model=UserOut)
def update_user(uid: int, payload: UserUpdate):
    if uid not in USERS:
        raise HTTPException(404, "User not found")
    USERS[uid].update(payload.model_dump(exclude_unset=True))
    return USERS[uid]
`,
          explanation: 'Try sending an unknown field like `{"role": "admin"}` in PATCH `/users/1` in Swagger UI -> `extra="forbid"` rejects it with `422` immediately!'
        }
      ],
      tableRows: [
        { col1: `curl -X POST http://127.0.0.1:8000/users -H 'Content-Type: application/json' -d '{"name":"A","email":"bad","age":10,"password":"123"}'`, col2: 'Triggers Pydantic ValidationError (422)', col3: 'Field constraints' },
        { col1: `curl -X PATCH http://127.0.0.1:8000/users/1 -H 'Content-Type: application/json' -d '{}'`, col2: 'Empty PATCH keeps stored values untouched', col3: 'exclude_unset=True' }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch6-2',
      stepNumber: 2,
      kind: 'task',
      badge: 'Practice Task 6.1',
      title: 'Block Mass-Assignment with extra="forbid" & Exclude Secrets',
      keywords: ['ConfigDict(extra="forbid")', 'Field(ge=..., le=...)', 'model_dump(exclude_unset=True)'],
      summary: 'Complete `ProfileOut` and `ProfilePatch` so secrets are filtered out and unknown fields return 422.',
      definition: 'Ensure `ProfileOut` excludes `secret_key`, and `ProfilePatch` uses `ConfigDict(extra="forbid")` plus `exclude_unset=True`.',
      starterCode: `from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, EmailStr, Field

app = FastAPI(title="Strict Schema Lab")
PROFILES = {1: {"id": 1, "name": "Ravi", "email": "ravi@bce.edu", "age": 21, "secret_key": "top-secret"}}

class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: EmailStr
    age: int

class ProfilePatch(BaseModel):
    # TODO 1: Add model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=2, max_length=50)
    age: int | None = Field(default=None, ge=13, le=120)

@app.get("/profiles/{pid}", response_model=ProfileOut)
def read_profile(pid: int):
    if pid not in PROFILES:
        raise HTTPException(404, "Not found")
    return PROFILES[pid]

@app.patch("/profiles/{pid}", response_model=ProfileOut)
def patch_profile(pid: int, patch: ProfilePatch):
    if pid not in PROFILES:
        raise HTTPException(404, "Not found")
    # TODO 2: Apply patch.model_dump(exclude_unset=True)
    return PROFILES[pid]
`,
      solutionCode: `from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, EmailStr, Field

app = FastAPI(title="Strict Schema Lab")
PROFILES = {1: {"id": 1, "name": "Ravi", "email": "ravi@bce.edu", "age": 21, "secret_key": "top-secret"}}

class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: EmailStr
    age: int

class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=2, max_length=50)
    age: int | None = Field(default=None, ge=13, le=120)

@app.get("/profiles/{pid}", response_model=ProfileOut)
def read_profile(pid: int):
    if pid not in PROFILES:
        raise HTTPException(404, "Not found")
    return PROFILES[pid]

@app.patch("/profiles/{pid}", response_model=ProfileOut)
def patch_profile(pid: int, patch: ProfilePatch):
    if pid not in PROFILES:
        raise HTTPException(404, "Not found")
    PROFILES[pid].update(patch.model_dump(exclude_unset=True))
    return PROFILES[pid]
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
_check("ProfileOut omits secret_key", lambda: "secret_key" not in client.get("/profiles/1").json() or (_ for _ in ()).throw(AssertionError("secret_key leaked")))
_check("extra='forbid' blocks unknown fields (422)", lambda: client.patch("/profiles/1", json={"role": "admin"}).status_code == 422 or (_ for _ in ()).throw(AssertionError("Mass assignment allowed!")))
_check("PATCH updates name cleanly", lambda: client.patch("/profiles/1", json={"name": "Riya"}).json()["name"] == "Riya" or (_ for _ in ()).throw(AssertionError("Name unchanged")))
`,
      runMode: 'fastapi'
    }
  ]
};

const chapter7Lesson = {
  week: 5,
  title: '7. JWT Authentication & OAuth2Bearer Swagger Flow',
  xp: 65,
  steps: [
    {
      id: 'ch7-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'Signed JWT Tokens, Claims, PyJWT & Swagger Authorize',
      keywords: ['PyJWT', 'HS256', 'OAuth2PasswordBearer', 'sub', 'exp', 'JWT_SECRET', '401 Unauthorized'],
      summary: 'Issue signed HS256 JWTs on login and protect routes using OAuth2PasswordBearer wired to Swagger Authorize 🔒.',
      definition: 'A JWT is `header.payload.signature`. Payloads are base64url-encoded (readable—never store secrets inside!). Always set `exp`, read signing keys from `os.environ["JWT_SECRET"]`, pin `algorithms=["HS256"]` on decode, and expose `OAuth2PasswordBearer(tokenUrl="/auth/login")` so Swagger renders the Authorize 🔒 button.',
      syntax: `oauth2 = OAuth2PasswordBearer(tokenUrl="/auth/login")\npayload = jwt.decode(token, SECRET, algorithms=["HS256"])`,
      examples: [
        {
          title: 'Interactive JWT Login + Protected /me Endpoint in Swagger /docs',
          language: 'python',
          code: `import datetime as dt
import os
import secrets
import jwt
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm

SECRET = os.environ.get("JWT_SECRET") or os.environ.setdefault("JWT_SECRET", secrets.token_hex(32))
ALGO = "HS256"

app = FastAPI(title="JWT Auth Lab")
oauth2 = OAuth2PasswordBearer(tokenUrl="/auth/login")

def create_token(user_id: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    payload = {
        "sub": user_id,
        "iat": now,
        "exp": now + dt.timedelta(minutes=30),
    }
    return jwt.encode(payload, SECRET, algorithm=ALGO)

def read_token(token: str) -> dict:
    return jwt.decode(token, SECRET, algorithms=[ALGO])

def current_user_id(token: str = Depends(oauth2)) -> str:
    try:
        data = read_token(token)
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return data["sub"]

@app.post("/auth/login", tags=["auth"])
def login(form: OAuth2PasswordRequestForm = Depends()):
    if form.password != "secret":
        raise HTTPException(status_code=401, detail="Wrong credentials")
    return {"access_token": create_token(form.username), "token_type": "bearer"}

@app.get("/me", tags=["users"])
def read_me(user_id: str = Depends(current_user_id)):
    return {"user_id": user_id, "authenticated": True}
`,
          explanation: 'Boot this server, click **Authorize 🔒** in Swagger `/docs`, enter `a@b.com` + password `secret`, then Execute `GET /me`! Or test an invalid token (`Bearer bad`) to observe `401 Unauthorized` + `WWW-Authenticate: Bearer`.'
        }
      ],
      tableRows: [
        { col1: 'export JWT_SECRET=$(openssl rand -hex 32)', col2: 'Generate strong 32-byte random secret in env', col3: 'Never hardcode secrets' },
        { col1: "curl -X POST http://127.0.0.1:8000/auth/login -d 'username=a@b.com&password=secret'", col2: 'Log in and obtain JWT access_token', col3: 'Returns bearer token' },
        { col1: "curl -i http://127.0.0.1:8000/me -H 'Authorization: Bearer bad'", col2: 'Verify tampered/invalid token gets rejected', col3: 'Expect 401' }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch7-2',
      stepNumber: 2,
      kind: 'task',
      badge: 'Practice Task 7.1',
      title: 'Verify HS256 Pinned JWT Decode & Protected Route',
      keywords: ['jwt.encode', 'jwt.decode', 'algorithms=["HS256"]', 'WWW-Authenticate'],
      summary: 'Implement `create_token`, `read_token` with pinned `algorithms=[ALGO]`, and `current_user_id`.',
      definition: 'Ensure `create_token` includes `sub` + `exp`, and `current_user_id` raises `HTTPException(401, headers={"WWW-Authenticate": "Bearer"})` when decoding fails.',
      starterCode: `import datetime as dt
import os
import secrets
import jwt
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm

SECRET = os.environ.get("JWT_SECRET") or os.environ.setdefault("JWT_SECRET", secrets.token_hex(32))
ALGO = "HS256"
oauth2 = OAuth2PasswordBearer(tokenUrl="/auth/login")
app = FastAPI(title="JWT Practice")

def create_token(user_id: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    # TODO: encode {"sub": user_id, "iat": now, "exp": now + dt.timedelta(minutes=30)}
    return ""

def current_user_id(token: str = Depends(oauth2)) -> str:
    # TODO: jwt.decode(token, SECRET, algorithms=[ALGO]) and raise 401 on jwt.PyJWTError
    return ""

@app.post("/auth/login")
def login(form: OAuth2PasswordRequestForm = Depends()):
    return {"access_token": create_token(form.username), "token_type": "bearer"}

@app.get("/me")
def me(uid: str = Depends(current_user_id)):
    return {"user_id": uid}
`,
      solutionCode: `import datetime as dt
import os
import secrets
import jwt
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm

SECRET = os.environ.get("JWT_SECRET") or os.environ.setdefault("JWT_SECRET", secrets.token_hex(32))
ALGO = "HS256"
oauth2 = OAuth2PasswordBearer(tokenUrl="/auth/login")
app = FastAPI(title="JWT Practice")

def create_token(user_id: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    payload = {"sub": user_id, "iat": now, "exp": now + dt.timedelta(minutes=30)}
    return jwt.encode(payload, SECRET, algorithm=ALGO)

def current_user_id(token: str = Depends(oauth2)) -> str:
    try:
        data = jwt.decode(token, SECRET, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return data["sub"]

@app.post("/auth/login")
def login(form: OAuth2PasswordRequestForm = Depends()):
    return {"access_token": create_token(form.username), "token_type": "bearer"}

@app.get("/me")
def me(uid: str = Depends(current_user_id)):
    return {"user_id": uid}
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
_check("GET /me without token -> 401", lambda: client.get("/me").status_code == 401 or (_ for _ in ()).throw(AssertionError("Expected 401")))
_check("GET /me bad token -> 401 + WWW-Authenticate", lambda: (lambda r: r.status_code == 401 and "bearer" in r.headers.get("www-authenticate", "").lower())(client.get("/me", headers={"Authorization": "Bearer bad"})) or (_ for _ in ()).throw(AssertionError("Missing 401/header")))
tok = client.post("/auth/login", data={"username": "asha@bce.edu", "password": "pw"}).json().get("access_token")
_check("Valid JWT authorizes /me", lambda: client.get("/me", headers={"Authorization": f"Bearer {tok}"}).json()["user_id"] == "asha@bce.edu" or (_ for _ in ()).throw(AssertionError("Decoded subject mismatch")))
`,
      runMode: 'fastapi'
    }
  ]
};

const chapter8Lesson = {
  week: 5,
  title: '8. Password Hashing (Passlib + bcrypt + Salt Security)',
  xp: 60,
  assignment: {
    title: 'Week 5 Security Lab: Salted Bcrypt Hashing + Safe User Registration',
    type: 'code',
    xp_reward: 50,
    requires_github: false,
    requires_deploy: false,
    description: 'Build POST /users returning sanitized user data (zero password_hash exposure) and verify passwords using passlib CryptContext(schemes=["bcrypt"]) or direct bcrypt.'
  },
  steps: [
    {
      id: 'ch8-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'One-Way Hashing, Unique Salts & Constant-Time Verification',
      keywords: ['passlib', 'CryptContext', 'bcrypt', 'salt', 'Argon2', 'hash_password', 'verify_password'],
      summary: 'Store only salted, intentionally slow hashes (`bcrypt` / Argon2) and strip `password_hash` from every API response.',
      definition: 'Hashing is one-way (unlike reversible encryption or Base64 encoding). A unique per-user random salt ensures identical passwords produce different hashes, while slow cost rounds make brute-force cracks prohibitively expensive.',
      syntax: `pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")\nhashed = pwd_context.hash(plain)\nok = pwd_context.verify(plain, hashed)`,
      examples: [
        {
          title: 'Live Signup + Constant-Time Bcrypt Verify Demo',
          language: 'python',
          code: `from fastapi import FastAPI, HTTPException
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field

app = FastAPI(title="Password Hashing Security Lab")
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
USERS: dict[str, dict] = {}

class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)

class UserSafeOut(BaseModel):
    email: EmailStr
    hash_prefix: str

@app.post("/users", response_model=UserSafeOut, status_code=201)
def register(payload: RegisterIn):
    if payload.email in USERS:
        raise HTTPException(409, "Already registered")
    pw_hash = pwd_context.hash(payload.password)
    USERS[payload.email] = {"email": payload.email, "password_hash": pw_hash}
    return {"email": payload.email, "hash_prefix": pw_hash[:7]}

@app.post("/verify")
def check_credentials(payload: RegisterIn):
    rec = USERS.get(payload.email)
    if rec is None or not pwd_context.verify(payload.password, rec["password_hash"]):
        raise HTTPException(401, "Invalid password")
    return {"verified": True}
`,
          explanation: 'Notice two users with identical passwords receive completely different salted hashes, and `/users` never exposes `password_hash`.'
        },
        {
          title: 'Direct bcrypt Salt Rounds Check (Python Script)',
          language: 'python',
          code: `import bcrypt

h1 = bcrypt.hashpw(b"s3cret", bcrypt.gensalt(rounds=10))
h2 = bcrypt.hashpw(b"s3cret", bcrypt.gensalt(rounds=10))
print("Same password, unique salts produce different hashes?")
print("h1 != h2:", h1 != h2)
print("verify h1:", bcrypt.checkpw(b"s3cret", h1))`,
          explanation: 'Each `gensalt()` call embeds a random 128-bit salt inside the resulting hash string.'
        }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch8-2',
      stepNumber: 2,
      kind: 'task',
      badge: 'Practice Task 8.1',
      title: 'Hash Passwords at Signup & Never Leak Hashes in Response',
      keywords: ['CryptContext', 'hash_password', 'verify_password', 'response_model'],
      summary: 'Implement `hash_password`, `verify_password`, and `POST /signup` returning `SafeUser`.',
      definition: 'Hash user passwords cleanly on `/signup` and return only `{ "email": ... }` so neither plaintext passwords nor `password_hash` ever appear in the response body.',
      starterCode: `from fastapi import FastAPI, HTTPException
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
app = FastAPI(title="Secure Signup Practice")
DB = {}

class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)

class SafeUser(BaseModel):
    email: EmailStr

def hash_password(plain: str) -> str:
    # TODO: hash plain password
    return plain

def verify_password(plain: str, hashed: str) -> bool:
    # TODO: verify plain vs hashed
    return False

@app.post("/signup", response_model=SafeUser, status_code=201)
def signup(data: SignupIn):
    DB[data.email] = {"email": data.email, "password_hash": hash_password(data.password)}
    return DB[data.email]
`,
      solutionCode: `from fastapi import FastAPI, HTTPException
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
app = FastAPI(title="Secure Signup Practice")
DB = {}

class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)

class SafeUser(BaseModel):
    email: EmailStr

def hash_password(plain: str) -> str:
    return pwd_context.hash(plain)

def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)

@app.post("/signup", response_model=SafeUser, status_code=201)
def signup(data: SignupIn):
    DB[data.email] = {"email": data.email, "password_hash": hash_password(data.password)}
    return DB[data.email]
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
r = client.post("/signup", json={"email": "sec@bce.edu", "password": "strongpass1"})
_check("Signup returns 201 without password_hash", lambda: r.status_code == 201 and "password_hash" not in r.json() or (_ for _ in ()).throw(AssertionError("Response leaked hash")))
_check("Stored hash verifies correctly & isn't plain", lambda: DB["sec@bce.edu"]["password_hash"] != "strongpass1" and verify_password("strongpass1", DB["sec@bce.edu"]["password_hash"]) or (_ for _ in ()).throw(AssertionError("Hash verification failed")))
`,
      runMode: 'fastapi'
    }
  ]
};

const chapter9Lesson = {
  week: 7,
  title: '9. Dependencies (Depends), Yield Resources & CORS Middleware',
  xp: 60,
  steps: [
    {
      id: 'ch9-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'Depends(), Yield DB Cleanup, Timing Middleware & CORS',
      keywords: ['Depends', 'yield', '@app.middleware("http")', 'X-Process-Time', 'CORSMiddleware'],
      summary: 'Share pagination/auth logic via Depends(), clean up resources with yield, and attach CORS & timing middleware.',
      definition: '`Depends()` runs helper functions cleanly before your route (cached per request by default). Yield dependencies run cleanup after `yield`—ideal for closing DB sessions. HTTP middleware (`@app.middleware("http")`) wraps every request/response (`call_next`), and `CORSMiddleware` restricts trusted browser origins.',
      syntax: `@app.middleware("http")\nasync def add_timing(request: Request, call_next):\n    response = await call_next(request)\n    return response`,
      examples: [
        {
          title: 'Pagination Depends + Timing Middleware + Restricted CORS App',
          language: 'python',
          code: `import time
from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="Middleware & Depends Lab")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://institute-ashen.vercel.app", "http://localhost:3000"],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

@app.middleware("http")
async def add_timing(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time"] = f"{time.perf_counter() - start:.6f}"
    return response

def pagination(skip: int = 0, limit: int = 20) -> dict:
    return {"skip": skip, "limit": min(limit, 100)}

@app.get("/items")
def list_items(page: dict = Depends(pagination)):
    return {"page": page, "items": [f"item-{i}" for i in range(page["skip"], page["skip"] + min(page["limit"], 5))]}
`,
          explanation: 'Execute `GET /items` in Swagger `/docs` and inspect Response Headers -> notice `x-process-time` injected by `@app.middleware("http")`!'
        }
      ],
      tableRows: [
        { col1: "curl -i 'http://127.0.0.1:8000/items?skip=0&limit=5'", col2: 'Check pagination dependency & X-Process-Time header', col3: 'Header present' },
        { col1: "curl -i http://127.0.0.1:8000/items -H 'Origin: https://evil.com'", col2: 'Verify CORS omits allow-origin for untrusted domain', col3: 'CORS blocked' },
        { col1: "curl -i -H 'Origin: http://localhost:3000' http://127.0.0.1:8000/items", col2: 'Verify allowed origin gets Access-Control-Allow-Origin', col3: 'Allowed origin' }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch9-2',
      stepNumber: 2,
      kind: 'task',
      badge: 'Practice Task 9.1',
      title: 'Implement Clamped Pagination Dependency & Process-Time Header',
      keywords: ['Depends(pagination)', 'X-Process-Time', 'CORSMiddleware'],
      summary: 'Cap `limit` at 50 inside `pagination()` and attach `X-Process-Time` via `@app.middleware("http")`.',
      definition: 'Ensure `/records?limit=500` caps `limit` cleanly to `50` and every HTTP response carries an `X-Process-Time` header.',
      starterCode: `import time
from fastapi import Depends, FastAPI, Request

app = FastAPI(title="Middleware Practice")

# TODO 1: Register @app.middleware("http") setting response.headers["X-Process-Time"]

def pagination(skip: int = 0, limit: int = 20) -> dict:
    # TODO 2: clamp limit to max 50
    return {"skip": skip, "limit": limit}

@app.get("/records")
def records(page: dict = Depends(pagination)):
    return page
`,
      solutionCode: `import time
from fastapi import Depends, FastAPI, Request

app = FastAPI(title="Middleware Practice")

@app.middleware("http")
async def add_timing(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time"] = str(time.perf_counter() - start)
    return response

def pagination(skip: int = 0, limit: int = 20) -> dict:
    return {"skip": max(0, skip), "limit": min(limit, 50)}

@app.get("/records")
def records(page: dict = Depends(pagination)):
    return page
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
res = client.get("/records?skip=10&limit=999")
_check("Pagination caps limit to 50", lambda: res.json()["limit"] == 50 or (_ for _ in ()).throw(AssertionError(f"Got limit={res.json()}")))
_check("Middleware injects X-Process-Time", lambda: "x-process-time" in res.headers or (_ for _ in ()).throw(AssertionError("Missing X-Process-Time header")))
`,
      runMode: 'fastapi'
    }
  ]
};

const chapter10Lesson = {
  week: 7,
  title: '10. Role-Based Access Control (RBAC) & IDOR Protection',
  xp: 65,
  assignment: {
    title: 'Week 7 Security Lab: RBAC require_roles() & Object Ownership Check',
    type: 'code',
    xp_reward: 60,
    requires_github: false,
    requires_deploy: false,
    description: 'Build require_roles(*allowed) dependency factory returning 403 for disallowed roles plus assert_owner_or_admin() to defeat IDOR attacks on resource endpoints.'
  },
  steps: [
    {
      id: 'ch10-1',
      stepNumber: 1,
      kind: 'concept',
      badge: 'Concept 1/3',
      title: 'Default-Deny RBAC Factory & Object Ownership (Anti-IDOR)',
      keywords: ['RBAC', 'require_roles', '403 Forbidden', 'IDOR', 'assert_owner_or_admin'],
      summary: 'Enforce both role checks via dependency factories and per-object ownership to prevent IDOR.',
      definition: 'RBAC controls *what role actions* are allowed (`require_roles("admin")`), returning `403 Forbidden` when an authenticated user lacks privilege. Object-level ownership (`post.owner_id == user.id or user.role == "admin"`) closes IDOR bugs where a user modifies someone else’s resource ID.',
      syntax: `def require_roles(*allowed: str):\n    def checker(user = Depends(get_current_user)):\n        if user["role"] not in allowed:\n            raise HTTPException(403, "Insufficient permissions")\n        return user\n    return checker`,
      examples: [
        {
          title: 'Live RBAC + Object Ownership (IDOR Defense) API',
          language: 'python',
          code: `from fastapi import Depends, FastAPI, Header, HTTPException, status

app = FastAPI(title="RBAC & IDOR Defense Lab")
USERS = {
    "alice": {"id": 1, "role": "viewer"},
    "bob": {"id": 2, "role": "editor"},
    "boss": {"id": 3, "role": "admin"},
}
POSTS = {9: {"id": 9, "owner_id": 2, "title": "Bob's Post"}}

def get_current_user(x_user: str | None = Header(default=None)):
    if not x_user or x_user not in USERS:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing/unknown X-User")
    return USERS[x_user]

def require_roles(*allowed: str):
    def checker(user=Depends(get_current_user)):
        if user["role"] not in allowed:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Insufficient permissions")
        return user
    return checker

def assert_owner_or_admin(post: dict, user: dict):
    if post["owner_id"] != user["id"] and user["role"] != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your resource (IDOR blocked)")

@app.get("/users")
def read_users(_u=Depends(get_current_user)):
    return USERS

@app.delete("/users/{username}", status_code=204)
def delete_user(username: str, _admin=Depends(require_roles("admin"))):
    return {"deleted": username}

@app.patch("/posts/{post_id}")
def edit_post(post_id: int, title: str, user=Depends(get_current_user)):
    post = POSTS.get(post_id)
    if not post:
        raise HTTPException(404, "Post not found")
    assert_owner_or_admin(post, user)
    post["title"] = title
    return post
`,
          explanation: 'Test in Swagger `/docs`: `X-User: alice` (viewer) can call `GET /users`, gets `403` on `DELETE /users/bob` AND gets `403` on `PATCH /posts/9`, while `boss` (admin) succeeds!'
        }
      ],
      runMode: 'fastapi'
    },
    {
      id: 'ch10-2',
      stepNumber: 2,
      kind: 'task',
      badge: 'Practice Task 10.1',
      title: 'Implement require_roles & IDOR Ownership Guard',
      keywords: ['require_roles', 'assert_owner_or_admin', '403 Forbidden'],
      summary: 'Block viewers from admin deletion and block editors from editing other editors’ documents.',
      definition: 'Complete `require_roles(*allowed)` and `assert_owner_or_admin(doc, user)` inside the workspace and verify every 401/403/200 case.',
      starterCode: `from fastapi import Depends, FastAPI, Header, HTTPException

app = FastAPI(title="RBAC Task")
USERS = {"viewer": {"id": 1, "role": "viewer"}, "author1": {"id": 2, "role": "author"}, "admin": {"id": 3, "role": "admin"}}
DOCS = {1: {"id": 1, "owner_id": 2, "text": "Draft"}}

def current_user(x_user: str | None = Header(default=None)):
    if not x_user or x_user not in USERS:
        raise HTTPException(401, "Unauthorized")
    return USERS[x_user]

def require_roles(*allowed: str):
    # TODO 1: return dependency checker raising 403 if user["role"] not in allowed
    def checker(user=Depends(current_user)):
        return user
    return checker

def assert_owner_or_admin(doc: dict, user: dict):
    # TODO 2: raise 403 if doc["owner_id"] != user["id"] and user["role"] != "admin"
    pass

@app.delete("/admin/reset", status_code=204)
def admin_reset(_u=Depends(require_roles("admin"))):
    return None

@app.patch("/docs/{doc_id}")
def update_doc(doc_id: int, text: str, user=Depends(current_user)):
    doc = DOCS.get(doc_id)
    if not doc:
        raise HTTPException(404, "Not found")
    assert_owner_or_admin(doc, user)
    doc["text"] = text
    return doc
`,
      solutionCode: `from fastapi import Depends, FastAPI, Header, HTTPException

app = FastAPI(title="RBAC Task")
USERS = {"viewer": {"id": 1, "role": "viewer"}, "author1": {"id": 2, "role": "author"}, "admin": {"id": 3, "role": "admin"}}
DOCS = {1: {"id": 1, "owner_id": 2, "text": "Draft"}}

def current_user(x_user: str | None = Header(default=None)):
    if not x_user or x_user not in USERS:
        raise HTTPException(401, "Unauthorized")
    return USERS[x_user]

def require_roles(*allowed: str):
    def checker(user=Depends(current_user)):
        if user["role"] not in allowed:
            raise HTTPException(403, "Insufficient permissions")
        return user
    return checker

def assert_owner_or_admin(doc: dict, user: dict):
    if doc["owner_id"] != user["id"] and user["role"] != "admin":
        raise HTTPException(403, "Not your resource")

@app.delete("/admin/reset", status_code=204)
def admin_reset(_u=Depends(require_roles("admin"))):
    return None

@app.patch("/docs/{doc_id}")
def update_doc(doc_id: int, text: str, user=Depends(current_user)):
    doc = DOCS.get(doc_id)
    if not doc:
        raise HTTPException(404, "Not found")
    assert_owner_or_admin(doc, user)
    doc["text"] = text
    return doc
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
_check("Viewer calling /admin/reset -> 403", lambda: client.delete("/admin/reset", headers={"x-user": "viewer"}).status_code == 403 or (_ for _ in ()).throw(AssertionError("Expected 403")))
_check("Admin calling /admin/reset -> 204", lambda: client.delete("/admin/reset", headers={"x-user": "admin"}).status_code == 204 or (_ for _ in ()).throw(AssertionError("Expected 204")))
_check("Viewer editing author1 doc -> 403 IDOR blocked", lambda: client.patch("/docs/1?text=hack", headers={"x-user": "viewer"}).status_code == 403 or (_ for _ in ()).throw(AssertionError("IDOR not blocked!")))
_check("Owner editing own doc -> 200", lambda: client.patch("/docs/1?text=clean", headers={"x-user": "author1"}).status_code == 200 or (_ for _ in ()).throw(AssertionError("Owner blocked!")))
`,
      runMode: 'fastapi'
    }
  ]
};

module.exports = {
  chaptersPart2: [chapter6Lesson, chapter7Lesson, chapter8Lesson, chapter9Lesson, chapter10Lesson]
};
