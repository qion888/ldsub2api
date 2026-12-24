"""Persistent storage for login accounts, login tasks, and activity logs.

The module mirrors the project's dependency-injection style: callers pass a
``database_factory`` and a ``now`` callable, so no global connection or clock
is owned here.  Schema creation is idempotent and additive.
"""

from __future__ import annotations

import json
import sqlite3
from typing import Any, Callable

DatabaseFactory = Callable[[], sqlite3.Connection]

ACCOUNT_FIELDS = (
    "email",
    "password",
    "secret",
    "display_name",
    "membership",
    "membership_expiry",
    "import_status",
    "remote_id",
    "created_at",
    "updated_at",
)
TASK_STATUSES = {"pending", "running", "success", "failed", "canceled"}
TASK_STAGES = {"login", "logout_others", "oauth", "import", "done", "error"}
LOG_SOURCES = {
    "system", "login", "login-batch", "export", "revive", "codex",
    "phone", "import", "vault", "2fa", "2fa-batch",
}


def initialize(database_factory: DatabaseFactory) -> None:
    """Create the login-related tables and indexes if they do not exist."""
    with database_factory() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS login_accounts (
                id INTEGER PRIMARY KEY,
                email TEXT NOT NULL COLLATE NOCASE UNIQUE,
                password TEXT NOT NULL DEFAULT '',
                secret TEXT NOT NULL DEFAULT '',
                display_name TEXT NOT NULL DEFAULT '',
                membership TEXT NOT NULL DEFAULT '',
                membership_expiry TEXT NOT NULL DEFAULT '',
                import_status TEXT NOT NULL DEFAULT 'pending',
                remote_id TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_login_accounts_status
                ON login_accounts(import_status, id DESC);

            CREATE TABLE IF NOT EXISTS login_tasks (
                id INTEGER PRIMARY KEY,
                email TEXT NOT NULL COLLATE NOCASE,
                status TEXT NOT NULL DEFAULT 'pending',
                stage TEXT NOT NULL DEFAULT 'login',
                slot INTEGER NOT NULL DEFAULT 0,
                error TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_login_tasks_status
                ON login_tasks(status, id DESC);

            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                t TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'system',
                msg TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_activity_logs_source_id
                ON activity_logs(source, id DESC);
            """
        )


def _row_to_account(row: sqlite3.Row) -> dict[str, Any]:
    return {field: row[field] for field in ACCOUNT_FIELDS} | {"id": row["id"]}


def upsert_account(
    database_factory: DatabaseFactory,
    *,
    email: str,
    now: str,
    password: str = "",
    secret: str = "",
    display_name: str = "",
) -> dict[str, Any]:
    """Insert or update an account, keeping fields that are not provided."""
    email = str(email or "").strip()
    if not email:
        raise ValueError("email is required")
    with database_factory() as connection:
        existing = connection.execute(
            "SELECT * FROM login_accounts WHERE email = ?", (email,)
        ).fetchone()
        if existing is None:
            connection.execute(
                """
                INSERT INTO login_accounts(
                    email, password, secret, display_name, created_at, updated_at
                ) VALUES(?, ?, ?, ?, ?, ?)
                """,
                (email, password, secret, display_name, now, now),
            )
        else:
            connection.execute(
                """
                UPDATE login_accounts
                   SET password = CASE WHEN ? THEN ? ELSE password END,
                       secret = CASE WHEN ? THEN ? ELSE secret END,
                       display_name = CASE WHEN ? THEN ? ELSE display_name END,
                       updated_at = ?
                 WHERE email = ?
                """,
                (
                    int(bool(password)), password,
                    int(bool(secret)), secret,
                    int(bool(display_name)), display_name,
                    now, email,
                ),
            )
        row = connection.execute(
            "SELECT * FROM login_accounts WHERE email = ?", (email,)
        ).fetchone()
        return _row_to_account(row)


def list_accounts(
    database_factory: DatabaseFactory,
    *,
    status: str = "",
    search: str = "",
    limit: int = 200,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if status:
        clauses.append("import_status = ?")
        params.append(status)
    if search:
        clauses.append("email LIKE ?")
        params.append(f"%{search}%")
    where = " WHERE " + " AND ".join(clauses) if clauses else ""
    params.append(max(1, min(1000, int(limit))))
    with database_factory() as connection:
        rows = connection.execute(
            f"SELECT * FROM login_accounts{where} ORDER BY id DESC LIMIT ?",
            tuple(params),
        ).fetchall()
    return [_row_to_account(row) for row in rows]


def delete_accounts(database_factory: DatabaseFactory, emails: list[str]) -> int:
    emails = [str(item).strip() for item in emails if str(item).strip()]
    if not emails:
        return 0
    placeholders = ",".join("?" for _ in emails)
    with database_factory() as connection:
        cursor = connection.execute(
            f"DELETE FROM login_accounts WHERE email IN ({placeholders})",
            tuple(emails),
        )
        return int(cursor.rowcount or 0)


def append_log(
    database_factory: DatabaseFactory,
    *,
    now: str,
    source: str,
    msg: str,
) -> int:
    """Append one activity log line and return its incremental id."""
    source = source if source in LOG_SOURCES else "system"
    with database_factory() as connection:
        cursor = connection.execute(
            "INSERT INTO activity_logs(t, source, msg) VALUES(?, ?, ?)",
            (now, source, str(msg)[:4000]),
        )
        return int(cursor.lastrowid or 0)


def list_logs_since(
    database_factory: DatabaseFactory,
    *,
    since: int = 0,
    source: str = "",
    limit: int = 500,
) -> list[dict[str, Any]]:
    clauses = ["id > ?"]
    params: list[Any] = [max(0, int(since))]
    if source and source in LOG_SOURCES:
        clauses.append("source = ?")
        params.append(source)
    params.append(max(1, min(2000, int(limit))))
    with database_factory() as connection:
        rows = connection.execute(
            "SELECT id, t, source, msg FROM activity_logs WHERE "
            + " AND ".join(clauses)
            + " ORDER BY id ASC LIMIT ?",
            tuple(params),
        ).fetchall()
    return [
        {"id": row["id"], "t": row["t"], "source": row["source"], "msg": row["msg"]}
        for row in rows
    ]


def trim_logs(database_factory: DatabaseFactory, *, keep: int = 600) -> None:
    """Keep the log table bounded, mirroring the source project's ring buffer."""
    keep = max(1, int(keep))
    with database_factory() as connection:
        connection.execute(
            "DELETE FROM activity_logs WHERE id <= "
            "(SELECT COALESCE(MAX(id), 0) - ? FROM activity_logs)",
            (keep,),
        )


def create_task(
    database_factory: DatabaseFactory,
    *,
    email: str,
    now: str,
    slot: int = 0,
) -> int:
    with database_factory() as connection:
        cursor = connection.execute(
            """
            INSERT INTO login_tasks(email, status, stage, slot, created_at, updated_at)
            VALUES(?, 'pending', 'login', ?, ?, ?)
            """,
            (str(email).strip(), max(0, int(slot)), now, now),
        )
        return int(cursor.lastrowid or 0)


def update_task(
    database_factory: DatabaseFactory,
    task_id: int,
    *,
    now: str,
    status: str = "",
    stage: str = "",
    error: str = "",
) -> None:
    assignments: list[str] = ["updated_at = ?"]
    params: list[Any] = [now]
    if status:
        if status not in TASK_STATUSES:
            raise ValueError(f"invalid status: {status}")
        assignments.append("status = ?")
        params.append(status)
    if stage:
        if stage not in TASK_STAGES:
            raise ValueError(f"invalid stage: {stage}")
        assignments.append("stage = ?")
        params.append(stage)
    if error:
        assignments.append("error = ?")
        params.append(str(error)[:1000])
    params.append(int(task_id))
    with database_factory() as connection:
        connection.execute(
            f"UPDATE login_tasks SET {', '.join(assignments)} WHERE id = ?",
            tuple(params),
        )


def list_tasks(database_factory: DatabaseFactory, *, limit: int = 200) -> list[dict[str, Any]]:
    with database_factory() as connection:
        rows = connection.execute(
            "SELECT * FROM login_tasks ORDER BY id DESC LIMIT ?",
            (max(1, min(1000, int(limit))),),
        ).fetchall()
    return [dict(row) for row in rows]


def clear_tasks(database_factory: DatabaseFactory) -> None:
    with database_factory() as connection:
        connection.execute("DELETE FROM login_tasks")


def to_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)
