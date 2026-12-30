"""Document ingestion, OCR, chunking, embeddings, and FAISS hybrid retrieval."""

import hashlib
import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import os
import numpy as np
import pymupdf

faiss = None
if os.environ.get("USE_FAISS", "").lower() in {"1", "true", "yes"}:
    try:
        import faiss  # type: ignore
    except Exception:
        faiss = None
from docx import Document as DocxDocument
from google import genai
from google.genai import types
from pptx import Presentation

from .config import get_settings
from .database import get_db

SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".pptx", ".txt", ".md", ".png", ".jpg", ".jpeg", ".webp"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
LOCAL_EMBED_DIM = 768


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _get_genai_client() -> Optional[genai.Client]:
    settings = get_settings()
    if not settings.has_gemini_key:
        return None
    return genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=45000),
    )


def _local_hash_embedding(text: str, dim: int = LOCAL_EMBED_DIM) -> List[float]:
    """Deterministic L2-normalized hashed n-gram embedding for offline/keyless mode."""
    vec = np.zeros(dim, dtype=np.float32)
    cleaned = re.sub(r"\s+", " ", text.lower()).strip()
    if not cleaned:
        return vec.tolist()

    tokens = re.findall(r"[a-z0-9_+\-*/=]+", cleaned)
    for tok in tokens:
        digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign * 1.5

    # Character trigrams capture partial/morphological matches
    padded = f" {cleaned} "
    for i in range(max(0, len(padded) - 2)):
        tri = padded[i : i + 3]
        digest = hashlib.blake2b(tri.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign * 0.4

    norm = float(np.linalg.norm(vec))
    if norm > 0:
        vec /= norm
    return vec.tolist()


def embed_texts(texts: List[str]) -> Tuple[List[List[float]], str]:
    """Embed texts using Gemini Embeddings if configured, otherwise deterministic local vectors."""
    if not texts:
        return [], "local"

    settings = get_settings()
    client = _get_genai_client()
    if client is not None:
        try:
            vectors: List[List[float]] = []
            # Batch in groups of 32 to respect API payload limits
            for start in range(0, len(texts), 32):
                batch = texts[start : start + 32]
                resp = client.models.embed_content(
                    model=settings.gemini_embedding_model,
                    contents=batch,
                )
                for emb in resp.embeddings or []:
                    arr = np.array(emb.values, dtype=np.float32)
                    norm = float(np.linalg.norm(arr))
                    if norm > 0:
                        arr /= norm
                    vectors.append(arr.tolist())
            if len(vectors) == len(texts):
                return vectors, "gemini"
        except Exception:
            # Fall back to local deterministic embeddings if API call fails
            pass

    return [_local_hash_embedding(t) for t in texts], "local"


def _mime_for_suffix(suffix: str) -> str:
    return {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
    }.get(suffix.lower(), "image/png")


def ocr_image_bytes(image_bytes: bytes, mime_type: str, context_hint: str = "") -> Tuple[str, bool]:
    """Extract text, formulas, and diagram descriptions from an image using Gemini Vision."""
    client = _get_genai_client()
    if client is None:
        return (
            "[OCR unavailable: GEMINI_API_KEY is not configured. Add your Gemini API key in backend/.env to extract text from scanned notes and images.]",
            False,
        )

    settings = get_settings()
    prompt = (
        "Transcribe all legible text, headings, mathematical equations (using LaTeX), tables, "
        "and briefly describe any diagrams or charts in this student study note image. "
        "Do not invent content that is not visible."
    )
    if context_hint:
        prompt += f" Context: {context_hint}"

    try:
        resp = client.models.generate_content(
            model=settings.gemini_model,
            contents=[
                prompt,
                types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            ],
        )
        extracted = (resp.text or "").strip()
        return (extracted or "[No legible text detected in image.]", True)
    except Exception as exc:
        return (f"[OCR failed: {exc}]", False)


def _guess_section_heading(text: str, current_section: str) -> str:
    """Detect likely heading lines inside a page/block for cleaner citations."""
    for raw_line in text.splitlines()[:10]:
        line = raw_line.strip()
        if not line or len(line) > 90:
            continue
        if re.match(r"^(#{1,4}\s+|Unit\s+\d+|Module\s+\d+|Chapter\s+\d+|\d+(\.\d+)*\s+[A-Z])", line, re.I):
            return re.sub(r"^#{1,4}\s+", "", line)
        if line.isupper() and 3 <= len(line.split()) <= 10:
            return line.title()
    return current_section


def _chunk_units(units: List[Dict[str, Any]], max_chars: int, overlap: int) -> List[Dict[str, Any]]:
    """Split page/section units into overlapping chunks while preserving citation metadata."""
    chunks: List[Dict[str, Any]] = []
    chunk_index = 0

    for unit in units:
        text = re.sub(r"\n{3,}", "\n\n", unit["text"]).strip()
        if not text:
            continue
        page_num = unit.get("page_number", 1)
        section_title = unit.get("section_title", "")

        if len(text) <= max_chars:
            chunks.append(
                {
                    "chunk_index": chunk_index,
                    "page_number": page_num,
                    "section_title": section_title,
                    "content": text,
                }
            )
            chunk_index += 1
            continue

        start = 0
        while start < len(text):
            end = min(len(text), start + max_chars)
            if end < len(text):
                # Prefer breaking on paragraph or sentence boundary
                para_break = text.rfind("\n\n", start + max_chars // 2, end)
                sent_break = text.rfind(". ", start + max_chars // 2, end)
                best_break = max(para_break, sent_break)
                if best_break > start:
                    end = best_break + (2 if best_break == para_break else 1)

            piece = text[start:end].strip()
            if piece:
                chunks.append(
                    {
                        "chunk_index": chunk_index,
                        "page_number": page_num,
                        "section_title": section_title,
                        "content": piece,
                    }
                )
                chunk_index += 1

            if end >= len(text):
                break
            start = max(end - overlap, start + 1)

    return chunks


def _extract_pdf_units(file_path: Path) -> Tuple[List[Dict[str, Any]], int, bool]:
    """Extract text per page from PDF, using Vision OCR on scanned pages."""
    units: List[Dict[str, Any]] = []
    ocr_used = False
    current_section = "Introduction"

    with pymupdf.open(file_path) as pdf:
        page_count = len(pdf)
        for idx, page in enumerate(pdf):
            page_num = idx + 1
            text = (page.get_text("text") or "").strip()
            if len(text) < 40:
                # Likely scanned page or diagram-heavy slide -> render and OCR
                pix = page.get_pixmap(dpi=150)
                ocr_text, ok = ocr_image_bytes(
                    pix.tobytes("png"),
                    "image/png",
                    context_hint=f"PDF '{file_path.name}', page {page_num}",
                )
                if ok:
                    ocr_used = True
                    text = ocr_text
                elif not text:
                    text = ocr_text

            current_section = _guess_section_heading(text, current_section)
            if text:
                units.append(
                    {
                        "page_number": page_num,
                        "section_title": current_section,
                        "text": text,
                    }
                )
    return units, max(page_count, 1), ocr_used


def _extract_docx_units(file_path: Path) -> Tuple[List[Dict[str, Any]], int, bool]:
    """Extract paragraphs and tables from DOCX grouped by headings."""
    doc = DocxDocument(str(file_path))
    units: List[Dict[str, Any]] = []
    current_section = "Document Overview"
    buffer: List[str] = []
    logical_page = 1

    def flush_buffer() -> None:
        nonlocal logical_page
        joined = "\n".join(buffer).strip()
        if joined:
            units.append(
                {
                    "page_number": logical_page,
                    "section_title": current_section,
                    "text": joined,
                }
            )
            logical_page += 1
        buffer.clear()

    for para in doc.paragraphs:
        txt = para.text.strip()
        if not txt:
            continue
        style_name = (para.style.name or "").lower() if para.style else ""
        if "heading" in style_name or "title" in style_name:
            flush_buffer()
            current_section = txt[:100]
            buffer.append(txt)
        else:
            buffer.append(txt)
            if sum(len(x) for x in buffer) > 1800:
                flush_buffer()

    for table in doc.tables:
        rows_text = []
        for row in table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            if any(cells):
                rows_text.append(" | ".join(cells))
        if rows_text:
            buffer.append("\n".join(rows_text))

    flush_buffer()
    return units, max(len(units), 1), False


def _extract_pptx_units(file_path: Path) -> Tuple[List[Dict[str, Any]], int, bool]:
    """Extract slide titles, bullet text, tables, and speaker notes from PPTX files."""
    prs = Presentation(str(file_path))
    units: List[Dict[str, Any]] = []
    slide_count = len(prs.slides)

    for idx, slide in enumerate(prs.slides, 1):
        title_text = ""
        if slide.shapes.title and slide.shapes.title.has_text_frame:
            title_text = slide.shapes.title.text_frame.text.strip()

        parts: List[str] = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                txt = "\n".join(p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip())
                if txt and txt != title_text:
                    parts.append(txt)
            elif shape.has_table:
                for row in shape.table.rows:
                    cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                    if any(cells):
                        parts.append(" | ".join(cells))

        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                parts.append(f"Speaker Notes: {notes}")

        body = "\n".join(parts).strip()
        full_slide = f"{title_text}\n{body}".strip() if title_text else body
        if full_slide:
            units.append(
                {
                    "page_number": idx,
                    "section_title": (title_text or f"Slide {idx}")[:100],
                    "text": full_slide,
                }
            )

    return units, max(slide_count, 1), False


def _extract_txt_units(file_path: Path) -> Tuple[List[Dict[str, Any]], int, bool]:
    """Extract sections from plain text or markdown study notes."""
    raw = file_path.read_text(encoding="utf-8", errors="replace")
    lines = raw.splitlines()
    units: List[Dict[str, Any]] = []
    current_section = "Notes"
    buffer: List[str] = []
    logical_page = 1

    for line in lines:
        stripped = line.strip()
        if re.match(r"^#{1,4}\s+.+", stripped):
            if buffer:
                units.append(
                    {
                        "page_number": logical_page,
                        "section_title": current_section,
                        "text": "\n".join(buffer).strip(),
                    }
                )
                logical_page += 1
                buffer.clear()
            current_section = re.sub(r"^#{1,4}\s+", "", stripped)[:100]
        buffer.append(line)
        if sum(len(x) for x in buffer) > 1800:
            units.append(
                {
                    "page_number": logical_page,
                    "section_title": current_section,
                    "text": "\n".join(buffer).strip(),
                }
            )
            logical_page += 1
            buffer.clear()

    if buffer:
        units.append(
            {
                "page_number": logical_page,
                "section_title": current_section,
                "text": "\n".join(buffer).strip(),
            }
        )

    return units, max(len(units), 1), False


def _extract_image_units(file_path: Path) -> Tuple[List[Dict[str, Any]], int, bool]:
    """Extract content from a study note image via OCR."""
    data = file_path.read_bytes()
    text, ocr_used = ocr_image_bytes(
        data,
        _mime_for_suffix(file_path.suffix),
        context_hint=f"Uploaded image '{file_path.name}'",
    )
    return [{"page_number": 1, "section_title": "Image Note", "text": text}], 1, ocr_used


def ingest_document(file_path: Path, original_filename: str, subject: str = "General") -> Dict[str, Any]:
    """Parse, chunk, embed, and store a study document in SQLite and FAISS."""
    settings = get_settings()
    suffix = file_path.suffix.lower()
    if suffix not in SUPPORTED_EXTENSIONS:
        raise ValueError(f"Unsupported file format '{suffix}'. Supported: {', '.join(sorted(SUPPORTED_EXTENSIONS))}")

    if suffix == ".pdf":
        units, page_count, ocr_used = _extract_pdf_units(file_path)
    elif suffix == ".docx":
        units, page_count, ocr_used = _extract_docx_units(file_path)
    elif suffix == ".pptx":
        units, page_count, ocr_used = _extract_pptx_units(file_path)
    elif suffix in {".txt", ".md"}:
        units, page_count, ocr_used = _extract_txt_units(file_path)
    else:
        units, page_count, ocr_used = _extract_image_units(file_path)

    chunks = _chunk_units(units, settings.chunk_size_chars, settings.chunk_overlap_chars)
    texts = [c["content"] for c in chunks]
    embeddings, embed_mode = embed_texts(texts)

    doc_id = str(uuid.uuid4())
    now = _now_iso()
    clean_subject = (subject or "General").strip() or "General"
    file_size_bytes = file_path.stat().st_size if file_path.exists() else 0

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO documents (
                id, filename, file_type, subject, page_count, chunk_count,
                file_size_bytes, file_path, ocr_applied, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                doc_id,
                original_filename,
                suffix.lstrip("."),
                clean_subject,
                page_count,
                len(chunks),
                file_size_bytes,
                str(file_path),
                1 if ocr_used else 0,
                now,
            ),
        )
        for chunk, emb in zip(chunks, embeddings):
            conn.execute(
                """
                INSERT INTO chunks (document_id, chunk_index, page_number, section_title, content, embedding_json, embedding_mode)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    doc_id,
                    chunk["chunk_index"],
                    chunk["page_number"],
                    chunk["section_title"],
                    chunk["content"],
                    json.dumps(emb),
                    embed_mode,
                ),
            )

    return {
        "id": doc_id,
        "filename": original_filename,
        "file_type": suffix.lstrip("."),
        "subject": clean_subject,
        "page_count": page_count,
        "chunk_count": len(chunks),
        "file_size_bytes": file_size_bytes,
        "ocr_applied": ocr_used,
        "embedding_mode": embed_mode,
        "created_at": now,
    }


def list_documents() -> List[Dict[str, Any]]:
    """Return all uploaded study documents."""
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT id, filename, file_type, subject, page_count, chunk_count,
                   file_size_bytes, ocr_applied, created_at
            FROM documents
            ORDER BY created_at DESC
            """
        ).fetchall()
    result = []
    for row in rows:
        item = dict(row)
        item["ocr_applied"] = bool(item["ocr_applied"])
        result.append(item)
    return result


def rename_document(document_id: str, filename: Optional[str] = None, subject: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Rename an uploaded study document or move it to another subject folder."""
    with get_db() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
        if not row:
            return None
        new_name = filename.strip()[:160] if filename and filename.strip() else row["filename"]
        new_subject = subject.strip()[:80] if subject and subject.strip() else row["subject"]
        conn.execute(
            "UPDATE documents SET filename = ?, subject = ? WHERE id = ?",
            (new_name, new_subject, document_id),
        )
        updated = conn.execute(
            """
            SELECT id, filename, file_type, subject, page_count, chunk_count,
                   file_size_bytes, ocr_applied, created_at
            FROM documents WHERE id = ?
            """,
            (document_id,),
        ).fetchone()
    item = dict(updated)
    item["ocr_applied"] = bool(item["ocr_applied"])
    return item


def get_document_preview(document_id: str, page_number: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """Return structured page/section contents for document preview and citation inspection."""
    with get_db() as conn:
        doc = conn.execute(
            """
            SELECT id, filename, file_type, subject, page_count, chunk_count,
                   file_size_bytes, ocr_applied, created_at
            FROM documents WHERE id = ?
            """,
            (document_id,),
        ).fetchone()
        if not doc:
            return None
        if page_number is not None:
            rows = conn.execute(
                """
                SELECT chunk_index, page_number, section_title, content
                FROM chunks WHERE document_id = ? AND page_number = ?
                ORDER BY chunk_index ASC
                """,
                (document_id, page_number),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT chunk_index, page_number, section_title, content
                FROM chunks WHERE document_id = ?
                ORDER BY chunk_index ASC LIMIT 40
                """,
                (document_id,),
            ).fetchall()

    doc_dict = dict(doc)
    doc_dict["ocr_applied"] = bool(doc_dict["ocr_applied"])
    return {
        "document": doc_dict,
        "chunks": [dict(r) for r in rows],
    }


def delete_document(document_id: str) -> bool:
    """Delete a document, its chunks, and its stored upload file."""
    with get_db() as conn:
        row = conn.execute("SELECT file_path FROM documents WHERE id = ?", (document_id,)).fetchone()
        if not row:
            return False
        file_path = Path(row["file_path"])
        conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
    if file_path.exists():
        try:
            file_path.unlink()
        except OSError:
            pass
    return True


def _lexical_overlap_score(query: str, content: str) -> float:
    """Compute normalized token overlap to boost exact academic keyword/formula matches."""
    q_tokens = set(re.findall(r"[a-z0-9_+\-*/=]{2,}", query.lower()))
    if not q_tokens:
        return 0.0
    c_tokens = set(re.findall(r"[a-z0-9_+\-*/=]{2,}", content.lower()))
    if not c_tokens:
        return 0.0
    return len(q_tokens & c_tokens) / len(q_tokens)


def search_documents(
    query: str,
    top_k: int = 5,
    subject: Optional[str] = None,
    document_id: Optional[str] = None,
    document_ids: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    """Hybrid FAISS semantic + lexical retrieval over uploaded study materials."""
    if not query.strip():
        return []

    sql = """
        SELECT c.id, c.document_id, c.chunk_index, c.page_number, c.section_title,
               c.content, c.embedding_json, c.embedding_mode,
               d.filename, d.file_type, d.subject
        FROM chunks c
        JOIN documents d ON d.id = c.document_id
        WHERE 1=1
    """
    params: List[Any] = []
    if subject and subject.strip().lower() not in {"all", "general", ""}:
        sql += " AND LOWER(d.subject) = LOWER(?)"
        params.append(subject.strip())
    effective_ids = [did for did in (document_ids or []) if did]
    if document_id and document_id not in effective_ids:
        effective_ids.append(document_id)
    if effective_ids:
        placeholders = ",".join("?" for _ in effective_ids)
        sql += f" AND d.id IN ({placeholders})"
        params.extend(effective_ids)

    with get_db() as conn:
        rows = conn.execute(sql, params).fetchall()

    if not rows:
        return []

    # Group chunks by embedding_mode so FAISS inner-product dimensions always match
    query_vecs_cache: Dict[str, np.ndarray] = {}
    scored_results: List[Dict[str, Any]] = []

    by_mode: Dict[str, List[Any]] = {}
    for r in rows:
        by_mode.setdefault(r["embedding_mode"], []).append(r)

    for mode, mode_rows in by_mode.items():
        if mode == "gemini" and _get_genai_client() is not None:
            q_vecs, actual_mode = embed_texts([query])
            if actual_mode == "gemini" and q_vecs:
                q_vec = np.array(q_vecs[0], dtype=np.float32)
            else:
                q_vec = None
        else:
            q_vec = np.array(_local_hash_embedding(query), dtype=np.float32)

        matrix = np.array([json.loads(r["embedding_json"]) for r in mode_rows], dtype=np.float32)
        if matrix.ndim != 2 or matrix.shape[0] == 0:
            continue

        dim = matrix.shape[1]
        if q_vec is not None and q_vec.shape[0] == dim:
            k = min(len(mode_rows), max(top_k * 3, 12))
            if faiss is not None:
                index = faiss.IndexFlatIP(dim)
                index.add(matrix)
                scores, indices = index.search(q_vec.reshape(1, -1), k)
                pairs = list(zip(scores[0], indices[0]))
            else:
                sims = matrix @ q_vec
                top_idx = np.argsort(sims)[::-1][:k]
                pairs = [(float(sims[i]), int(i)) for i in top_idx]

            for sim_score, idx_pos in pairs:
                if idx_pos < 0:
                    continue
                row = mode_rows[int(idx_pos)]
                lex = _lexical_overlap_score(query, row["content"])
                combined = float(sim_score) * 0.65 + lex * 0.35
                scored_results.append(
                    {
                        "chunk_id": row["id"],
                        "document_id": row["document_id"],
                        "document_name": row["filename"],
                        "file_type": row["file_type"],
                        "subject": row["subject"],
                        "page_number": row["page_number"],
                        "section_title": row["section_title"],
                        "content": row["content"],
                        "score": round(combined, 4),
                        "semantic_score": round(float(sim_score), 4),
                        "lexical_score": round(lex, 4),
                        "source_type": "uploaded_document",
                    }
                )
        else:
            # Dimension mismatch fallback (e.g. Gemini chunks queried while offline): pure lexical scoring
            for row in mode_rows:
                lex = _lexical_overlap_score(query, row["content"])
                if lex > 0:
                    scored_results.append(
                        {
                            "chunk_id": row["id"],
                            "document_id": row["document_id"],
                            "document_name": row["filename"],
                            "file_type": row["file_type"],
                            "subject": row["subject"],
                            "page_number": row["page_number"],
                            "section_title": row["section_title"],
                            "content": row["content"],
                            "score": round(lex, 4),
                            "semantic_score": 0.0,
                            "lexical_score": round(lex, 4),
                            "source_type": "uploaded_document",
                        }
                    )

    scored_results.sort(key=lambda x: x["score"], reverse=True)
    return scored_results[:top_k]


def get_document_overview(
    document_id_or_name: Optional[str] = None,
    max_chunks: int = 12,
) -> Dict[str, Any]:
    """Return opening pages, section outline, and evenly sampled chunks for summarizing an uploaded document."""
    with get_db() as conn:
        if document_id_or_name:
            doc = conn.execute(
                "SELECT * FROM documents WHERE id = ? OR LOWER(filename) = LOWER(?)",
                (document_id_or_name, document_id_or_name),
            ).fetchone()
        else:
            doc = conn.execute("SELECT * FROM documents ORDER BY created_at DESC LIMIT 1").fetchone()

        if not doc:
            return {"ok": False, "error": "No matching uploaded document found."}

        rows = conn.execute(
            "SELECT chunk_index, page_number, section_title, content FROM chunks WHERE document_id = ? ORDER BY chunk_index ASC",
            (doc["id"],),
        ).fetchall()

    if not rows:
        return {"ok": False, "document_name": doc["filename"], "error": "Document has no extracted text chunks."}

    sections: List[str] = []
    seen_sec = set()
    for r in rows:
        sec = (r["section_title"] or "").strip()
        if sec and sec not in seen_sec:
            seen_sec.add(sec)
            sections.append(f"p.{r['page_number']}: {sec}")

    # Pick first 4 chunks + evenly spaced chunks across the rest of the document
    limit = max(4, min(max_chunks, 20))
    if len(rows) <= limit:
        chosen = list(rows)
    else:
        chosen_indices = [0, 1, 2, 3]
        remaining_slots = limit - 4
        step = max(1, (len(rows) - 4) // remaining_slots)
        for idx in range(4, len(rows), step):
            if len(chosen_indices) >= limit:
                break
            chosen_indices.append(idx)
        chosen = [rows[i] for i in chosen_indices]

    return {
        "ok": True,
        "document_id": doc["id"],
        "document_name": doc["filename"],
        "subject": doc["subject"],
        "page_count": doc["page_count"],
        "total_chunks": len(rows),
        "sections_outline": sections[:40],
        "sampled_excerpts": [
            {
                "document_name": doc["filename"],
                "page_number": r["page_number"],
                "section_title": r["section_title"],
                "content": r["content"][:900],
            }
            for r in chosen
        ],
    }


def rerun_ocr_on_document(document_id_or_name: str) -> Dict[str, Any]:
    """Re-run OCR on an uploaded image or scanned PDF and return extracted text."""
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM documents WHERE id = ? OR LOWER(filename) = LOWER(?)",
            (document_id_or_name, document_id_or_name),
        ).fetchone()
    if not row:
        return {"ok": False, "error": f"Document '{document_id_or_name}' not found."}

    file_path = Path(row["file_path"])
    if not file_path.exists():
        return {"ok": False, "error": f"File missing on disk for '{row['filename']}'."}

    suffix = file_path.suffix.lower()
    if suffix in IMAGE_EXTENSIONS:
        text, ok = ocr_image_bytes(
            file_path.read_bytes(),
            _mime_for_suffix(suffix),
            context_hint=f"OCR tool request on {row['filename']}",
        )
        return {"ok": ok, "document_name": row["filename"], "page_number": 1, "extracted_text": text}
    if suffix == ".pdf":
        pages_out = []
        any_ok = False
        with pymupdf.open(file_path) as pdf:
            for idx, page in enumerate(pdf[:5]):
                pix = page.get_pixmap(dpi=150)
                text, ok = ocr_image_bytes(
                    pix.tobytes("png"),
                    "image/png",
                    context_hint=f"PDF '{row['filename']}', page {idx + 1}",
                )
                any_ok = any_ok or ok
                pages_out.append({"page_number": idx + 1, "text": text})
        return {"ok": any_ok, "document_name": row["filename"], "pages": pages_out}

    return {"ok": False, "error": f"OCR is only applicable to images and PDFs, not '{suffix}'."}
