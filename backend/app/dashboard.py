"""Dashboard analytics, saved answers, quiz attempts, and user settings persistence."""

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .database import get_db


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# User Settings & Profile
# ---------------------------------------------------------------------------

def get_user_settings() -> Dict[str, Any]:
    """Return persisted student profile and preferences."""
    with get_db() as conn:
        row = conn.execute("SELECT * FROM user_settings WHERE id = 'default'").fetchone()
    if not row:
        return {
            "id": "default",
            "memory_enabled": True,
            "web_search_default": True,
            "theme": "light",
            "preferred_style": "Adaptive Tutor",
            "student_name": "College Student",
            "student_course": "Undergraduate Studies",
            "updated_at": _now_iso(),
        }
    data = dict(row)
    data["memory_enabled"] = bool(data["memory_enabled"])
    data["web_search_default"] = bool(data["web_search_default"])
    return data


def update_user_settings(patch: Dict[str, Any]) -> Dict[str, Any]:
    """Update student profile and application preferences."""
    current = get_user_settings()
    memory_enabled = int(bool(patch.get("memory_enabled", current["memory_enabled"])))
    web_search_default = int(bool(patch.get("web_search_default", current["web_search_default"])))
    theme = str(patch.get("theme", current["theme"]))
    if theme not in {"light", "dark"}:
        theme = "light"
    preferred_style = str(patch.get("preferred_style", current["preferred_style"]))[:80]
    student_name = str(patch.get("student_name", current["student_name"]))[:80]
    student_course = str(patch.get("student_course", current["student_course"]))[:120]
    now = _now_iso()

    with get_db() as conn:
        conn.execute(
            """
            UPDATE user_settings
            SET memory_enabled = ?, web_search_default = ?, theme = ?,
                preferred_style = ?, student_name = ?, student_course = ?, updated_at = ?
            WHERE id = 'default'
            """,
            (memory_enabled, web_search_default, theme, preferred_style, student_name, student_course, now),
        )
    return get_user_settings()


# ---------------------------------------------------------------------------
# Saved Answers (Bookmarks)
# ---------------------------------------------------------------------------

def list_saved_answers() -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM saved_answers ORDER BY created_at DESC").fetchall()
    out = []
    for r in rows:
        item = dict(r)
        item["citations"] = json.loads(item.pop("citations_json") or "[]")
        out.append(item)
    return out


def save_answer(
    title: str,
    content: str,
    subject: str = "General",
    message_id: str = "",
    citations: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    sid = str(uuid.uuid4())
    now = _now_iso()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO saved_answers (id, message_id, title, content, subject, citations_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (sid, message_id, title.strip()[:140], content, subject or "General", json.dumps(citations or []), now),
        )
        row = conn.execute("SELECT * FROM saved_answers WHERE id = ?", (sid,)).fetchone()
    item = dict(row)
    item["citations"] = json.loads(item.pop("citations_json") or "[]")
    return item


def delete_saved_answer(saved_id: str) -> bool:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM saved_answers WHERE id = ?", (saved_id,))
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Quiz Attempts & Personalized Dashboard Analytics
# ---------------------------------------------------------------------------

def record_quiz_attempt(topic: str, subject: str, score: int, total: int) -> Dict[str, Any]:
    qid = str(uuid.uuid4())
    now = _now_iso()
    safe_total = max(1, total)
    safe_score = max(0, min(score, safe_total))
    with get_db() as conn:
        conn.execute(
            "INSERT INTO quiz_attempts (id, topic, subject, score, total, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (qid, topic.strip()[:120], subject or "General", safe_score, safe_total, now),
        )
        row = conn.execute("SELECT * FROM quiz_attempts WHERE id = ?", (qid,)).fetchone()
    return dict(row)


def get_dashboard_summary() -> Dict[str, Any]:
    """Compute real learning analytics from SQLite tables."""
    with get_db() as conn:
        docs = conn.execute(
            "SELECT id, filename, file_type, subject, page_count, chunk_count, created_at FROM documents ORDER BY created_at DESC"
        ).fetchall()
        convs = conn.execute(
            """
            SELECT c.id, c.title, c.subject, c.updated_at, COUNT(m.id) AS message_count
            FROM conversations c
            LEFT JOIN messages m ON m.conversation_id = c.id
            GROUP BY c.id
            ORDER BY c.updated_at DESC
            LIMIT 8
            """
        ).fetchall()
        quizzes = conn.execute("SELECT * FROM quiz_attempts ORDER BY created_at DESC LIMIT 20").fetchall()
        memories = conn.execute(
            "SELECT category, key, value, subject FROM memories WHERE permission_granted = 1 ORDER BY updated_at DESC"
        ).fetchall()
        saved_count = conn.execute("SELECT COUNT(*) FROM saved_answers").fetchone()[0]
        section_rows = conn.execute(
            "SELECT DISTINCT section_title, d.subject FROM chunks c JOIN documents d ON d.id = c.document_id WHERE section_title != '' LIMIT 20"
        ).fetchall()

    subjects_set = {d["subject"] for d in docs if d["subject"]} | {c["subject"] for c in convs if c["subject"]}
    quiz_list = [dict(q) for q in quizzes]
    avg_quiz_pct = (
        round(sum((q["score"] / max(1, q["total"])) * 100 for q in quiz_list) / len(quiz_list), 1)
        if quiz_list
        else 0.0
    )

    studied_topics = [
        {"topic": m["key"], "subject": m["subject"] or "General", "detail": m["value"]}
        for m in memories
        if m["category"] == "studied_topic"
    ]
    if not studied_topics:
        studied_topics = [
            {"topic": r["section_title"], "subject": r["subject"], "detail": "From your uploaded notes"}
            for r in section_rows[:8]
        ]

    recommended_revision = [
        {"topic": m["key"], "subject": m["subject"] or "General", "reason": "Marked as difficult topic"}
        for m in memories
        if m["category"] == "difficult_topic"
    ]
    for q in quiz_list:
        pct = (q["score"] / max(1, q["total"])) * 100
        if pct < 70:
            recommended_revision.append(
                {
                    "topic": q["topic"],
                    "subject": q["subject"],
                    "reason": f"Quiz score {q['score']}/{q['total']} ({round(pct)}%)",
                }
            )
    if not recommended_revision and docs:
        recommended_revision = [
            {"topic": d["filename"], "subject": d["subject"], "reason": "Uploaded notes ready for active recall"}
            for d in docs[:3]
        ]

    return {
        "total_documents": len(docs),
        "total_pages": sum(int(d["page_count"] or 0) for d in docs),
        "subjects_studied": sorted(subjects_set),
        "total_conversations": len(convs),
        "saved_answers_count": int(saved_count),
        "completed_quizzes": len(quiz_list),
        "average_quiz_score": avg_quiz_pct,
        "quiz_history": [
            {
                "id": q["id"],
                "topic": q["topic"],
                "subject": q["subject"],
                "score": q["score"],
                "total": q["total"],
                "percentage": round((q["score"] / max(1, q["total"])) * 100, 1),
                "created_at": q["created_at"],
            }
            for q in quiz_list[:10]
        ],
        "recent_conversations": [dict(c) for c in convs[:5]],
        "recent_documents": [dict(d) for d in docs[:5]],
        "frequently_studied_topics": studied_topics[:8],
        "recommended_revision": recommended_revision[:6],
    }
