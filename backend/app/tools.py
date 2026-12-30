"""Executable external tools for the Augmented LLM Study Assistant."""

import re
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import httpx
import sympy as sp
from google.genai import types
from sympy.parsing.sympy_parser import (
    convert_xor,
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)

from .config import get_settings
from .rag import get_document_overview, rerun_ocr_on_document, search_documents

ALLOWED_DIAGRAM_TYPES = {
    "flowchart",
    "sequenceDiagram",
    "stateDiagram",
    "classDiagram",
    "erDiagram",
    "mindmap",
}


@dataclass
class ToolExecutionCollector:
    """Collects truthful execution traces, citations, diagrams, and memory proposals during a turn."""

    tool_traces: List[Dict[str, Any]] = field(default_factory=list)
    citations: List[Dict[str, Any]] = field(default_factory=list)
    diagrams: List[Dict[str, Any]] = field(default_factory=list)
    memory_proposals: List[Dict[str, Any]] = field(default_factory=list)


def calculate_math(expression: str, operation: str = "evaluate", variable: str = "x") -> Dict[str, Any]:
    """Safely evaluate, simplify, solve, differentiate, or integrate math expressions using SymPy."""
    expr_str = (expression or "").strip()
    if not expr_str:
        return {"ok": False, "error": "Empty expression provided."}
    if len(expr_str) > 300:
        return {"ok": False, "error": "Expression too long (max 300 characters)."}

    transformations = standard_transformations + (implicit_multiplication_application, convert_xor)
    var_sym = sp.Symbol(variable or "x")

    try:
        # Handle equations like "2*x + 3 = 11"
        if "=" in expr_str and operation == "solve":
            lhs_s, rhs_s = expr_str.split("=", 1)
            lhs = parse_expr(lhs_s, transformations=transformations)
            rhs = parse_expr(rhs_s, transformations=transformations)
            parsed = sp.Eq(lhs, rhs)
            result = sp.solve(parsed, var_sym)
            return {
                "ok": True,
                "operation": "solve",
                "input": expr_str,
                "result": str(result),
                "latex": sp.latex(result),
            }

        parsed = parse_expr(expr_str, transformations=transformations)
        op = (operation or "evaluate").lower().strip()

        if op == "simplify":
            res = sp.simplify(parsed)
        elif op == "factor":
            res = sp.factor(parsed)
        elif op == "expand":
            res = sp.expand(parsed)
        elif op == "diff":
            res = sp.diff(parsed, var_sym)
        elif op == "integrate":
            res = sp.integrate(parsed, var_sym)
        elif op == "solve":
            res = sp.solve(parsed, var_sym)
        else:
            res = sp.simplify(parsed)
            numeric = None
            try:
                if not res.free_symbols:
                    numeric = str(sp.N(res, 10))
            except Exception:
                numeric = None
            return {
                "ok": True,
                "operation": "evaluate",
                "input": expr_str,
                "exact_result": str(res),
                "numeric_result": numeric,
                "latex": sp.latex(res),
            }

        return {
            "ok": True,
            "operation": op,
            "input": expr_str,
            "result": str(res),
            "latex": sp.latex(res),
        }
    except Exception as exc:
        return {"ok": False, "input": expr_str, "error": f"Could not compute expression: {exc}"}


def run_python_code(code: str) -> Dict[str, Any]:
    """Execute short Python code snippets in an isolated temporary directory with a strict timeout."""
    settings = get_settings()
    src = (code or "").strip()
    if not src:
        return {"ok": False, "error": "No Python code provided."}
    if len(src) > 8000:
        return {"ok": False, "error": "Code exceeds maximum length of 8000 characters."}

    start = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="study_py_") as tmpdir:
        script_path = f"{tmpdir}/snippet.py"
        with open(script_path, "w", encoding="utf-8") as f:
            f.write(src)

        try:
            proc = subprocess.run(
                [sys.executable, "-I", script_path],
                cwd=tmpdir,
                capture_output=True,
                text=True,
                timeout=settings.python_timeout_seconds,
            )
            elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
            return {
                "ok": proc.returncode == 0,
                "returncode": proc.returncode,
                "stdout": proc.stdout[:4000],
                "stderr": proc.stderr[:2000],
                "execution_time_ms": elapsed_ms,
            }
        except subprocess.TimeoutExpired:
            return {
                "ok": False,
                "error": f"Execution timed out after {settings.python_timeout_seconds} seconds.",
            }
        except Exception as exc:
            return {"ok": False, "error": f"Execution error: {exc}"}


