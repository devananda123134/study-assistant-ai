"""SQLite database initialization, migrations, and connection helpers."""

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Iterator

from .config import get_settings


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_db() -> None:
    """Create all required tables and apply safe column migrations."""
    settings = get_settings()
    with sqlite3.connect(settings.db_path) as conn:
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                filename TEXT NOT NULL,
                file_type TEXT NOT NULL,
                subject TEXT NOT NULL DEFAULT 'General',
                page_count INTEGER NOT NULL DEFAULT 1,
                chunk_count INTEGER NOT NULL DEFAULT 0,
                file_size_bytes INTEGER NOT NULL DEFAULT 0,
                file_path TEXT NOT NULL,
                ocr_applied INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS chunks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                document_id TEXT NOT NULL,
                chunk_index INTEGER NOT NULL,
                page_number INTEGER NOT NULL DEFAULT 1,
                section_title TEXT NOT NULL DEFAULT '',
                content TEXT NOT NULL,
                embedding_json TEXT NOT NULL,
                embedding_mode TEXT NOT NULL DEFAULT 'local',
                FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_chunks_document_id ON chunks(document_id);

            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                subject TEXT NOT NULL DEFAULT 'General',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
                content TEXT NOT NULL,
                citations_json TEXT NOT NULL DEFAULT '[]',
                tool_traces_json TEXT NOT NULL DEFAULT '[]',
                diagrams_json TEXT NOT NULL DEFAULT '[]',
                memory_proposals_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL,
                FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);

            CREATE TABLE IF NOT EXISTS memories (
                id TEXT PRIMARY KEY,
                category TEXT NOT NULL CHECK(
                    category IN ('preference', 'studied_topic', 'difficult_topic', 'progress', 'goal')
                ),
                key TEXT NOT NULL,
                value TEXT NOT NULL,
                subject TEXT NOT NULL DEFAULT '',
                permission_granted INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(category, key, subject)
            );

            CREATE TABLE IF NOT EXISTS exam_sessions (
                id TEXT PRIMARY KEY,
                subject TEXT NOT NULL,
                mode TEXT NOT NULL,
                marks INTEGER,
                prompt_topic TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS saved_answers (
                id TEXT PRIMARY KEY,
                message_id TEXT NOT NULL DEFAULT '',
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                subject TEXT NOT NULL DEFAULT 'General',
                citations_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS quiz_attempts (
                id TEXT PRIMARY KEY,
                topic TEXT NOT NULL,
                subject TEXT NOT NULL DEFAULT 'General',
                score INTEGER NOT NULL,
                total INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS user_settings (
                id TEXT PRIMARY KEY,
                memory_enabled INTEGER NOT NULL DEFAULT 1,
                web_search_default INTEGER NOT NULL DEFAULT 1,
                theme TEXT NOT NULL DEFAULT 'light',
                preferred_style TEXT NOT NULL DEFAULT 'Adaptive Tutor',
                student_name TEXT NOT NULL DEFAULT 'College Student',
                student_course TEXT NOT NULL DEFAULT 'Computer Science & Engineering',
                updated_at TEXT NOT NULL
            );
            """
        )

        # Safe migration for existing databases missing file_size_bytes
        cols = {row[1] for row in conn.execute("PRAGMA table_info(documents)").fetchall()}
        if "file_size_bytes" not in cols:
            conn.execute("ALTER TABLE documents ADD COLUMN file_size_bytes INTEGER NOT NULL DEFAULT 0")

        # Ensure default settings row exists
        existing_settings = conn.execute("SELECT id FROM user_settings WHERE id = 'default'").fetchone()
        if not existing_settings:
            conn.execute(
                """
                INSERT INTO user_settings (
                    id, memory_enabled, web_search_default, theme, preferred_style,
                    student_name, student_course, updated_at
                ) VALUES ('default', 1, 1, 'light', 'Adaptive Tutor', 'College Student', 'Undergraduate Studies', ?)
                """,
                (_now_iso(),),
            )
        conn.commit()


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    """Yield a configured SQLite connection with foreign keys enabled."""
    settings = get_settings()
    conn = sqlite3.connect(settings.db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
