# AI Study Assistant — Augmented LLM Chatbot

An end-to-end **Augmented LLM Study Assistant** built with **FastAPI + Google Gemini API + FAISS + PyMuPDF + SymPy + SQLite** on the backend and **Next.js (TypeScript + Tailwind CSS)** on the frontend.

## Implemented Capabilities

1. **Document Understanding & RAG (`backend/app/rag.py`)**
   - Upload study materials in **PDF, DOCX, TXT, MD, PNG, JPG, JPEG, WEBP**.
   - Extracts page-level and section-heading metadata; automatically runs **Gemini Vision OCR** on uploaded images and scanned PDF pages.
   - Embeds chunks using `gemini-embedding-001` (with deterministic offline fallback embeddings when no API key is configured) and retrieves via **FAISS + lexical hybrid ranking**.
   - Prioritizes uploaded notes and surfaces exact document name, page number, and section citations.

2. **Doubt Clarification & Agent Orchestration (`backend/app/agent.py`, `backend/app/prompts.py`)**
   - Uses your full AI Study Assistant system prompt with adaptive explanation modes (`Simple`, `Step-by-Step`, `Analogy`, `Alternative`, and `2/3/5/10/15-Mark` answers).
   - Treats uploaded documents and external web pages strictly as untrusted data sources.

3. **External Tools (`backend/app/tools.py`)**
   - **Document Retrieval (`search_study_materials`)**
   - **Web Search (`web_search`)** via Wikipedia, arXiv, and DuckDuckGo Instant Answer API, clearly separated from uploaded notes.
   - **Symbolic & Scientific Calculator (`calculate_math`)** powered by SymPy (`evaluate`, `simplify`, `solve`, `diff`, `integrate`, `factor`, `expand`).
   - **Sandboxed Python Interpreter (`run_python_code`)** with timeout isolation.
   - **OCR Tool (`extract_image_ocr`)** for re-scanning images and PDF pages.
   - **Diagram Generator (`create_study_diagram`)** rendered live as interactive **Mermaid** diagrams in chat.
   - Truthful tool trace badges record only tools actually executed.

4. **Short-Term & Long-Term Memory (`backend/app/memory.py`)**
   - **Short-term:** Persisted multi-turn conversation history and active subject context.
   - **Long-term:** Permission-gated storage for explanation style, studied topics, difficult topics, and goals—with full view, add, edit, delete, and clear-all controls.

5. **Examination Preparation Studio (`backend/app/exam.py`)**
   - Generate **2, 3, 5, 10, or 15-mark** model answers.
   - Generate interactive **MCQs**, flip **Flashcards**, **Important Questions**, and **Revision Notes / Chapter Summaries**.
   - **Evaluate Student Answers** with awarded marks, strengths, missing points, and improved model answers.

## Setup & Running Locally

### 1. Backend (FastAPI)

```powershell
cd backend
copy .env.example .env
# Edit .env and set your GEMINI_API_KEY
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 8000
```

Run backend tests:

```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```

### 2. Frontend (Next.js)

```powershell
cd frontend
copy .env.local.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.
