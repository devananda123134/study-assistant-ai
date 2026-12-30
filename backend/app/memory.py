"""Short-term and long-term memory management for the AI Study Assistant."""

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .database import get_db

VALID_CATEGORIES = {"preference", "studied_topic", "difficult_topic", "progress", "goal"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# Short-Term Conversation Memory
# ---------------------------------------------------------------------------

def ensure_conversation(conversation_id: Optional[str], title: str = "New Study Session", subject: str = "General") -> str:
    """Return an existing conversation ID or create a new conversation record."""
    cid = conversation_id or str(uuid.uuid4())
    now = _now_iso()
    with get_db() as conn:
        existing = conn.execute("SELECT id FROM conversations WHERE id = ?", (cid,)).fetchone()
        if not existing:
            conn.execute(
                "INSERT INTO conversations (id, title, subject, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (cid, title[:80], subject or "General", now, now),
            )
    return cid


def list_conversations(limit: int = 30) -> List[Dict[str, Any]]:
    """List recent study conversations."""
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT c.*, COUNT(m.id) AS message_count
            FROM conversations c
            LEFT JOIN messages m ON m.conversation_id = c.id
            GROUP BY c.id
            ORDER BY c.updated_at DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_conversation_messages(conversation_id: str, limit: int = 30) -> List[Dict[str, Any]]:
    """Retrieve short-term conversation history in chronological order."""
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT id, conversation_id, role, content, citations_json, tool_traces_json,
                   diagrams_json, memory_proposals_json, created_at
            FROM messages
            WHERE conversation_id = ?
            ORDER BY created_at ASC
            LIMIT ?
            """,
            (conversation_id, limit),
        ).fetchall()

    messages: List[Dict[str, Any]] = []
    for row in rows:
        item = dict(row)
        item["citations"] = json.loads(item.pop("citations_json") or "[]")
        item["tool_traces"] = json.loads(item.pop("tool_traces_json") or "[]")
        item["diagrams"] = json.loads(item.pop("diagrams_json") or "[]")
        item["memory_proposals"] = json.loads(item.pop("memory_proposals_json") or "[]")
        messages.append(item)
    return messages


def append_message(
    conversation_id: str,
    role: str,
    content: str,
    citations: Optional[List[Dict[str, Any]]] = None,
    tool_traces: Optional[List[Dict[str, Any]]] = None,
    diagrams: Optional[List[Dict[str, Any]]] = None,
    memory_proposals: Optional[List[Dict[str, Any]]] = None,
    subject: Optional[str] = None,
) -> Dict[str, Any]:
    """Append a message to short-term conversation history."""
    mid = str(uuid.uuid4())
    now = _now_iso()
    citations = citations or []
    tool_traces = tool_traces or []
    diagrams = diagrams or []
    memory_proposals = memory_proposals or []

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO messages (
                id, conversation_id, role, content,
                citations_json, tool_traces_json, diagrams_json, memory_proposals_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                mid,
                conversation_id,
                role,
                content,
                json.dumps(citations),
                json.dumps(tool_traces),
                json.dumps(diagrams),
                json.dumps(memory_proposals),
                now,
            ),
        )
        if subject:
            conn.execute(
                "UPDATE conversations SET updated_at = ?, subject = ? WHERE id = ?",
                (now, subject, conversation_id),
            )
        else:
            conn.execute(
                "UPDATE conversations SET updated_at = ? WHERE id = ?",
                (now, conversation_id),
            )

    return {
        "id": mid,
        "conversation_id": conversation_id,
        "role": role,
        "content": content,
        "citations": citations,
        "tool_traces": tool_traces,
        "diagrams": diagrams,
        "memory_proposals": memory_proposals,
        "created_at": now,
    }


def update_conversation_title_if_default(conversation_id: str, first_user_message: str) -> None:
    """Set a descriptive title from the first question if the conversation still has the default title."""
    snippet = " ".join(first_user_message.strip().split())[:64]
    if not snippet:
        return
    with get_db() as conn:
        row = conn.execute("SELECT title FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
        if row and row["title"] == "New Study Session":
            conn.execute("UPDATE conversations SET title = ? WHERE id = ?", (snippet, conversation_id))


def delete_conversation(conversation_id: str) -> bool:
    """Delete a conversation and all its messages."""
    with get_db() as conn:
        cur = conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Long-Term Student Memory (Permission-Gated)
# ---------------------------------------------------------------------------

def list_memories(only_approved: bool = True) -> List[Dict[str, Any]]:
    """Return long-term student memories."""
    with get_db() as conn:
        if only_approved:
            rows = conn.execute(
                "SELECT * FROM memories WHERE permission_granted = 1 ORDER BY updated_at DESC"
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM memories ORDER BY updated_at DESC").fetchall()
    return [dict(r) for r in rows]


def save_memory(
    category: str,
    key: str,
    value: str,
    subject: str = "",
    permission_granted: bool = True,
) -> Dict[str, Any]:
    """Create or update a long-term memory record when permission is granted."""
    if not permission_granted:
        raise PermissionError("Long-term memory cannot be saved without student permission.")
    clean_category = category.strip().lower()
    if clean_category not in VALID_CATEGORIES:
        clean_category = "studied_topic"

    clean_key = key.strip()[:120]
    clean_value = value.strip()[:500]
    clean_subject = (subject or "").strip()[:80]
    now = _now_iso()

    with get_db() as conn:
        existing = conn.execute(
            "SELECT id FROM memories WHERE category = ? AND key = ? AND subject = ?",
            (clean_category, clean_key, clean_subject),
        ).fetchone()
        if existing:
            conn.execute(
                "UPDATE memories SET value = ?, permission_granted = 1, updated_at = ? WHERE id = ?",
                (clean_value, now, existing["id"]),
            )
            mem_id = existing["id"]
        else:
            mem_id = str(uuid.uuid4())
            conn.execute(
                """
                INSERT INTO memories (id, category, key, value, subject, permission_granted, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (mem_id, clean_category, clean_key, clean_value, clean_subject, now, now),
            )
        row = conn.execute("SELECT * FROM memories WHERE id = ?", (mem_id,)).fetchone()
    return dict(row)


def update_memory(memory_id: str, value: Optional[str] = None, category: Optional[str] = None, subject: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Update an existing long-term memory entry."""
    with get_db() as conn:
        row = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
        if not row:
            return None
        new_value = value.strip()[:500] if value is not None else row["value"]
        new_category = category.strip().lower() if category and category.strip().lower() in VALID_CATEGORIES else row["category"]
        new_subject = subject.strip()[:80] if subject is not None else row["subject"]
        now = _now_iso()
        conn.execute(
            "UPDATE memories SET value = ?, category = ?, subject = ?, updated_at = ? WHERE id = ?",
            (new_value, new_category, new_subject, now, memory_id),
        )
        updated = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
    return dict(updated)


def delete_memory(memory_id: str) -> bool:
    """Delete a single long-term memory entry."""
    with get_db() as conn:
        cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
        return cur.rowcount > 0


def clear_all_memories() -> int:
    """Delete all stored long-term memories for privacy control."""
    with get_db() as conn:
        cur = conn.execute("DELETE FROM memories")
        return cur.rowcount
