import importlib.util
from pathlib import Path

from fastapi.testclient import TestClient

LAB_ROOT = Path(__file__).resolve().parent.parent


def load_app(rel_path: str):
    spec = importlib.util.spec_from_file_location("lab_app", LAB_ROOT / rel_path)
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod.app


def test_chapter04_docs_and_routes():
    app = load_app("chapter04_routes/main.py")
    client = TestClient(app)
    assert client.get("/").status_code == 200
    assert client.get("/docs").status_code == 200
    assert client.get("/redoc").status_code == 200
    schema = client.get("/openapi.json").json()
    assert "/users/{user_id}" in schema["paths"]
    assert client.get("/users/5?verbose=true").json() == {"user_id": 5, "verbose": True}
    assert client.get("/users/abc").status_code == 422


def test_project1_notes_crud():
    app = load_app("project1_notes_api/main.py")
    client = TestClient(app)
    assert client.get("/docs").status_code == 200
    res = client.post("/notes", json={"title": "Shop", "body": "milk"})
    assert res.status_code == 201
    nid = res.json()["id"]
    assert client.patch(f"/notes/{nid}", json={"body": "bread"}).json()["title"] == "Shop"
    assert client.delete(f"/notes/{nid}").status_code == 204
    assert client.get(f"/notes/{nid}").status_code == 404


def test_project2_todo_sqlite(tmp_path, monkeypatch):
    monkeypatch.setenv("TODO_DB_PATH", str(tmp_path / "todos.db"))
    app = load_app("project2_todo_sqlite/main.py")
    with TestClient(app) as client:
        assert client.get("/docs").status_code == 200
        created = client.post("/todos", json={"title": "Learn SQL"})
        assert created.status_code == 201
        tid = created.json()["id"]
        assert len(client.get("/todos?done=false").json()) == 1
        assert client.patch(f"/todos/{tid}", json={"done": True}).json()["done"] is True
        assert client.delete(f"/todos/{tid}").status_code == 204


def test_project3_bookmarks_jwt():
    app = load_app("project3_bookmark_jwt/main.py")
    client = TestClient(app)
    assert client.get("/bookmarks").status_code == 401
    assert client.post("/register", json={"email": "a@test.com", "password": "strongpass1"}).status_code == 201
    tok = client.post("/login", data={"username": "a@test.com", "password": "strongpass1"}).json()["access_token"]
    headers = {"Authorization": f"Bearer {tok}"}
    bm = client.post("/bookmarks", json={"url": "https://fastapi.tiangolo.com", "title": "FastAPI docs"}, headers=headers)
    assert bm.status_code == 201
    assert len(client.get("/bookmarks", headers=headers).json()) == 1
    assert client.delete(f"/bookmarks/{bm.json()['id']}", headers=headers).status_code == 204


def test_project4_miniblog_rbac():
    app = load_app("project4_miniblog_rbac/main.py")
    client = TestClient(app)
    assert client.post("/register", json={"username": "boss", "password": "adminpass1"}).json()["role"] == "admin"
    assert client.post("/register", json={"username": "ravi", "password": "readerpass1"}).json()["role"] == "reader"
    admin_tok = client.post("/login", data={"username": "boss", "password": "adminpass1"}).json()["access_token"]
    ravi_tok = client.post("/login", data={"username": "ravi", "password": "readerpass1"}).json()["access_token"]
    assert client.post("/posts", json={"title": "Hi", "content": "x"}, headers={"Authorization": f"Bearer {ravi_tok}"}).status_code == 403
    assert client.put("/users/ravi/role?role=author", headers={"Authorization": f"Bearer {admin_tok}"}).status_code == 200
    assert client.post("/posts", json={"title": "Hi", "content": "hello"}, headers={"Authorization": f"Bearer {ravi_tok}"}).status_code == 201


def test_project5_url_shortener():
    app = load_app("project5_url_shortener/main.py")
    client = TestClient(app)
    res = client.post("/shorten", json={"url": "https://fastapi.tiangolo.com"})
    assert res.status_code == 201
    code = res.json()["code"]
    redir = client.get(f"/{code}", follow_redirects=False)
    assert redir.status_code == 307
    assert client.get(f"/stats/{code}").json()["clicks"] == 1


def test_unified_capstone_all_apis_and_swagger(tmp_path, monkeypatch):
    monkeypatch.setenv("UNIFIED_DB_PATH", str(tmp_path / "unified.db"))
    app = load_app("unified_mastery_api/main.py")
    with TestClient(app) as client:
        assert client.get("/docs").status_code == 200
        assert client.get("/redoc").status_code == 200
        spec = client.get("/openapi.json").json()
        op_count = sum(len(methods) for methods in spec["paths"].values())
        assert len(spec["paths"]) >= 18
        assert op_count >= 25
        assert client.get("/").headers.get("x-process-time") is not None
        assert client.post("/notes/", json={"title": "Pytest Note", "body": "ok"}).status_code == 201
        assert len(client.get("/notes/search?q=Pytest").json()) == 1
        assert client.post("/todos/", json={"title": "Ship FastAPI"}).status_code == 201
        assert client.get("/todos/stats").json()["total"] == 1
        assert client.post("/auth/register", json={"email": "cap@test.com", "password": "strongpass1"}).status_code == 201
        tok = client.post("/auth/login", data={"username": "cap@test.com", "password": "strongpass1"}).json()["access_token"]
        hdrs = {"Authorization": f"Bearer {tok}"}
        assert client.get("/auth/me", headers=hdrs).json()["role"] == "admin"
        assert client.post("/bookmarks/", json={"url": "https://fastapi.tiangolo.com", "title": "Docs", "tags": ["python"]}, headers=hdrs).status_code == 201
        assert client.post("/posts/", json={"title": "RBAC Post", "content": "Working!", "is_draft": False}, headers=hdrs).status_code == 201
        short = client.post("/short/shorten", json={"url": "https://fastapi.tiangolo.com", "custom_code": "fapi1"})
        assert short.status_code == 201
        assert client.get("/short/fapi1", follow_redirects=False).status_code == 307
