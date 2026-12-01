import datetime as dt
import os

import jwt
from fastapi import Depends, FastAPI, HTTPException, Response, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field, HttpUrl

# In production always require JWT_SECRET strictly via os.environ["JWT_SECRET"]
SECRET = os.environ.get("JWT_SECRET", "smartlearn-dev-jwt-secret-change-me-32b")
ALGO = "HS256"

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2 = OAuth2PasswordBearer(tokenUrl="/login")
app = FastAPI(title="Project 3: Bookmark API", version="1.0.0")

users: dict[str, dict] = {}
bookmarks: dict[int, dict] = {}
next_id = 1


class UserIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)


class BookmarkIn(BaseModel):
    url: HttpUrl
    title: str = Field(min_length=1, max_length=200)


def make_token(email: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    claims = {"sub": email, "iat": now, "exp": now + dt.timedelta(hours=1)}
    return jwt.encode(claims, SECRET, algorithm=ALGO)


def current_email(token: str = Depends(oauth2)) -> str:
    try:
        payload = jwt.decode(token, SECRET, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload["sub"]


@app.post("/register", status_code=201, tags=["auth"])
def register(data: UserIn):
    if data.email in users:
        raise HTTPException(status_code=409, detail="Email already registered")
    users[data.email] = {"password_hash": pwd.hash(data.password)}
    return {"email": data.email}


@app.post("/login", tags=["auth"])
def login(form: OAuth2PasswordRequestForm = Depends()):
    record = users.get(form.username)
    if record is None or not pwd.verify(form.password, record["password_hash"]):
        raise HTTPException(status_code=401, detail="Wrong email or password")
    return {"access_token": make_token(form.username), "token_type": "bearer"}


@app.post("/bookmarks", status_code=201, tags=["bookmarks"])
def add_bookmark(bm: BookmarkIn, email: str = Depends(current_email)):
    global next_id
    item = {"id": next_id, "owner": email, "url": str(bm.url), "title": bm.title}
    bookmarks[next_id] = item
    next_id += 1
    return item


@app.get("/bookmarks", tags=["bookmarks"])
def my_bookmarks(email: str = Depends(current_email)):
    return [b for b in bookmarks.values() if b["owner"] == email]


@app.delete("/bookmarks/{bm_id}", status_code=204, tags=["bookmarks"])
def delete_bookmark(bm_id: int, email: str = Depends(current_email)):
    item = bookmarks.get(bm_id)
    if item is None or item["owner"] != email:
        raise HTTPException(status_code=404, detail="Bookmark not found")
    del bookmarks[bm_id]
    return Response(status_code=204)

