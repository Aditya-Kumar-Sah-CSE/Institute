from itertools import count
from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

app = FastAPI(
    title="Project 1: Notes API",
    description="Full in-memory CRUD with POST, GET, PUT, PATCH (exclude_unset), and DELETE.",
    version="1.0.0",
)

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


def get_or_404(note_id: int) -> dict:
    if note_id not in notes:
        raise HTTPException(status_code=404, detail="Note not found")
    return notes[note_id]


@app.post("/notes", response_model=NoteOut, status_code=201, tags=["notes"])
def create_note(note: NoteIn):
    new_id = next(next_id)
    notes[new_id] = {"id": new_id, **note.model_dump()}
    return notes[new_id]


@app.get("/notes", response_model=list[NoteOut], tags=["notes"])
def list_notes():
    return list(notes.values())


@app.get("/notes/{note_id}", response_model=NoteOut, tags=["notes"])
def read_note(note_id: int):
    return get_or_404(note_id)


@app.put("/notes/{note_id}", response_model=NoteOut, tags=["notes"])
def replace_note(note_id: int, note: NoteIn):
    get_or_404(note_id)
    notes[note_id] = {"id": note_id, **note.model_dump()}
    return notes[note_id]


@app.patch("/notes/{note_id}", response_model=NoteOut, tags=["notes"])
def update_note(note_id: int, changes: NotePatch):
    note = get_or_404(note_id)
    note.update(changes.model_dump(exclude_unset=True))
    return note


@app.delete("/notes/{note_id}", status_code=204, tags=["notes"])
def delete_note(note_id: int):
    get_or_404(note_id)
    del notes[note_id]
    return Response(status_code=204)

