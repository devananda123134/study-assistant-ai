"""Examination preparation & Study Toolkit engine."""

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from google import genai
from google.genai import types

from .config import get_settings
from .database import get_db
from .llm_client import generate_content_resilient
from .prompts import BASE_SYSTEM_PROMPT, get_mark_distribution_rubric
from .rag import search_documents


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _dedupe_citations(hits: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    seen = set()
    citations = []
    for h in hits:
        key = (h["document_name"], h["page_number"], h["section_title"])
        if key in seen:
            continue
        seen.add(key)
        citations.append(
            {
                "source_type": "uploaded_document",
                "document_id": h["document_id"],
                "document_name": h["document_name"],
                "page_number": h["page_number"],
                "section_title": h["section_title"],
                "score": h["score"],
                "excerpt": h["content"][:240],
            }
        )
    return citations


def _format_context_block(hits: List[Dict[str, Any]]) -> str:
    if not hits:
        return "No matching excerpts were found in uploaded study materials."
    parts = []
    for idx, h in enumerate(hits, 1):
        parts.append(
            f"[Note {idx}] Document: {h['document_name']} | Page: {h['page_number']} | Section: {h['section_title']}\n"
            f"{h['content']}"
        )
    return "\n\n".join(parts)


def generate_exam_material(
    mode: str,
    topic: str,
    marks: Optional[int] = 5,
    subject: Optional[str] = None,
    count: int = 5,
    document_id: Optional[str] = None,
    document_ids: Optional[List[str]] = None,
    extra_input: Optional[str] = None,
) -> Dict[str, Any]:
    """Generate structured exam preparation & study toolkit materials prioritized from uploaded notes."""
    settings = get_settings()
    hits = search_documents(
        query=topic,
        top_k=8,
        subject=subject,
        document_id=document_id,
        document_ids=document_ids,
    )
    citations = _dedupe_citations(hits)
    context_text = _format_context_block(hits)

    if not settings.has_gemini_key:
        return {
            "ok": False,
            "mode": mode,
            "topic": topic,
            "grounded_in_notes": len(hits) > 0,
            "citations": citations,
            "error": (
                "GEMINI_API_KEY is not configured in backend/.env. "
                "Retrieved matching excerpts from your notes are shown in citations."
            ),
            "data": None,
        }

    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=45000),
    )
    safe_count = max(1, min(count, 15))
    safe_marks = marks if marks in {2, 3, 5, 10, 15} else 5

    if mode == "mark_answer":
        rubric = get_mark_distribution_rubric(safe_marks)
        prompt = (
            f"Generate a college exam model answer for the topic/question: '{topic}'.\n"
            f"Target Marks: {safe_marks}\n{rubric}\n\n"
            f"Uploaded Study Notes Context (prioritize this first; do not fabricate citations):\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "question": string,\n'
            '  "marks": integer,\n'
            '  "answer_markdown": string,\n'
            '  "key_points": [string],\n'
            '  "formulas_or_diagrams": [string],\n'
            '  "grounded_sources": [string],\n'
            '  "external_knowledge_used": boolean\n'
            "}"
        )
    elif mode == "mcqs":
        prompt = (
            f"Create {safe_count} college-level Multiple Choice Questions (MCQs) on '{topic}'.\n"
            f"Uploaded Study Notes Context (prioritize this first):\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "topic": string,\n'
            '  "questions": [\n'
            '    {"question": string, "options": [string, string, string, string], "correct_index": integer, "explanation": string, "source_ref": string}\n'
            "  ]\n"
            "}"
        )
    elif mode == "flashcards":
        prompt = (
            f"Create {safe_count} concise active-recall flashcards on '{topic}'.\n"
            f"Uploaded Study Notes Context (prioritize this first):\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "topic": string,\n'
            '  "cards": [{"front": string, "back": string, "hint": string, "source_ref": string}]\n'
            "}"
        )
    elif mode == "important_questions":
        prompt = (
            f"Generate {safe_count} important exam questions on '{topic}' grouped across 2-mark, 5-mark, and 10-mark weightages.\n"
            f"Uploaded Study Notes Context (prioritize this first):\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "topic": string,\n'
            '  "questions": [{"question": string, "marks": integer, "focus_area": string, "outline": string, "source_ref": string}]\n'
            "}"
        )
    elif mode == "question_paper":
        prompt = (
            f"Generate a complete college exam Question Paper on '{topic}' ({subject or 'General'}).\n"
            f"Uploaded Study Notes Context:\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "title": string,\n'
            '  "duration": "3 Hours",\n'
            '  "total_marks": integer,\n'
            '  "sections": [\n'
            '    {"name": string, "instructions": string, "questions": [{"number": string, "question": string, "marks": integer}]}\n'
            "  ]\n"
            "}"
        )
    elif mode == "concept_explainer":
        prompt = (
            f"Explain the academic concept '{topic}' clearly for a college student.\n"
            f"Level / angle requested: {extra_input or 'Beginner-friendly to exam-ready'}.\n"
            f"Uploaded Study Notes Context:\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "concept": string,\n'
            '  "simple_intuition": string,\n'
            '  "analogy": string,\n'
            '  "detailed_markdown": string,\n'
            '  "key_takeaways": [string]\n'
            "}"
        )
    elif mode == "code_explainer":
        prompt = (
            f"Explain the following code or algorithm in simple, clear terms with time/space complexity and dry run.\n"
            f"Topic: {topic}\nCode:\n{extra_input or topic}\n\n"
            f"Uploaded Study Notes Context:\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "title": string,\n'
            '  "overview": string,\n'
            '  "step_by_step": [string],\n'
            '  "time_complexity": string,\n'
            '  "space_complexity": string,\n'
            '  "explanation_markdown": string\n'
            "}"
        )
    elif mode == "mindmap":
        prompt = (
            f"Create a clean Mermaid mindmap diagram summarizing '{topic}'.\n"
            "Use strictly valid Mermaid `mindmap` syntax (indentation-based, simple ASCII words without quotes or special brackets).\n"
            f"Uploaded Study Notes Context:\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "title": string,\n'
            '  "mermaid_code": string,\n'
            '  "branches_summary": [string]\n'
            "}"
        )
    elif mode == "revision_planner":
        prompt = (
            f"Build a practical {safe_count}-day Revision Study Plan for '{topic}' ({subject or 'General'}).\n"
            f"Student schedule note: {extra_input or 'Standard college exam prep'}.\n"
            f"Uploaded Study Notes Context:\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "title": string,\n'
            '  "days": [{"day": string, "focus_topics": [string], "activities": [string], "goal": string}],\n'
            '  "tips": [string]\n'
            "}"
        )
    else:
        # chapter_summary or revision_notes
        prompt = (
            f"Prepare crisp, exam-ready {'chapter summary' if mode == 'chapter_summary' else 'revision notes'} for '{topic}'.\n"
            f"Uploaded Study Notes Context (prioritize this first):\n{context_text}\n\n"
            "Return valid JSON:\n"
            "{\n"
            '  "title": string,\n'
            '  "summary_markdown": string,\n'
            '  "key_definitions": [{"term": string, "definition": string}],\n'
            '  "key_formulas": [string],\n'
            '  "common_exam_traps": [string]\n'
            "}"
        )

    try:
        resp = generate_content_resilient(
            client=client,
            primary_model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=BASE_SYSTEM_PROMPT,
                response_mime_type="application/json",
                temperature=0.3,
            ),
        )
        parsed = json.loads(resp.text or "{}")
    except Exception as exc:
        return {
            "ok": False,
            "mode": mode,
            "topic": topic,
            "grounded_in_notes": len(hits) > 0,
            "citations": citations,
            "error": f"Failed to generate exam material: {exc}",
            "data": None,
        }

    session_id = str(uuid.uuid4())
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO exam_sessions (id, subject, mode, marks, prompt_topic, payload_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (session_id, subject or "General", mode, safe_marks, topic, json.dumps(parsed), _now_iso()),
        )

    return {
        "ok": True,
        "session_id": session_id,
        "mode": mode,
        "topic": topic,
        "marks": safe_marks,
        "grounded_in_notes": len(hits) > 0,
        "citations": citations,
        "data": parsed,
    }