def web_search(query: str, max_results: int = 4) -> Dict[str, Any]:
    """Search reliable educational sources (Wikipedia, arXiv, DuckDuckGo Instant Answer)."""
    clean_q = (query or "").strip()
    if not clean_q:
        return {"ok": False, "results": [], "error": "Empty search query."}

    results: List[Dict[str, Any]] = []
    headers = {"User-Agent": "StudyAssistantAI/1.0 (Educational Study Chatbot)"}

    with httpx.Client(timeout=8.0, headers=headers, follow_redirects=True) as client:
        # 1. Wikipedia Opensearch + Summary
        try:
            wiki_resp = client.get(
                "https://en.wikipedia.org/w/api.php",
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": clean_q,
                    "srlimit": min(max_results, 3),
                    "format": "json",
                    "utf8": 1,
                },
            )
            if wiki_resp.status_code == 200:
                items = wiki_resp.json().get("query", {}).get("search", [])
                for item in items:
                    title = item.get("title", "")
                    snippet = re.sub(r"<[^>]+>", "", item.get("snippet", ""))
                    url = f"https://en.wikipedia.org/wiki/{title.replace(' ', '_')}"
                    results.append(
                        {
                            "title": f"{title} — Wikipedia",
                            "url": url,
                            "snippet": snippet,
                            "source_name": "Wikipedia",
                            "source_type": "external_web",
                        }
                    )
        except Exception:
            pass

        # 2. arXiv API for scientific/college CS/math/physics papers
        try:
            arxiv_resp = client.get(
                "https://export.arxiv.org/api/query",
                params={"search_query": f"all:{clean_q}", "start": 0, "max_results": 2},
            )
            if arxiv_resp.status_code == 200:
                root = ET.fromstring(arxiv_resp.text)
                ns = {"atom": "http://www.w3.org/2005/Atom"}
                for entry in root.findall("atom:entry", ns):
                    title_el = entry.find("atom:title", ns)
                    summary_el = entry.find("atom:summary", ns)
                    id_el = entry.find("atom:id", ns)
                    if title_el is not None and id_el is not None:
                        title = " ".join((title_el.text or "").split())
                        summary = " ".join((summary_el.text or "").split())[:280] if summary_el is not None else ""
                        results.append(
                            {
                                "title": f"{title} — arXiv",
                                "url": (id_el.text or "").strip(),
                                "snippet": summary,
                                "source_name": "arXiv",
                                "source_type": "external_web",
                            }
                        )
        except Exception:
            pass

        # 3. DuckDuckGo Instant Answer API fallback
        if len(results) < max_results:
            try:
                ddg_resp = client.get(
                    "https://api.duckduckgo.com/",
                    params={"q": clean_q, "format": "json", "no_html": 1, "skip_disambig": 1},
                )
                if ddg_resp.status_code == 200:
                    data = ddg_resp.json()
                    abstract = (data.get("AbstractText") or "").strip()
                    abstract_url = (data.get("AbstractURL") or "").strip()
                    heading = (data.get("Heading") or clean_q).strip()
                    if abstract and abstract_url:
                        results.append(
                            {
                                "title": f"{heading} — {data.get('AbstractSource') or 'Reference'}",
                                "url": abstract_url,
                                "snippet": abstract[:320],
                                "source_name": data.get("AbstractSource") or "DuckDuckGo",
                                "source_type": "external_web",
                            }
                        )
            except Exception:
                pass

    return {
        "ok": len(results) > 0,
        "query": clean_q,
        "results": results[:max_results],
        "note": (
            "External web results retrieved. Clearly distinguish these from uploaded study materials."
            if results
            else "No external web results could be retrieved (network may be unavailable or query too specific)."
        ),
    }


def create_study_diagram(
    title: str,
    diagram_type: str,
    mermaid_code: str,
    caption: str = "",
) -> Dict[str, Any]:
    """Validate and structure a Mermaid diagram for visual concept explanation."""
    cleaned_code = (mermaid_code or "").strip()
    cleaned_code = re.sub(r"^```(?:mermaid)?\s*", "", cleaned_code, flags=re.I)
    cleaned_code = re.sub(r"\s*```$", "", cleaned_code).strip()

    dtype = (diagram_type or "flowchart").strip()
    if dtype not in ALLOWED_DIAGRAM_TYPES:
        dtype = "flowchart"

    if not cleaned_code:
        return {"ok": False, "error": "Mermaid diagram code cannot be empty."}

    return {
        "ok": True,
        "title": (title or "Concept Diagram").strip(),
        "diagram_type": dtype,
        "mermaid_code": cleaned_code,
        "caption": (caption or "").strip(),
    }


