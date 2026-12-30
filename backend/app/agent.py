"""Augmented LLM orchestrator combining RAG, external tools, memory, and real-time SSE streaming."""

import json
import re
from typing import Any, Dict, Iterator, List, Optional

from google import genai
from google.genai import types

from .config import get_settings
from .dashboard import get_user_settings
from .llm_client import generate_content_resilient
from .memory import (
    append_message,
    ensure_conversation,
    get_conversation_messages,
    list_memories,
    update_conversation_title_if_default,
)
from .prompts import build_augmented_system_prompt, get_mark_distribution_rubric
from .rag import list_documents
from .tools import ToolExecutionCollector, execute_tool_call, get_gemini_tools

MAX_TOOL_ROUNDS = 6


def _dedupe_citations(citations: List[Dict[str, Any]], max_items: int = 8) -> List[Dict[str, Any]]:
    seen = set()
    unique: List[Dict[str, Any]] = []
    for c in citations:
        if c.get("source_type") == "uploaded_document":
            key = ("doc", c.get("document_name"), c.get("page_number"))
        else:
            key = ("web", c.get("url"))
        if key in seen:
            continue
        seen.add(key)
        unique.append(c)
        if len(unique) >= max_items:
            break
    return unique


def _explanation_mode_hint(mode: Optional[str]) -> Optional[str]:
    if not mode:
        return None
    mapping = {
        "simpler": "Explain in very simple, beginner-friendly language with everyday intuition.",
        "detailed": "Provide a thorough, in-depth academic explanation with examples, edge cases, and structured headings.",
        "step_by_step": "Break the explanation into clear numbered steps from fundamentals to conclusion.",
        "analogy": "Include a relatable real-world analogy before introducing formal definitions.",
        "exam_oriented": "Write in a clean exam-ready structure with definition, key points, formula/diagram, and conclusion.",
        "alternative": "The student did not understand the previous explanation; explain using a completely different angle and concrete example.",
        "exam_2": get_mark_distribution_rubric(2),
        "exam_3": get_mark_distribution_rubric(3),
        "exam_5": get_mark_distribution_rubric(5),
        "exam_10": get_mark_distribution_rubric(10),
        "exam_15": get_mark_distribution_rubric(15),
    }
    return mapping.get(mode, mode)


def _status_label_for_tool(tool_name: str) -> str:
    return {
        "search_study_materials": "Searching relevant document sections...",
        "get_document_overview": "Reading your notes...",
        "web_search": "Searching the web...",
        "calculate_math": "Performing calculations...",
        "run_python_code": "Running Python computation...",
        "extract_image_ocr": "Reading text from scanned notes...",
        "create_study_diagram": "Generating visual diagram...",
        "propose_memory_save": "Checking learning memory...",
    }.get(tool_name, f"Running {tool_name}...")


def _derive_context_suggestions(
    user_message: str,
    citations: List[Dict[str, Any]],
) -> Dict[str, List[str]]:
    """Build related concepts and suggested follow-up questions from citations and query."""
    concepts: List[str] = []
    for c in citations:
        sec = (c.get("section_title") or "").strip()
        if sec and sec not in concepts and len(sec) < 60:
            concepts.append(sec)
    if not concepts:
        words = [w for w in re.findall(r"[A-Za-z]{4,}", user_message) if w.lower() not in {"explain", "about", "what", "notes", "summary", "please"}]
        concepts = list(dict.fromkeys(words[:4]))

    topic_hint = concepts[0] if concepts else "this topic"
    follow_ups = [
        f"Create 5 practice MCQs on {topic_hint}",
        f"Write a 5-mark exam answer for {topic_hint}",
        f"Explain {topic_hint} with a simpler real-world analogy",
    ]
    return {"related_concepts": concepts[:6], "follow_up_questions": follow_ups}