def evaluate_student_answer(
    question: str,
    student_answer: str,
    max_marks: int = 5,
    subject: Optional[str] = None,
) -> Dict[str, Any]:
    """Evaluate a student's written answer against uploaded notes and exam rubric."""
    settings = get_settings()
    hits = search_documents(query=f"{question}\n{student_answer[:300]}", top_k=6, subject=subject)
    citations = _dedupe_citations(hits)
    context_text = _format_context_block(hits)

    if not settings.has_gemini_key:
        return {
            "ok": False,
            "citations": citations,
            "error": "GEMINI_API_KEY is not configured in backend/.env.",
            "evaluation": None,
        }

    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=45000),
    )
    prompt = (
        f"Evaluate the following college student's exam answer fairly and constructively.\n"
        f"Question ({max_marks} marks): {question}\n"
        f"Student's Answer:\n{student_answer}\n\n"
        f"Reference Study Notes:\n{context_text}\n\n"
        "Return valid JSON:\n"
        "{\n"
        '  "awarded_marks": number,\n'
        '  "max_marks": integer,\n'
        '  "percentage": number,\n'
        '  "strengths": [string],\n'
        '  "missing_points": [string],\n'
        '  "constructive_feedback": string,\n'
        '  "improved_model_answer": string\n'
        "}"
    )

    try:
        resp = generate_content_resilient(
            client=client,
            primary_model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=BASE_SYSTEM_PROMPT,
                response_mime_type="application/json",
                temperature=0.2,
            ),
        )
        evaluation = json.loads(resp.text or "{}")
        return {
            "ok": True,
            "citations": citations,
            "grounded_in_notes": len(hits) > 0,
            "evaluation": evaluation,
        }
    except Exception as exc:
        return {
            "ok": False,
            "citations": citations,
            "error": f"Evaluation failed: {exc}",
            "evaluation": None,
        }
