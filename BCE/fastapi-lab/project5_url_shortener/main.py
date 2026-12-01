import secrets
import string
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, HttpUrl

app = FastAPI(title="Project 5: URL Shortener with Redirects", version="1.0.0")

ALPHABET = string.ascii_letters + string.digits
links: dict[str, dict] = {}


class ShortenIn(BaseModel):
    url: HttpUrl


def new_code(length: int = 6) -> str:
    while True:
        code = "".join(secrets.choice(ALPHABET) for _ in range(length))
        if code not in links:
            return code


@app.post("/shorten", status_code=201, tags=["shortener"])
def shorten(data: ShortenIn):
    code = new_code()
    links[code] = {
        "target": str(data.url),
        "clicks": 0,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    return {"code": code, "short_path": f"/{code}"}


@app.get("/stats/{code}", tags=["shortener"])
def stats(code: str):
    if code not in links:
        raise HTTPException(status_code=404, detail="Short link not found")
    return {"code": code, **links[code]}


@app.get("/{code}", tags=["shortener"])
def follow(code: str):
    link = links.get(code)
    if link is None:
        raise HTTPException(status_code=404, detail="Short link not found")
    link["clicks"] += 1
    return RedirectResponse(url=link["target"], status_code=307)