def _offline_fallback_response(
    user_message: str,
    subject: Optional[str],
    collector: ToolExecutionCollector,
    document_id: Optional[str] = None,
    document_ids: Optional[List[str]] = None,
) -> str:
    """Provide truthful RAG retrieval when GEMINI_API_KEY is not configured yet."""
    rag_result = execute_tool_call(
        "search_study_materials",
        {"query": user_message, "subject": subject, "top_k": 4},
        collector,
        default_document_id=document_id,
        default_document_ids=document_ids,
    )
    matches = rag_result.get("matches", [])
    lines = [
        "### Gemini API Key Not Configured",
        "Your `GEMINI_API_KEY` is not set in `backend/.env`, so full LLM reasoning is currently paused.",
        "",
    ]
    if matches:
        lines.append("However, I searched your **uploaded study materials** and found these relevant passages:")
        for idx, m in enumerate(matches, 1):
            lines.append(
                f"{idx}. **{m['document_name']}** (Page {m['page_number']}, Section: _{m['section_title'] or 'General'}_, score `{m['score']}`):\n"
                f"   > {m['content'][:320].replace(chr(10), ' ')}..."
            )
    else:
        lines.append("No matching excerpts were found in your uploaded study materials (or none have been uploaded yet).")

    lines.extend(
        [
            "",
            "**Next step:** Add `GEMINI_API_KEY=your_key` to `backend/.env` and restart the backend server to enable full AI tutoring, OCR, diagrams, and exam synthesis.",
        ]
    )
    return "\n".join(lines)


def _prepare_chat_context(
    user_message: str,
    conversation_id: Optional[str],
    subject: Optional[str],
    explanation_mode: Optional[str],
    document_id: Optional[str],
    document_ids: Optional[List[str]],
    memory_enabled: Optional[bool],
) -> Dict[str, Any]:
    settings = get_settings()
    user_prefs = get_user_settings()
    use_memory = user_prefs["memory_enabled"] if memory_enabled is None else memory_enabled

    clean_subject = (subject or "General").strip() or "General"
    cid = ensure_conversation(conversation_id, subject=clean_subject)

    prior_messages = get_conversation_messages(cid, limit=14)
    append_message(cid, role="user", content=user_message, subject=clean_subject)
    update_conversation_title_if_default(cid, user_message)

    memories = list_memories(only_approved=True) if use_memory else []
    uploaded_docs = list_documents()

    effective_doc_ids = [d for d in (document_ids or []) if d]
    if document_id and document_id not in effective_doc_ids:
        effective_doc_ids.append(document_id)
    selected_doc = next((d for d in uploaded_docs if d["id"] == effective_doc_ids[0]), None) if effective_doc_ids else None

    mode_hint = _explanation_mode_hint(explanation_mode)
    system_prompt = build_augmented_system_prompt(
        memories=memories,
        uploaded_docs=uploaded_docs,
        active_subject=clean_subject,
        explanation_mode=mode_hint,
        selected_doc=selected_doc,
    )

    return {
        "settings": settings,
        "cid": cid,
        "clean_subject": clean_subject,
        "prior_messages": prior_messages,
        "system_prompt": system_prompt,
        "mode_hint": mode_hint,
        "use_memory": use_memory,
        "effective_doc_ids": effective_doc_ids,
    }


def _build_initial_contents(prior_messages: List[Dict[str, Any]], user_message: str, mode_hint: Optional[str]) -> List[types.Content]:
    contents: List[types.Content] = []
    for msg in prior_messages:
        role = "model" if msg["role"] == "assistant" else "user"
        contents.append(types.Content(role=role, parts=[types.Part.from_text(text=msg["content"])]))

    effective_prompt = user_message
    if mode_hint:
        effective_prompt = f"[Requested style/format: {mode_hint}]\n\n{user_message}"
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=effective_prompt)]))
    return contents