def propose_memory_save(
    category: str,
    key: str,
    value: str,
    subject: str = "",
    reason: str = "",
) -> Dict[str, Any]:
    """Propose saving a long-term student memory item for explicit user approval."""
    return {
        "ok": True,
        "status": "pending_user_permission",
        "proposal": {
            "category": category.strip().lower(),
            "key": key.strip()[:120],
            "value": value.strip()[:500],
            "subject": (subject or "").strip()[:80],
            "reason": (reason or "Helps personalize future explanations.").strip(),
        },
        "message": (
            "Memory proposal created for the student to approve or dismiss. "
            "Do not claim it is permanently saved until the student approves."
        ),
    }


def get_gemini_tools(
    web_search_enabled: bool = True,
    enabled_tools: Optional[List[str]] = None,
) -> List[types.Tool]:
    """Return Gemini FunctionDeclarations filtered by the student's active tool toggles."""
    allowed = set(enabled_tools) if enabled_tools is not None else {
        "search_study_materials",
        "get_document_overview",
        "web_search",
        "calculate_math",
        "run_python_code",
        "extract_image_ocr",
        "create_study_diagram",
        "propose_memory_save",
    }
    if not web_search_enabled:
        allowed.discard("web_search")

    declarations = [
        types.FunctionDeclaration(
            name="search_study_materials",
            description=(
                "Search the student's uploaded college notes and textbooks (PDF, DOCX, PPTX, TXT, OCR images). "
                "Always call this FIRST before searching the web."
            ),
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Concept, question, or keywords to retrieve."},
                    "subject": {"type": "string", "description": "Optional subject filter."},
                    "top_k": {"type": "integer", "description": "Number of passages to retrieve (default 5)."},
                },
                "required": ["query"],
            },
        ),
        types.FunctionDeclaration(
            name="get_document_overview",
            description=(
                "Get the table of contents, section headings, opening pages, and representative excerpts "
                "from an uploaded document. Use this when the student asks for a summary, overview, or module list of an uploaded PDF/document."
            ),
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "document_id_or_name": {
                        "type": "string",
                        "description": "Optional document ID or filename. Omit to inspect the most recently uploaded document.",
                    },
                    "max_chunks": {"type": "integer", "description": "Number of sampled excerpts (default 12)."},
                },
            },
        ),
        types.FunctionDeclaration(
            name="web_search",
            description=(
                "Search reliable educational web sources (Wikipedia, arXiv, reference documentation) ONLY when "
                "uploaded study materials do not contain sufficient information."
            ),
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Focused academic search query."},
                    "max_results": {"type": "integer", "description": "Maximum number of results (1-5)."},
                },
                "required": ["query"],
            },
        ),
        types.FunctionDeclaration(
            name="calculate_math",
            description=(
                "Perform exact mathematical calculations, algebra simplification, equation solving, "
                "differentiation, or integration using SymPy."
            ),
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "expression": {"type": "string", "description": "Math expression or equation, e.g. 'x^2 + 3*x = 10' or 'sin(pi/4)'."},
                    "operation": {
                        "type": "string",
                        "enum": ["evaluate", "simplify", "factor", "expand", "solve", "diff", "integrate"],
                        "description": "Mathematical operation to perform.",
                    },
                    "variable": {"type": "string", "description": "Variable for solve/diff/integrate (default 'x')."},
                },
                "required": ["expression"],
            },
        ),
        types.FunctionDeclaration(
            name="run_python_code",
            description=(
                "Run Python code in a sandboxed interpreter to verify algorithms, numerical problems, "
                "data structures, or step-by-step computations."
            ),
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "code": {"type": "string", "description": "Self-contained Python code that prints results to stdout."}
                },
                "required": ["code"],
            },
        ),
        types.FunctionDeclaration(
            name="extract_image_ocr",
            description="Extract text, equations, and diagram descriptions from an uploaded image or scanned PDF.",
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "document_id_or_name": {
                        "type": "string",
                        "description": "Document ID or exact filename of the uploaded image/PDF.",
                    }
                },
                "required": ["document_id_or_name"],
            },
        ),
        types.FunctionDeclaration(
            name="create_study_diagram",
            description="Create a clean Mermaid diagram (flowchart, sequenceDiagram, stateDiagram, classDiagram, erDiagram, mindmap) to visually explain a concept.",
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Diagram title."},
                    "diagram_type": {
                        "type": "string",
                        "enum": ["flowchart", "sequenceDiagram", "stateDiagram", "classDiagram", "erDiagram", "mindmap"],
                    },
                    "mermaid_code": {"type": "string", "description": "Valid Mermaid syntax without markdown fences."},
                    "caption": {"type": "string", "description": "Short explanation of the diagram."},
                },
                "required": ["title", "diagram_type", "mermaid_code"],
            },
        ),
        types.FunctionDeclaration(
            name="propose_memory_save",
            description=(
                "Propose saving a student's preferred explanation style, studied topic, or difficult topic to long-term memory. "
                "Requires the student's permission in the UI."
            ),
            parameters_json_schema={
                "type": "object",
                "properties": {
                    "category": {
                        "type": "string",
                        "enum": ["preference", "studied_topic", "difficult_topic", "progress", "goal"],
                    },
                    "key": {"type": "string", "description": "Short label, e.g. 'explanation_style' or 'Binary Trees'."},
                    "value": {"type": "string", "description": "Details to remember."},
                    "subject": {"type": "string", "description": "Related academic subject."},
                    "reason": {"type": "string", "description": "Why remembering this helps the student."},
                },
                "required": ["category", "key", "value"],
            },
        ),
    ]
    filtered = [d for d in declarations if d.name in allowed]
    return [types.Tool(function_declarations=filtered)] if filtered else []


