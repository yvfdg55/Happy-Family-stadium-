"""Small MySQL compatibility layer for the application's sqlite-style DB API."""
from __future__ import annotations

import hashlib
import os
import re
import threading
from urllib.parse import urlparse, unquote

import mysql.connector
from mysql.connector import IntegrityError
from mysql.connector.pooling import MySQLConnectionPool


_MYSQL_POOL_SIZE = 4  # Matches the maximum four request threads in each Gunicorn worker.
_connection_pools = {}
_pool_lock = threading.Lock()


def _connection_pool(dsn, parsed):
    """Return a bounded pool scoped to the current worker process and DSN."""
    dsn_fingerprint = hashlib.sha256(dsn.encode("utf-8")).hexdigest()
    key = (os.getpid(), dsn_fingerprint)
    with _pool_lock:
        pool = _connection_pools.get(key)
        if pool is None:
            pool = MySQLConnectionPool(
                pool_name=f"stadium_{os.getpid()}_{dsn_fingerprint[:12]}",
                pool_size=_MYSQL_POOL_SIZE,
                pool_reset_session=True,
                host=parsed.hostname,
                port=parsed.port or 3306,
                user=unquote(parsed.username or ""),
                password=unquote(parsed.password or ""),
                database=(parsed.path or "/").lstrip("/") or None,
                ssl_disabled=False,
                autocommit=False,
            )
            _connection_pools[key] = pool
        return pool


class Row(dict):
    """Dict row that also supports sqlite-style integer indexing."""
    def __init__(self, values, columns):
        super().__init__(zip(columns, values))
        self._columns = columns

    def __getitem__(self, key):
        if isinstance(key, int):
            return super().__getitem__(self._columns[key])
        return super().__getitem__(key)


class Cursor:
    def __init__(self, raw):
        self.raw = raw
        self.lastrowid = None

    def _rows(self):
        if self.raw.description is None:
            return []
        columns = [item[0] for item in self.raw.description]
        return [Row(values, columns) for values in self.raw.fetchall()]

    def fetchone(self):
        rows = self._rows()
        return rows[0] if rows else None

    def fetchall(self):
        return self._rows()

    def __iter__(self):
        return iter(self._rows())

    @property
    def rowcount(self):
        return self.raw.rowcount


class Connection:
    def __init__(self, dsn: str):
        parsed = urlparse(dsn)
        if parsed.scheme not in {"mysql", "mysql+mysqlconnector"}:
            raise RuntimeError("DATABASE_URL must be a mysql:// DSN for production.")
        self.raw = _connection_pool(dsn, parsed).get_connection()

    def _translate(self, sql):
        text = sql.strip()
        upper = text.upper()
        if upper.startswith("PRAGMA TABLE_INFO("):
            table = re.search(r"PRAGMA\s+table_info\(([^)]+)\)", text, re.I).group(1).strip().strip('"`')
            return (
                "SELECT ORDINAL_POSITION - 1 AS cid, COLUMN_NAME AS name "
                "FROM INFORMATION_SCHEMA.COLUMNS "
                "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s "
                "ORDER BY ORDINAL_POSITION",
                (table,),
            )
        text = re.sub(r"\bBEGIN\s+IMMEDIATE\b", "START TRANSACTION", text, flags=re.I)
        text = re.sub(r"\bAUTOINCREMENT\b", "AUTO_INCREMENT", text, flags=re.I)
        text = re.sub(r"\bTEXT\b", "VARCHAR(10000)", text, flags=re.I)
        text = re.sub(r"\b(created_at|updated_at|paid_at)\s+VARCHAR\(10000\)", r"\1 DATETIME", text, flags=re.I)
        for column, length in {
            "booking_date": 10,
            "start_time": 5,
            "end_time": 5,
            "status": 16,
            "booking_type": 16,
            "transaction_type": 16,
            "payment_method": 16,
            "remote_addr": 255,
        }.items():
            text = re.sub(rf"\b{column}\s+VARCHAR\(10000\)", f"{column} VARCHAR({length})", text, flags=re.I)
        text = text.replace("VARCHAR(10000) NOT NULL UNIQUE", "VARCHAR(64) NOT NULL UNIQUE")
        text = text.replace("VARCHAR(10000) PRIMARY KEY", "VARCHAR(191) PRIMARY KEY")
        text = re.sub(r"^INSERT\s+OR\s+IGNORE", "INSERT IGNORE", text, flags=re.I)
        text = re.sub(
            r"ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET",
            "ON DUPLICATE KEY UPDATE",
            text,
            flags=re.I,
        )
        text = re.sub(r"\bexcluded\.([A-Za-z_][A-Za-z0-9_]*)", r"VALUES(\1)", text, flags=re.I)
        text = re.sub(
            r"ON\s+CONFLICT\s*\(\s*setting_key\s*\)\s*DO\s+UPDATE\s+SET\s+setting_value\s*=\s*excluded\.setting_value",
            "ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)",
            text,
            flags=re.I,
        )
        text = text.replace("?", "%s")
        return text, None

    def execute(self, sql, params=()):
        translated, pragma_params = self._translate(sql)
        if pragma_params is not None:
            params = pragma_params
        raw = self.raw.cursor()
        raw.execute(translated, tuple(params or ()))
        cursor = Cursor(raw)
        cursor.lastrowid = raw.lastrowid
        return cursor

    def executemany(self, sql, params_seq):
        translated, pragma_params = self._translate(sql)
        raw = self.raw.cursor()
        raw.executemany(translated, [tuple(params) for params in params_seq])
        cursor = Cursor(raw)
        cursor.lastrowid = raw.lastrowid
        return cursor

    def commit(self):
        self.raw.commit()

    def rollback(self):
        self.raw.rollback()

    def close(self):
        self.raw.close()


__all__ = ["Connection", "IntegrityError"]