def run_study_chat(
    user_message: str,
    conversation_id: Optional[str] = None,
    subject: Optional[str] = None,
    explanation_mode: Optional[str] = None,
    document_id: Optional[str] = None,
    document_ids: Optional[List[str]] = None,
    web_search_enabled: bool = True,
    enabled_tools: Optional[List[str]] = None,
    memory_enabled: Optional[bool] = None,
) -> Dict[str, Any]:
    """Run one turn of the Augmented LLM Study Assistant (non-streaming JSON)."""
    ctx = _prepare_chat_context(
        user_message, conversation_id, subject, explanation_mode, document_id, document_ids, memory_enabled
    )
    settings = ctx["settings"]
    cid = ctx["cid"]
    clean_subject = ctx["clean_subject"]
    collector = ToolExecutionCollector()

    if not settings.has_gemini_key:
        reply_text = _offline_fallback_response(
            user_message,
            clean_subject,
            collector,
            document_id=document_id,
            document_ids=ctx["effective_doc_ids"],
        )
        citations = _dedupe_citations(collector.citations)
        saved_msg = append_message(
            cid,
            role="assistant",
            content=reply_text,
            citations=citations,
            tool_traces=collector.tool_traces,
            diagrams=collector.diagrams,
            memory_proposals=collector.memory_proposals,
            subject=clean_subject,
        )
        return {
            "conversation_id": cid,
            "message": saved_msg,
            "context_panel": _derive_context_suggestions(user_message, citations),
        }

    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=45000),
    )
    contents = _build_initial_contents(ctx["prior_messages"], user_message, ctx["mode_hint"])
    tools = get_gemini_tools(web_search_enabled=web_search_enabled, enabled_tools=enabled_tools)
    config = types.GenerateContentConfig(
        system_instruction=ctx["system_prompt"],
        tools=tools or None,
        temperature=0.35,
    )

    final_text = ""
    try:
        for _ in range(MAX_TOOL_ROUNDS):
            response = generate_content_resilient(
                client=client,
                primary_model=settings.gemini_model,
                contents=contents,
                config=config,
            )

            function_calls = getattr(response, "function_calls", None) or []
            if not function_calls:
                final_text = (response.text or "").strip()
                break

            if response.candidates and response.candidates[0].content:
                contents.append(response.candidates[0].content)

            fn_response_parts: List[types.Part] = []
            for fc in function_calls:
                fn_name = fc.name or ""
                fn_args = dict(fc.args or {})
                tool_output = execute_tool_call(
                    fn_name,
                    fn_args,
                    collector,
                    default_document_id=document_id,
                    default_document_ids=ctx["effective_doc_ids"],
                )
                fn_response_parts.append(
                    types.Part.from_function_response(
                        name=fn_name,
                        response={"result": tool_output},
                    )
                )

            contents.append(types.Content(role="user", parts=fn_response_parts))
        else:
            final_text = (
                "I reached the maximum number of tool steps while researching your question. "
                "Please try asking a more specific follow-up question."
            )
    except Exception as exc:
        err_text = str(exc)
        upper_err = err_text.upper()
        if any(
            k in upper_err
            for k in ("503", "504", "DEADLINE_EXCEEDED", "UNAVAILABLE", "TIMEOUT", "10053", "10054", "CONNECTION")
        ):
            final_text = (
                "The connection to Gemini was temporarily interrupted or timed out (`"
                + err_text[:120]
                + "`). Please try sending your question again."
            )
        else:
            final_text = (
                f"I encountered an error communicating with the Gemini API (`{exc}`). "
                "Please verify your `GEMINI_API_KEY` and `GEMINI_MODEL` in `backend/.env`."
            )

    if not final_text:
        final_text = "I could not generate a response for that query. Please try rephrasing your question."

    citations = _dedupe_citations(collector.citations)
    saved_msg = append_message(
        cid,
        role="assistant",
        content=final_text,
        citations=citations,
        tool_traces=collector.tool_traces,
        diagrams=collector.diagrams,
        memory_proposals=collector.memory_proposals,
        subject=clean_subject,
    )
    return {
        "conversation_id": cid,
        "message": saved_msg,
        "context_panel": _derive_context_suggestions(user_message, citations),
    }


def _sse(event: Dict[str, Any]) -> str:
    return f"data: {json.dumps(event)}\n\n"


