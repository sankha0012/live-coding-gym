import json
import sqlite3
import threading
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY, exercise_id TEXT, mode TEXT, code TEXT,
    passed INTEGER, duration_s REAL, output TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY, exercise_id TEXT, attempt_id INTEGER, kind TEXT,
    material_json TEXT, status TEXT, scores_json TEXT, verdict TEXT, feedback TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS cards (card_id TEXT PRIMARY KEY, box INTEGER, due TEXT);
CREATE TABLE IF NOT EXISTS unlocks (step_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS chat (
    id INTEGER PRIMARY KEY, scope TEXT, role TEXT, content TEXT, mode TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS assisted (scope TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS control (
    exercise_id TEXT PRIMARY KEY, attempt_id INTEGER, lines_json TEXT, a_ok INTEGER DEFAULT 0, b_ok INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS whatif (
    exercise_id TEXT PRIMARY KEY, source_id INTEGER, questions_json TEXT, ok INTEGER DEFAULT 0, rounds INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS interview (scope TEXT PRIMARY KEY, state_json TEXT);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, scope TEXT, kind TEXT, chat_id INTEGER);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS mocks (
    id INTEGER PRIMARY KEY, started_at TEXT DEFAULT CURRENT_TIMESTAMP,
    state_json TEXT, score_json TEXT);
"""


class _PerThread:
    """One sqlite connection per thread behind one handle. FastAPI runs routes on worker threads, and a single
    shared connection raises InterfaceError as soon as two requests overlap."""

    def __init__(self, path):
        self._path, self._local = path, threading.local()

    def __getattr__(self, name):
        conn = getattr(self._local, "conn", None)
        if conn is None:
            conn = self._local.conn = sqlite3.connect(self._path)
            conn.row_factory = sqlite3.Row
        return getattr(conn, name)


def connect(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = _PerThread(path)
    conn.executescript(SCHEMA)
    if "size" not in {r["name"] for r in conn.execute("PRAGMA table_info(chat)")}:  # older progress files
        conn.execute("ALTER TABLE chat ADD COLUMN size TEXT")
        conn.commit()
    return conn


def _insert(conn, sql, params):
    cur = conn.execute(sql, params)
    conn.commit()
    return cur.lastrowid


def record_attempt(conn, exercise_id, mode, code, passed, duration_s, output):
    return _insert(
        conn,
        "INSERT INTO attempts (exercise_id, mode, code, passed, duration_s, output) VALUES (?,?,?,?,?,?)",
        (exercise_id, mode, code, int(passed), duration_s, output),
    )


def get_attempt(conn, attempt_id):
    return conn.execute("SELECT * FROM attempts WHERE id = ?", (attempt_id,)).fetchone()


def passed_attempts(conn, exercise_id):
    return conn.execute(
        "SELECT * FROM attempts WHERE exercise_id = ? AND passed = 1", (exercise_id,)
    ).fetchall()


def save_review(conn, exercise_id, kind, material, result, attempt_id=None):
    return _insert(
        conn,
        "INSERT INTO reviews (exercise_id, attempt_id, kind, material_json, status, scores_json, verdict, feedback)"
        " VALUES (?,?,?,?,?,?,?,?)",
        (exercise_id, attempt_id, kind, json.dumps(material), result["status"],
         json.dumps(result["scores"]), result["verdict"], result["feedback"]),
    )


def update_review(conn, review_id, result):
    conn.execute(
        "UPDATE reviews SET status = ?, scores_json = ?, verdict = ?, feedback = ? WHERE id = ?",
        (result["status"], json.dumps(result["scores"]), result["verdict"], result["feedback"], review_id),
    )
    conn.commit()


def get_review(conn, review_id):
    return conn.execute("SELECT * FROM reviews WHERE id = ?", (review_id,)).fetchone()


def latest_review(conn, exercise_id, kind):
    return conn.execute(
        "SELECT * FROM reviews WHERE exercise_id = ? AND kind = ? ORDER BY id DESC LIMIT 1",
        (exercise_id, kind),
    ).fetchone()


def unlock(conn, step_id):
    conn.execute("INSERT OR IGNORE INTO unlocks (step_id) VALUES (?)", (step_id,))
    conn.commit()


def unlocked(conn):
    return {r["step_id"] for r in conn.execute("SELECT step_id FROM unlocks")}


def create_mock(conn, state):
    return _insert(conn, "INSERT INTO mocks (state_json) VALUES (?)", (json.dumps(state),))


def get_mock(conn, mock_id):
    return conn.execute("SELECT * FROM mocks WHERE id = ?", (mock_id,)).fetchone()


def update_mock(conn, mock_id, state, score=None):
    conn.execute(
        "UPDATE mocks SET state_json = ?, score_json = ? WHERE id = ?",
        (json.dumps(state), json.dumps(score) if score is not None else None, mock_id),
    )
    conn.commit()


def get_setting(conn, key, default=None):
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(conn, key, value):
    conn.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, value))
    conn.commit()


def add_chat(conn, scope, role, content, mode, size=None):
    return _insert(conn, "INSERT INTO chat (scope, role, content, mode, size) VALUES (?,?,?,?,?)",
                   (scope, role, content, mode, size))


def chat_history(conn, scope):
    return conn.execute("SELECT id, role, content, mode, size FROM chat WHERE scope = ? ORDER BY id", (scope,)).fetchall()


def add_event(conn, scope, kind):
    """Record that the learner did something (for example ran code) and where in the chat it happened."""
    last = conn.execute("SELECT COALESCE(MAX(id), 0) FROM chat WHERE scope = ?", (scope,)).fetchone()[0]
    return _insert(conn, "INSERT INTO events (scope, kind, chat_id) VALUES (?,?,?)", (scope, kind, last))


def events(conn, scope, kind):
    return [r["chat_id"] for r in conn.execute("SELECT chat_id FROM events WHERE scope = ? AND kind = ?", (scope, kind))]


def last_passed_attempt(conn, exercise_id):
    return conn.execute(
        "SELECT * FROM attempts WHERE exercise_id = ? AND passed = 1 AND mode IN ('blank', 'challenge') "
        "ORDER BY id DESC LIMIT 1", (exercise_id,)).fetchone()


def get_interview(conn, scope):
    row = conn.execute("SELECT state_json FROM interview WHERE scope = ?", (scope,)).fetchone()
    return json.loads(row["state_json"]) if row else None


def save_interview(conn, scope, state):
    conn.execute("INSERT OR REPLACE INTO interview (scope, state_json) VALUES (?,?)", (scope, json.dumps(state)))
    conn.commit()


def delete_interview(conn, scope):
    conn.execute("DELETE FROM interview WHERE scope = ?", (scope,))
    conn.commit()


def get_whatif(conn, exercise_id):
    return conn.execute("SELECT * FROM whatif WHERE exercise_id = ?", (exercise_id,)).fetchone()


def save_whatif(conn, exercise_id, source_id, questions, rounds):
    conn.execute("INSERT OR REPLACE INTO whatif (exercise_id, source_id, questions_json, ok, rounds) VALUES (?,?,?,0,?)",
                 (exercise_id, source_id, json.dumps(questions), rounds))
    conn.commit()


def set_whatif_ok(conn, exercise_id, ok):
    conn.execute("UPDATE whatif SET ok = ? WHERE exercise_id = ?", (int(ok), exercise_id))
    conn.commit()


def get_control(conn, exercise_id):
    return conn.execute("SELECT * FROM control WHERE exercise_id = ?", (exercise_id,)).fetchone()


def start_control(conn, exercise_id, attempt_id, lines):
    conn.execute("INSERT OR REPLACE INTO control (exercise_id, attempt_id, lines_json, a_ok, b_ok) VALUES (?,?,?,0,0)",
                 (exercise_id, attempt_id, json.dumps(lines)))
    conn.commit()


def set_control_part(conn, exercise_id, part, ok):
    conn.execute(f"UPDATE control SET {'a_ok' if part == 'a' else 'b_ok'} = ? WHERE exercise_id = ?", (int(ok), exercise_id))
    conn.commit()


def user_messages(conn, scope):
    return [r["content"] for r in conn.execute(
        "SELECT content FROM chat WHERE scope = ? AND role = 'user' ORDER BY id", (scope,))]


def build_prompts(conn, scope):
    """The messages that asked the assistant for code: those are the prompts that get graded. Questions, and asks about an
    interview answer (mode explain), are not prompts to steer a build, so the review never judges them."""
    rows = chat_history(conn, scope)
    return [r["content"] for r, nxt in zip(rows, rows[1:])
            if r["role"] == "user" and r["mode"] != "explain" and nxt["role"] == "assistant" and nxt["content"].count("```") >= 2]


def clear_chat(conn, scope):
    conn.execute("DELETE FROM chat WHERE scope = ?", (scope,))
    conn.commit()


def mark_assisted(conn, scope):
    conn.execute("INSERT OR IGNORE INTO assisted (scope) VALUES (?)", (scope,))
    conn.commit()


def is_assisted(conn, scope):
    return conn.execute("SELECT 1 FROM assisted WHERE scope = ?", (scope,)).fetchone() is not None


def reset_progress(conn):
    """Delete everything the learner has done (attempts, reviews, card schedule, unlocks, mocks)."""
    for table in ("attempts", "reviews", "cards", "unlocks", "mocks", "chat", "assisted", "control", "whatif", "interview", "events"):
        conn.execute(f"DELETE FROM {table}")
    conn.commit()


def finished_mocks(conn):
    return conn.execute(
        "SELECT id, started_at, score_json FROM mocks WHERE score_json IS NOT NULL ORDER BY id DESC"
    ).fetchall()