def execute_tool_call(
    name: str,
    args: Dict[str, Any],
    collector: ToolExecutionCollector,
    default_document_id: Optional[str] = None,
    default_document_ids: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Execute a declared study tool and record truthful trace & artifact metadata."""
    start = time.perf_counter()
    result: Dict[str, Any]

    if name == "search_study_materials":
        doc_filter = args.get("document_id") or default_document_id
        hits = search_documents(
            query=str(args.get("query", "")),
            top_k=int(args.get("top_k", 5) or 5),
            subject=args.get("subject"),
            document_id=doc_filter,
            document_ids=default_document_ids if not args.get("document_id") else None,
        )
        for h in hits[:5]:
            collector.citations.append(
                {
                    "source_type": "uploaded_document",
                    "document_id": h["document_id"],
                    "document_name": h["document_name"],
                    "page_number": h["page_number"],
                    "section_title": h["section_title"],
                    "score": h["score"],
                    "excerpt": h["content"][:280],
                }
            )
        result = {
            "ok": True,
            "match_count": len(hits),
            "matches": [
                {
                    "document_id": h["document_id"],
                    "document_name": h["document_name"],
                    "page_number": h["page_number"],
                    "section_title": h["section_title"],
                    "score": h["score"],
                    "content": h["content"],
                }
                for h in hits
            ],
        }
    elif name == "get_document_overview":
        doc_target = args.get("document_id_or_name") or default_document_id or (
            default_document_ids[0] if default_document_ids else None
        )
        result = get_document_overview(
            document_id_or_name=doc_target,
            max_chunks=int(args.get("max_chunks", 10) or 10),
        )
        for ex in result.get("sampled_excerpts", [])[:4]:
            collector.citations.append(
                {
                    "source_type": "uploaded_document",
                    "document_id": result.get("document_id"),
                    "document_name": ex["document_name"],
                    "page_number": ex["page_number"],
                    "section_title": ex["section_title"],
                    "score": 1.0,
                    "excerpt": ex["content"][:280],
                }
            )
    elif name == "web_search":
        result = web_search(
            query=str(args.get("query", "")),
            max_results=int(args.get("max_results", 4) or 4),
        )
        for item in result.get("results", []):
            collector.citations.append(
                {
                    "source_type": "external_web",
                    "title": item["title"],
                    "url": item["url"],
                    "source_name": item["source_name"],
                    "excerpt": item["snippet"][:220],
                }
            )
    elif name == "calculate_math":
        result = calculate_math(
            expression=str(args.get("expression", "")),
            operation=str(args.get("operation", "evaluate")),
            variable=str(args.get("variable", "x")),
        )
    elif name == "run_python_code":
        result = run_python_code(code=str(args.get("code", "")))
    elif name == "extract_image_ocr":
        result = rerun_ocr_on_document(str(args.get("document_id_or_name", "")))
    elif name == "create_study_diagram":
        result = create_study_diagram(
            title=str(args.get("title", "Diagram")),
            diagram_type=str(args.get("diagram_type", "flowchart")),
            mermaid_code=str(args.get("mermaid_code", "")),
            caption=str(args.get("caption", "")),
        )
        if result.get("ok"):
            collector.diagrams.append(
                {
                    "title": result["title"],
                    "diagram_type": result["diagram_type"],
                    "mermaid_code": result["mermaid_code"],
                    "caption": result["caption"],
                }
            )
    elif name == "propose_memory_save":
        result = propose_memory_save(
            category=str(args.get("category", "studied_topic")),
            key=str(args.get("key", "")),
            value=str(args.get("value", "")),
            subject=str(args.get("subject", "")),
            reason=str(args.get("reason", "")),
        )
        if result.get("ok"):
            collector.memory_proposals.append(result["proposal"])
    else:
        result = {"ok": False, "error": f"Unknown tool '{name}'."}

    duration_ms = round((time.perf_counter() - start) * 1000, 1)
    collector.tool_traces.append(
        {
            "tool": name,
            "args": args,
            "ok": bool(result.get("ok", True)),
            "duration_ms": duration_ms,
        }
    )
    return result