def run_study_chat_stream(
    user_message: str,
    conversation_id: Optional[str] = None,
    subject: Optional[str] = None,
    explanation_mode: Optional[str] = None,
    document_id: Optional[str] = None,
    document_ids: Optional[List[str]] = None,
    web_search_enabled: bool = True,
    enabled_tools: Optional[List[str]] = None,
    memory_enabled: Optional[bool] = None,
) -> Iterator[str]:
    """Stream real-time status events, answer deltas, and final saved message via SSE."""
    yield _sse({"type": "status", "label": "Retrieving conversation context..."})
    ctx = _prepare_chat_context(
        user_message, conversation_id, subject, explanation_mode, document_id, document_ids, memory_enabled
    )
    settings = ctx["settings"]
    cid = ctx["cid"]
    clean_subject = ctx["clean_subject"]
    collector = ToolExecutionCollector()

    if not settings.has_gemini_key:
        yield _sse({"type": "status", "label": "Searching relevant document sections..."})
        reply_text = _offline_fallback_response(
            user_message,
            clean_subject,
            collector,
            document_id=document_id,
            document_ids=ctx["effective_doc_ids"],
        )
        citations = _dedupe_citations(collector.citations)
        saved_msg = append_message(
            cid,
            role="assistant",
            content=reply_text,
            citations=citations,
            tool_traces=collector.tool_traces,
            diagrams=collector.diagrams,
            memory_proposals=collector.memory_proposals,
            subject=clean_subject,
        )
        yield _sse({"type": "delta", "text": reply_text})
        yield _sse(
            {
                "type": "done",
                "conversation_id": cid,
                "message": saved_msg,
                "context_panel": _derive_context_suggestions(user_message, citations),
            }
        )
        return

    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=45000),
    )
    contents = _build_initial_contents(ctx["prior_messages"], user_message, ctx["mode_hint"])
    tools = get_gemini_tools(web_search_enabled=web_search_enabled, enabled_tools=enabled_tools)
    config = types.GenerateContentConfig(
        system_instruction=ctx["system_prompt"],
        tools=tools or None,
        temperature=0.35,
    )

    final_text = ""
    try:
        for round_idx in range(MAX_TOOL_ROUNDS):
            if round_idx == 0:
                yield _sse({"type": "status", "label": "Reading your notes..."})

            response = generate_content_resilient(
                client=client,
                primary_model=settings.gemini_model,
                contents=contents,
                config=config,
            )

            function_calls = getattr(response, "function_calls", None) or []
            if not function_calls:
                final_text = (response.text or "").strip()
                break

            if response.candidates and response.candidates[0].content:
                contents.append(response.candidates[0].content)

            fn_response_parts: List[types.Part] = []
            for fc in function_calls:
                fn_name = fc.name or ""
                fn_args = dict(fc.args or {})
                yield _sse({"type": "status", "label": _status_label_for_tool(fn_name)})
                tool_output = execute_tool_call(
                    fn_name,
                    fn_args,
                    collector,
                    default_document_id=document_id,
                    default_document_ids=ctx["effective_doc_ids"],
                )
                fn_response_parts.append(
                    types.Part.from_function_response(
                        name=fn_name,
                        response={"result": tool_output},
                    )
                )

            contents.append(types.Content(role="user", parts=fn_response_parts))
        else:
            final_text = (
                "I reached the maximum number of tool steps while researching your question. "
                "Please try asking a more specific follow-up question."
            )
    except Exception as exc:
        err_text = str(exc)
        upper_err = err_text.upper()
        if any(
            k in upper_err
            for k in ("503", "504", "DEADLINE_EXCEEDED", "UNAVAILABLE", "TIMEOUT", "10053", "10054", "CONNECTION")
        ):
            final_text = (
                "The connection to Gemini was temporarily interrupted or timed out (`"
                + err_text[:120]
                + "`). Please try sending your question again."
            )
        else:
            final_text = (
                f"I encountered an error communicating with the Gemini API (`{exc}`). "
                "Please verify your `GEMINI_API_KEY` and `GEMINI_MODEL` in `backend/.env`."
            )

    if not final_text:
        final_text = "I could not generate a response for that query. Please try rephrasing your question."

    yield _sse({"type": "status", "label": "Generating explanation..."})
    # Stream final response smoothly in natural word chunks
    tokens = re.findall(r"\S+\s*", final_text)
    if not tokens:
        yield _sse({"type": "delta", "text": final_text})
    else:
        step = max(1, min(6, len(tokens) // 25 + 1))
        for i in range(0, len(tokens), step):
            yield _sse({"type": "delta", "text": "".join(tokens[i : i + step])})

    citations = _dedupe_citations(collector.citations)
    saved_msg = append_message(
        cid,
        role="assistant",
        content=final_text,
        citations=citations,
        tool_traces=collector.tool_traces,
        diagrams=collector.diagrams,
        memory_proposals=collector.memory_proposals,
        subject=clean_subject,
    )
    yield _sse(
        {
            "type": "done",
            "conversation_id": cid,
            "message": saved_msg,
            "context_panel": _derive_context_suggestions(user_message, citations),
        }
    )
