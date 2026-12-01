# FastAPI & Python Backend Mastery — Local Virtual Env Practice Lab

Complete local virtual environment (`.venv`) and runnable FastAPI projects matching **Volume 1 & Volume 2** of the SmartLearn FastAPI Practical Course.

## 1. Activate Virtual Environment

### Windows (PowerShell)
```powershell
cd fastapi-lab
.\.venv\Scripts\Activate.ps1
```

### macOS / Linux
```bash
cd fastapi-lab
source .venv/bin/activate
```

## 2. Run Any Project with Interactive Swagger (`/docs`) & ReDoc (`/redoc`)

| Module | Launch Command | Swagger UI |
|---|---|---|
| Unified Capstone (All 5 Projects + Auth + RBAC) | `uvicorn unified_mastery_api.main:app --reload` | `http://127.0.0.1:8000/docs` |
| Chapter 4 Routes & APIRouter | `uvicorn chapter04_routes.main:app --reload` | `http://127.0.0.1:8000/docs` |
| Project 1: Notes API (In-Memory CRUD) | `uvicorn project1_notes_api.main:app --reload` | `http://127.0.0.1:8000/docs` |
| Project 2: Todo API (SQLite + Lifespan) | `uvicorn project2_todo_sqlite.main:app --reload` | `http://127.0.0.1:8000/docs` |
| Project 3: Bookmark API (JWT + Passlib) | `uvicorn project3_bookmark_jwt.main:app --reload` | `http://127.0.0.1:8000/docs` |
| Project 4: Mini Blog (RBAC + Roles) | `uvicorn project4_miniblog_rbac.main:app --reload` | `http://127.0.0.1:8000/docs` |
| Project 5: URL Shortener (307 Redirects) | `uvicorn project5_url_shortener.main:app --reload` | `http://127.0.0.1:8000/docs` |

## 3. Run Automated API & Swagger Verification Suite

```powershell
pytest -v
```

