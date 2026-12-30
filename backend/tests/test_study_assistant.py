"""Automated tests for RAG, tools, memory permissions, and FastAPI endpoints."""

import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pymupdf
import pytest
from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from pptx import Presentation

from app.config import get_settings
from app.llm_client import generate_content_resilient
from app.main import app
from app.rag import get_document_overview
from app.tools import calculate_math, create_study_diagram, run_python_code


@pytest.fixture()
def test_client(tmp_path, monkeypatch):
    """Provide an isolated FastAPI TestClient backed by a temporary data directory."""
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    with TestClient(app) as client:
        yield client
    get_settings.cache_clear()


def test_health_endpoint(test_client):
    resp = test_client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["gemini_configured"] is False
    assert body["document_count"] == 0


def test_upload_and_rag_search_txt_pdf_docx(test_client, tmp_path):
    # 1. Upload TXT notes
    txt_bytes = b"# Unit 1: Binary Search Trees\nA Binary Search Tree (BST) stores keys so left < root < right.\nTime complexity of balanced search is O(log n)."
    r1 = test_client.post(
        "/api/documents/upload",
        files={"file": ("dsa_notes.txt", txt_bytes, "text/plain")},
        data={"subject": "Data Structures"},
    )
    assert r1.status_code == 200, r1.text
    doc1 = r1.json()["document"]
    assert doc1["filename"] == "dsa_notes.txt"
    assert doc1["chunk_count"] >= 1

    # 2. Create and upload a PDF
    pdf_path = tmp_path / "os_notes.pdf"
    pdf = pymupdf.open()
    page = pdf.new_page()
    page.insert_text((72, 72), "Chapter 3: Virtual Memory\nDemand paging loads pages into RAM only when needed.")
    pdf.save(pdf_path)
    pdf.close()

    r2 = test_client.post(
        "/api/documents/upload",
        files={"file": ("os_notes.pdf", pdf_path.read_bytes(), "application/pdf")},
        data={"subject": "Operating Systems"},
    )
    assert r2.status_code == 200, r2.text
    doc2 = r2.json()["document"]
    assert doc2["page_count"] == 1

    # 3. Create and upload a DOCX
    docx_path = tmp_path / "dbms_notes.docx"
    d = DocxDocument()
    d.add_heading("Normalization", level=1)
    d.add_paragraph("Third Normal Form (3NF) removes transitive functional dependencies.")
    d.save(docx_path)

    r3 = test_client.post(
        "/api/documents/upload",
        files={
            "file": (
                "dbms_notes.docx",
                docx_path.read_bytes(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
        data={"subject": "DBMS"},
    )
    assert r3.status_code == 200, r3.text

    # 4. Search across uploaded materials
    s1 = test_client.post(
        "/api/documents/search",
        json={"query": "Binary Search Tree complexity", "subject": "Data Structures", "top_k": 3},
    )
    assert s1.status_code == 200
    matches = s1.json()["matches"]
    assert len(matches) >= 1
    assert matches[0]["document_name"] == "dsa_notes.txt"
    assert matches[0]["page_number"] == 1

    s2 = test_client.post(
        "/api/documents/search",
        json={"query": "transitive dependencies 3NF", "top_k": 3},
    )
    assert s2.status_code == 200
    assert s2.json()["matches"][0]["document_name"] == "dbms_notes.docx"
    assert s2.json()["matches"][0]["section_title"] == "Normalization"

    overview = get_document_overview("dbms_notes.docx")
    assert overview["ok"] is True
    assert overview["document_name"] == "dbms_notes.docx"
    assert len(overview["sampled_excerpts"]) >= 1

    # 5. Delete one document
    del_resp = test_client.delete(f"/api/documents/{doc2['id']}")
    assert del_resp.status_code == 200
    assert len(test_client.get("/api/documents").json()["documents"]) == 2


def test_calculator_and_python_tools(test_client):
    res_eval = calculate_math("2^5 + sqrt(144)", operation="evaluate")
    assert res_eval["ok"] is True
    assert res_eval["exact_result"] == "44"

    res_solve = calculate_math("x^2 - 5*x + 6 = 0", operation="solve", variable="x")
    assert res_solve["ok"] is True
    assert "2" in res_solve["result"] and "3" in res_solve["result"]

    res_diff = calculate_math("x^3 + 2*x", operation="diff", variable="x")
    assert res_diff["ok"] is True
    assert "3*x**2 + 2" in res_diff["result"]

    py_res = run_python_code("nums = [1, 2, 3, 4]\nprint(sum(nums))")
    assert py_res["ok"] is True
    assert py_res["stdout"].strip() == "10"

    diag = create_study_diagram("TCP Handshake", "sequenceDiagram", "```mermaid\nsequenceDiagram\nA->>B: SYN\n```")
    assert diag["ok"] is True
    assert not diag["mermaid_code"].startswith("```")

    # Test API endpoints for tools
    api_calc = test_client.post("/api/tools/calculate", json={"expression": "3*x^2", "operation": "integrate"})
    assert api_calc.status_code == 200
    assert api_calc.json()["result"] == "x**3"

    api_py = test_client.post("/api/tools/python", json={"code": "print(6 * 7)"})
    assert api_py.status_code == 200
    assert api_py.json()["stdout"].strip() == "42"


def test_memory_permission_and_crud(test_client):
    # Permission denied when permission_granted=False
    denied = test_client.post(
        "/api/memory",
        json={
            "category": "preference",
            "key": "style",
            "value": "Analogies first",
            "permission_granted": False,
        },
    )
    assert denied.status_code == 403

    # Allowed when permission_granted=True
    created = test_client.post(
        "/api/memory",
        json={
            "category": "preference",
            "key": "explanation_style",
            "value": "Step-by-step with real-world analogies",
            "subject": "General",
            "permission_granted": True,
        },
    )
    assert created.status_code == 200
    mem_id = created.json()["memory"]["id"]

    # Update
    patched = test_client.patch(f"/api/memory/{mem_id}", json={"value": "Concise bullet points"})
    assert patched.status_code == 200
    assert patched.json()["memory"]["value"] == "Concise bullet points"

    # List & Delete
    assert len(test_client.get("/api/memory").json()["memories"]) == 1
    assert test_client.delete(f"/api/memory/{mem_id}").status_code == 200
    assert len(test_client.get("/api/memory").json()["memories"]) == 0


def test_chat_offline_rag_and_mocked_gemini_tool_loop(test_client, monkeypatch):
    # Upload note first
    test_client.post(
        "/api/documents/upload",
        files={"file": ("physics.txt", b"Newton Second Law: F = m * a.", "text/plain")},
        data={"subject": "Physics"},
    )

    # 1. Without Gemini key, /api/chat returns truthful RAG excerpts and setup notice
    up = test_client.post(
        "/api/documents/upload",
        files={"file": ("biology.txt", b"Mitochondria is the powerhouse of the cell.", "text/plain")},
        data={"subject": "Biology"},
    )
    bio_id = up.json()["document"]["id"]
    r_offline = test_client.post(
        "/api/chat",
        json={"message": "What is Newton Second Law?", "subject": "Physics"},
    )
    assert r_offline.status_code == 200
    data_off = r_offline.json()
    assert "Newton Second Law" in data_off["message"]["content"]
    assert data_off["message"]["tool_traces"][0]["tool"] == "search_study_materials"
    assert len(data_off["message"]["citations"]) >= 1

    # Scoped document_id only returns citations from that selected document
    r_scoped = test_client.post(
        "/api/chat",
        json={"message": "powerhouse of the cell", "subject": "General", "document_id": bio_id},
    )
    assert r_scoped.status_code == 200
    assert r_scoped.json()["message"]["citations"][0]["document_name"] == "biology.txt"

    # 2. With mocked Gemini key and mocked tool-calling loop
    monkeypatch.setenv("GEMINI_API_KEY", "fake-test-key")
    get_settings.cache_clear()

    first_resp = SimpleNamespace(
        function_calls=[SimpleNamespace(name="calculate_math", args={"expression": "10*9.8", "operation": "evaluate"})],
        candidates=[SimpleNamespace(content=SimpleNamespace(role="model", parts=[]))],
        text="",
    )
    second_resp = SimpleNamespace(
        function_calls=[],
        candidates=[],
        text="Using F = m * a with m = 10 kg and a = 9.8 m/s^2, the force is **98 N**.",
    )

    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = [first_resp, second_resp]

    with patch("app.agent.genai.Client", return_value=mock_client):
        r_online = test_client.post(
            "/api/chat",
            json={
                "message": "Calculate force for 10 kg at 9.8 m/s^2",
                "conversation_id": data_off["conversation_id"],
                "subject": "Physics",
            },
        )
    assert r_online.status_code == 200
    msg = r_online.json()["message"]
    assert "98 N" in msg["content"]
    assert any(t["tool"] == "calculate_math" for t in msg["tool_traces"])

    # Verify short-term conversation persistence
    hist = test_client.get(f"/api/conversations/{data_off['conversation_id']}").json()["messages"]
    assert len(hist) == 4


def test_resilient_fallback_on_503(monkeypatch):
    monkeypatch.setattr("app.llm_client.time.sleep", lambda *_: None)
    calls = []

    def fake_generate(model, contents, config=None):
        calls.append(model)
        if model == "gemini-3.5-flash":
            raise RuntimeError("503 UNAVAILABLE. This model is currently experiencing high demand.")
        if model == "gemini-3.6-flash":
            raise RuntimeError("504 DEADLINE_EXCEEDED. Deadline expired before operation could complete.")
        return SimpleNamespace(text="Fallback worked")

    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = fake_generate
    res = generate_content_resilient(mock_client, "gemini-3.5-flash", "hello")
    assert res.text == "Fallback worked"
    assert calls == ["gemini-3.5-flash", "gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"]


def test_pptx_preview_rename_stream_saved_and_dashboard(test_client, tmp_path):
    # 1. Create and upload PPTX
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "Backpropagation Basics"
    slide.placeholders[1].text = "Chain rule computes gradients layer by layer."
    pptx_path = tmp_path / "dl_slides.pptx"
    prs.save(pptx_path)

    up = test_client.post(
        "/api/documents/upload",
        files={
            "file": (
                "dl_slides.pptx",
                pptx_path.read_bytes(),
                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            )
        },
        data={"subject": "Deep Learning"},
    )
    assert up.status_code == 200, up.text
    doc = up.json()["document"]
    assert doc["file_type"] == "pptx"
    assert doc["file_size_bytes"] > 0

    # 2. Rename & Preview
    ren = test_client.patch(f"/api/documents/{doc['id']}", json={"filename": "DL_Lecture_1.pptx"})
    assert ren.status_code == 200
    assert ren.json()["document"]["filename"] == "DL_Lecture_1.pptx"

    prev = test_client.get(f"/api/documents/{doc['id']}/preview?page=1")
    assert prev.status_code == 200
    assert "Chain rule" in prev.json()["chunks"][0]["content"]

    # 3. Streaming SSE chat
    with test_client.stream(
        "POST",
        "/api/chat/stream",
        json={"message": "Explain Backpropagation", "subject": "Deep Learning", "document_ids": [doc["id"]]},
    ) as stream_resp:
        assert stream_resp.status_code == 200
        events = [
            json.loads(line[6:])
            for line in stream_resp.iter_lines()
            if line and line.startswith("data: ")
        ]
    assert any(e["type"] == "status" for e in events)
    done_ev = next(e for e in events if e["type"] == "done")
    assert "Backpropagation" in done_ev["message"]["content"]

    # 4. Saved Answers, Quiz Attempt, Settings & Dashboard
    sa = test_client.post(
        "/api/saved-answers",
        json={"title": "Backprop Note", "content": "Uses chain rule.", "subject": "Deep Learning"},
    )
    assert sa.status_code == 200
    assert len(test_client.get("/api/saved-answers").json()["saved_answers"]) == 1

    qa = test_client.post(
        "/api/exam/quiz-attempt",
        json={"topic": "Backpropagation", "subject": "Deep Learning", "score": 4, "total": 5},
    )
    assert qa.status_code == 200

    st = test_client.patch("/api/settings", json={"theme": "dark", "memory_enabled": False})
    assert st.status_code == 200
    assert st.json()["settings"]["theme"] == "dark"
    assert st.json()["settings"]["memory_enabled"] is False

    dash = test_client.get("/api/dashboard").json()
    assert dash["total_documents"] == 1
    assert dash["completed_quizzes"] == 1
    assert dash["average_quiz_score"] == 80.0
    assert dash["saved_answers_count"] == 1
