"""FastAPI entrypoint for the Augmented LLM AI Study Assistant."""

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional
import uuid

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .agent import run_study_chat, run_study_chat_stream
from .config import get_settings
from .dashboard import (
    delete_saved_answer,
    get_dashboard_summary,
    get_user_settings,
    list_saved_answers,
    record_quiz_attempt,
    save_answer,
    update_user_settings,
)
from .database import init_db
from .exam import evaluate_student_answer, generate_exam_material
from .memory import (
    clear_all_memories,
    delete_conversation,
    delete_memory,
    get_conversation_messages,
    list_conversations,
    list_memories,
    save_memory,
    update_memory,
)
from .rag import (
    SUPPORTED_EXTENSIONS,
    delete_document,
    get_document_preview,
    ingest_document,
    list_documents,
    rename_document,
    search_documents,
)
from .tools import calculate_math, run_python_code

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize SQLite tables and upload directories on server start."""
    settings.data_path
    settings.uploads_path
    init_db()
    yield


app = FastAPI(
    title="AI Study Assistant — Augmented LLM API",
    version="2.0.0",
    description="RAG, Web Search, Computational Tools, Short/Long-Term Memory, Streaming, and Exam Prep API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------

class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=6000)
    conversation_id: Optional[str] = None
    subject: Optional[str] = "General"
    explanation_mode: Optional[str] = None
    document_id: Optional[str] = None
    document_ids: Optional[List[str]] = None
    web_search_enabled: bool = True
    enabled_tools: Optional[List[str]] = None
    memory_enabled: Optional[bool] = None


class DocumentPatchRequest(BaseModel):
    filename: Optional[str] = Field(default=None, max_length=160)
    subject: Optional[str] = Field(default=None, max_length=80)


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=1000)
    subject: Optional[str] = None
    top_k: int = Field(default=5, ge=1, le=20)
    document_id: Optional[str] = None
    document_ids: Optional[List[str]] = None


class MemoryCreateRequest(BaseModel):
    category: str = Field(..., min_length=2, max_length=40)
    key: str = Field(..., min_length=1, max_length=120)
    value: str = Field(..., min_length=1, max_length=500)
    subject: str = ""
    permission_granted: bool = True


class MemoryUpdateRequest(BaseModel):
    value: Optional[str] = Field(default=None, max_length=500)
    category: Optional[str] = Field(default=None, max_length=40)
    subject: Optional[str] = Field(default=None, max_length=80)


class ExamGenerateRequest(BaseModel):
    mode: str = Field(
        ...,
        pattern="^(mark_answer|mcqs|flashcards|important_questions|chapter_summary|revision_notes|question_paper|concept_explainer|code_explainer|mindmap|revision_planner)$",
    )
    topic: str = Field(..., min_length=1, max_length=1500)
    marks: Optional[int] = 5
    subject: Optional[str] = "General"
    count: int = Field(default=5, ge=1, le=15)
    document_id: Optional[str] = None
    document_ids: Optional[List[str]] = None
    extra_input: Optional[str] = Field(default=None, max_length=4000)


class ExamEvaluateRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=1000)
    student_answer: str = Field(..., min_length=3, max_length=8000)
    max_marks: int = Field(default=5, ge=1, le=20)
    subject: Optional[str] = "General"


class QuizAttemptRequest(BaseModel):
    topic: str = Field(..., min_length=1, max_length=120)
    subject: str = "General"
    score: int = Field(..., ge=0)
    total: int = Field(..., ge=1)


class SavedAnswerCreateRequest(BaseModel):
    message_id: str = ""
    title: str = Field(..., min_length=1, max_length=140)
    content: str = Field(..., min_length=1)
    subject: str = "General"
    citations: List[Dict[str, Any]] = Field(default_factory=list)


class UserSettingsPatchRequest(BaseModel):
    memory_enabled: Optional[bool] = None
    web_search_default: Optional[bool] = None
    theme: Optional[str] = None
    preferred_style: Optional[str] = None
    student_name: Optional[str] = None
    student_course: Optional[str] = None


class CalculatorRequest(BaseModel):
    expression: str = Field(..., min_length=1, max_length=300)
    operation: str = "evaluate"
    variable: str = "x"


class PythonRunRequest(BaseModel):
    code: str = Field(..., min_length=1, max_length=8000)


# ---------------------------------------------------------------------------
# Health & Status
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health_check() -> dict:
    """Return service health and configuration readiness."""
    current = get_settings()
    docs = list_documents()
    mems = list_memories(only_approved=False)
    return {
        "status": "ok",
        "gemini_configured": current.has_gemini_key,
        "gemini_model": current.gemini_model,
        "document_count": len(docs),
        "memory_count": len(mems),
    }


# ---------------------------------------------------------------------------
# Study Materials (RAG)
# ---------------------------------------------------------------------------

@app.get("/api/documents")
def api_list_documents() -> dict:
    return {"documents": list_documents()}


@app.post("/api/documents/upload")
async def api_upload_document(
    file: UploadFile = File(...),
    subject: str = Form(default="General"),
) -> dict:
    current = get_settings()
    filename = Path(file.filename or "upload.txt").name
    suffix = Path(filename).suffix.lower()
    if suffix not in SUPPORTED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{suffix}'. Allowed: {', '.join(sorted(SUPPORTED_EXTENSIONS))}",
        )

    max_bytes = current.max_upload_mb * 1024 * 1024
    dest_name = f"{uuid.uuid4().hex}_{filename}"
    dest_path = current.uploads_path / dest_name

    size = 0
    try:
        with open(dest_path, "wb") as out:
            while chunk := await file.read(1024 * 256):
                size += len(chunk)
                if size > max_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds {current.max_upload_mb} MB upload limit.",
                    )
                out.write(chunk)
        doc_record = ingest_document(dest_path, original_filename=filename, subject=subject)
    except HTTPException:
        if dest_path.exists():
            dest_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        if dest_path.exists():
            dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Document ingestion failed: {exc}") from exc

    return {"document": doc_record}


@app.patch("/api/documents/{document_id}")
def api_patch_document(document_id: str, req: DocumentPatchRequest) -> dict:
    updated = rename_document(document_id, filename=req.filename, subject=req.subject)
    if not updated:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {"document": updated}


@app.get("/api/documents/{document_id}/preview")
def api_preview_document(document_id: str, page: Optional[int] = Query(default=None, ge=1)) -> dict:
    preview = get_document_preview(document_id, page_number=page)
    if not preview:
        raise HTTPException(status_code=404, detail="Document not found.")
    return preview


@app.delete("/api/documents/{document_id}")
def api_delete_document(document_id: str) -> dict:
    deleted = delete_document(document_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {"deleted": True, "document_id": document_id}


@app.post("/api/documents/search")
def api_search_documents(req: SearchRequest) -> dict:
    hits = search_documents(
        query=req.query,
        top_k=req.top_k,
        subject=req.subject,
        document_id=req.document_id,
        document_ids=req.document_ids,
    )
    return {"matches": hits}


# ---------------------------------------------------------------------------
# Chat & Streaming
# ---------------------------------------------------------------------------

@app.get("/api/conversations")
def api_list_conversations() -> dict:
    return {"conversations": list_conversations()}


@app.get("/api/conversations/{conversation_id}")
def api_get_conversation(conversation_id: str) -> dict:
    messages = get_conversation_messages(conversation_id, limit=100)
    return {"conversation_id": conversation_id, "messages": messages}


@app.delete("/api/conversations/{conversation_id}")
def api_delete_conversation(conversation_id: str) -> dict:
    deleted = delete_conversation(conversation_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return {"deleted": True, "conversation_id": conversation_id}


@app.post("/api/chat")
def api_chat(req: ChatRequest) -> dict:
    return run_study_chat(
        user_message=req.message,
        conversation_id=req.conversation_id,
        subject=req.subject,
        explanation_mode=req.explanation_mode,
        document_id=req.document_id,
        document_ids=req.document_ids,
        web_search_enabled=req.web_search_enabled,
        enabled_tools=req.enabled_tools,
        memory_enabled=req.memory_enabled,
    )


@app.post("/api/chat/stream")
def api_chat_stream(req: ChatRequest) -> StreamingResponse:
    generator = run_study_chat_stream(
        user_message=req.message,
        conversation_id=req.conversation_id,
        subject=req.subject,
        explanation_mode=req.explanation_mode,
        document_id=req.document_id,
        document_ids=req.document_ids,
        web_search_enabled=req.web_search_enabled,
        enabled_tools=req.enabled_tools,
        memory_enabled=req.memory_enabled,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ---------------------------------------------------------------------------
# Long-Term Memory (Permission-Gated & Student-Managed)
# ---------------------------------------------------------------------------

@app.get("/api/memory")
def api_list_memory() -> dict:
    return {"memories": list_memories(only_approved=False)}


@app.post("/api/memory")
def api_create_memory(req: MemoryCreateRequest) -> dict:
    if not req.permission_granted:
        raise HTTPException(status_code=403, detail="User permission is required to store long-term memory.")
    mem = save_memory(
        category=req.category,
        key=req.key,
        value=req.value,
        subject=req.subject,
        permission_granted=True,
    )
    return {"memory": mem}


@app.patch("/api/memory/{memory_id}")
def api_update_memory(memory_id: str, req: MemoryUpdateRequest) -> dict:
    updated = update_memory(memory_id, value=req.value, category=req.category, subject=req.subject)
    if not updated:
        raise HTTPException(status_code=404, detail="Memory item not found.")
    return {"memory": updated}


@app.delete("/api/memory/{memory_id}")
def api_delete_memory(memory_id: str) -> dict:
    deleted = delete_memory(memory_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Memory item not found.")
    return {"deleted": True, "memory_id": memory_id}


@app.delete("/api/memory")
def api_clear_memory() -> dict:
    count = clear_all_memories()
    return {"deleted_count": count}


# ---------------------------------------------------------------------------
# Saved Answers, Dashboard, Quiz Attempts & Settings
# ---------------------------------------------------------------------------

@app.get("/api/saved-answers")
def api_list_saved_answers() -> dict:
    return {"saved_answers": list_saved_answers()}


@app.post("/api/saved-answers")
def api_save_answer(req: SavedAnswerCreateRequest) -> dict:
    item = save_answer(
        title=req.title,
        content=req.content,
        subject=req.subject,
        message_id=req.message_id,
        citations=req.citations,
    )
    return {"saved_answer": item}


@app.delete("/api/saved-answers/{saved_id}")
def api_delete_saved_answer(saved_id: str) -> dict:
    if not delete_saved_answer(saved_id):
        raise HTTPException(status_code=404, detail="Saved answer not found.")
    return {"deleted": True, "id": saved_id}


@app.get("/api/settings")
def api_get_settings() -> dict:
    return {"settings": get_user_settings()}


@app.patch("/api/settings")
def api_patch_settings(req: UserSettingsPatchRequest) -> dict:
    patch = {k: v for k, v in req.model_dump().items() if v is not None}
    return {"settings": update_user_settings(patch)}


@app.get("/api/dashboard")
def api_dashboard() -> dict:
    return get_dashboard_summary()


@app.post("/api/exam/quiz-attempt")
def api_record_quiz_attempt(req: QuizAttemptRequest) -> dict:
    attempt = record_quiz_attempt(req.topic, req.subject, req.score, req.total)
    return {"attempt": attempt}


# ---------------------------------------------------------------------------
# Examination Preparation & Study Toolkit
# ---------------------------------------------------------------------------

@app.post("/api/exam/generate")
def api_exam_generate(req: ExamGenerateRequest) -> dict:
    return generate_exam_material(
        mode=req.mode,
        topic=req.topic,
        marks=req.marks,
        subject=req.subject,
        count=req.count,
        document_id=req.document_id,
        document_ids=req.document_ids,
        extra_input=req.extra_input,
    )


@app.post("/api/exam/evaluate")
def api_exam_evaluate(req: ExamEvaluateRequest) -> dict:
    return evaluate_student_answer(
        question=req.question,
        student_answer=req.student_answer,
        max_marks=req.max_marks,
        subject=req.subject,
    )


# ---------------------------------------------------------------------------
# Direct Tool Endpoints (Calculator & Python Sandbox)
# ---------------------------------------------------------------------------

@app.post("/api/tools/calculate")
def api_tool_calculate(req: CalculatorRequest) -> dict:
    return calculate_math(expression=req.expression, operation=req.operation, variable=req.variable)


@app.post("/api/tools/python")
def api_tool_python(req: PythonRunRequest) -> dict:
    return run_python_code(code=req.code)
