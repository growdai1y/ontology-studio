"""Read a consistent table snapshot into an immutable Studio CSV batch."""
import argparse
from contextlib import contextmanager, closing
import csv
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import tempfile


class IngestError(Exception):
    """Safe to display without connection details."""


def check(condition, message):
    if not condition:
        raise IngestError(message)


def identifier(name):
    check(re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]{0,62}", name),
          "Use simple SQL identifiers (letters, digits and underscores).")
    return '"' + name + '"'


def tables(specs):
    result = {}
    names = set()
    for spec in specs:
        parts = spec.split(":")
        check(len(parts) == 3, "Expected TABLE:KEY:COLUMN,COLUMN")
        table, key, fields = parts
        columns = fields.split(",")
        for name in (table, key, *columns):
            identifier(name)
        check(not re.fullmatch(r"con|prn|aux|nul|com[1-9]|lpt[1-9]", table, re.I),
              "Reserved filename.")
        check(table.lower() not in names, "Duplicate table.")
        names.add(table.lower())
        check(key in columns and len(set(map(str.lower, columns))) == len(columns),
              "Select the key and use distinct column names.")
        result[table] = {"key": key, "columns": columns}
    return result


@contextmanager
def snapshot(source):
    if source == "sqlite":
        filename = os.environ.get("ONTO_SQLITE_PATH")
        check(filename and Path(filename).is_absolute(), "Set ONTO_SQLITE_PATH to an absolute path.")
        check(sqlite3.sqlite_version_info >= (3,37,0), "SQLite 3.37 or newer required.")
        file = Path(filename).resolve(strict=True)
        check(file.is_file(), "Expected a local SQLite file.")
        with closing(sqlite3.connect(file.as_uri() + "?mode=ro", uri=True)) as db:
            db.execute("PRAGMA query_only=ON")
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("BEGIN")
            stat = file.stat()
            yield db, [str(file), stat.st_dev, stat.st_ino]
    else:
        dsn = os.environ.get("ONTO_PG_DSN")
        check(dsn, "Set ONTO_PG_DSN in the extraction environment.")
        try:
            import psycopg
        except ImportError:
            raise IngestError("Install the PostgreSQL dependency from requirements.txt.") from None
        with psycopg.connect(dsn, sslmode="verify-full", gssencmode="disable",
                              connect_timeout=10, options="-c default_transaction_read_only=on") as db:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            db.execute("SET LOCAL search_path = pg_catalog")
            check(db.info.host and not db.info.host.startswith(("/", "@")),
                  "Use a PostgreSQL TLS host.")
            check(db.execute("SHOW transaction_read_only").fetchone()[0] == "on",
                  "A read-only PostgreSQL transaction is required.")
            yield db, [db.info.host, db.info.port, db.info.dbname, db.info.user]


def verify_table(db, schema, table, key, columns):
    if isinstance(db, sqlite3.Connection):
        # Reject views, virtual tables, shadow tables and generated columns.
        kind = db.execute("SELECT type FROM pragma_table_list WHERE schema='main' AND name=?",
                          (table,)).fetchone()
        check(kind == ("table",) and not table.lower().startswith("sqlite_"),
              "Expected an ordinary SQLite table.")
        info = db.execute("SELECT name,type,pk,hidden FROM pragma_table_xinfo(?, 'main')",
                          (table,)).fetchall()
        available = {name for name, _, _, hidden in info if hidden == 0}
        primary = [name for name, _, pk, _ in info if pk]
        integer = any(name == key and typ.upper() == "INTEGER" for name, typ, _, _ in info)
    else:
        info = db.execute("""
            SELECT a.attname, a.atttypid IN (20,21,23), a.attnum = ANY(p.conkey)
            FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            JOIN pg_attribute a ON a.attrelid=c.oid
            JOIN pg_constraint p ON p.conrelid=c.oid AND p.contype='p'
            WHERE n.nspname=%s AND c.relname=%s AND c.relkind IN ('r','p')
              AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated=''
        """, (schema, table)).fetchall()
        available = {name for name, _, _ in info}
        primary = [name for name, _, pk in info if pk]
        integer = any(name == key and is_int for name, is_int, _ in info)
    check(set(columns) <= available, "Unknown or unsupported column.")
    check(primary == [key] and integer, "Expected a single integer primary key.")


def write_table(db, schema, table, config, after, target):
    key, columns = config["key"], config["columns"]
    verify_table(db, schema, table, key, columns)
    field = identifier(key)
    query = ("SELECT " + ",".join(map(identifier, columns)) +
             " FROM " + identifier(schema) + "." + identifier(table))
    local = isinstance(db, sqlite3.Connection)
    if after is not None:
        query += " WHERE " + field + (" > ?" if local else " > %s")
    query += " ORDER BY " + field
    cursor = db.cursor() if local else db.cursor(name="studio_extract")
    count, last, position = 0, after, columns.index(key)
    with closing(cursor), target.open("x", encoding="utf-8", newline="") as out:
        cursor.execute(query, () if after is None else (after,))
        writer = csv.writer(out)
        writer.writerow(columns)
        for row in cursor:
            current = row[position]
            check(type(current) is int and (last is None or current > last),
                  "Keys must be unique, non-null integers in ascending order.")
            check(not any(isinstance(value, (bytes, memoryview, list, dict)) or
                          (isinstance(value, str) and "\0" in value) for value in row),
                  "Choose scalar columns without binary values or NUL characters.")
            writer.writerow(row)
            count += 1
            last = current
        out.flush()
        os.fsync(out.fileno())
    return {"rows": count, "after": after, "last": last}


def extract(args):
    config = tables(args.table)
    schema = args.schema or ("main" if args.source == "sqlite" else "public")
    identifier(schema)
    check(args.source != "sqlite" or schema == "main", "Use the main SQLite schema.")
    root = args.output
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    check(root.is_dir() and not root.is_symlink(), "Use a private directory.")
    lock = root / ".extracting"
    try:
        lock.mkdir(mode=0o700)
    except FileExistsError:
        raise IngestError("Extraction already running or interrupted. Check the lock.") from None
    try:
        runs = sorted(item for item in root.iterdir() if item != lock)
        check(all(item.name == f"run-{i:08d}" and item.is_dir() and not item.is_symlink()
                  for i, item in enumerate(runs, start=1)), "Use an empty or intact batch directory.")
        check(runs or args.mode == "full", "Start with a full snapshot.")
        previous = None
        if runs:
            state = runs[-1] / "checkpoint.json"
            check(not state.is_symlink() and state.is_file(), "Expected a local checkpoint.")
            previous = json.loads(state.read_text("utf-8"))
            check(isinstance(previous, dict), "Invalid checkpoint.")
        dest = root / f"run-{len(runs)+1:08d}"
        stage = Path(tempfile.mkdtemp(dir=lock))
        folder = stage / "csv"
        folder.mkdir(mode=0o700)
        with snapshot(args.source) as (db, identity):
            fingerprint = hashlib.sha256(json.dumps(identity).encode()).hexdigest()
            spec = {"source": args.source, "identity": fingerprint, "schema": schema, "tables": config}
            check(previous is None or previous["spec"] == spec,
                  "Source or selected fields changed. Start in a new output folder.")
            results = {}
            for table, fields in config.items():
                after = None if args.mode == "full" else previous["results"][table]["last"]
                check(after is None or type(after) is int, "Invalid key in checkpoint.")
                results[table] = write_table(db, schema, table, fields, after, folder/(table+".csv"))
        receipt = {"at": datetime.now(timezone.utc).isoformat(), "mode": args.mode,
                   "spec": spec, "results": results}
        with (stage/"checkpoint.json").open("x", encoding="utf-8") as f:
            json.dump(receipt, f, indent=2)
            f.flush()
            os.fsync(f.fileno())
        # The checkpoint and every CSV become visible in one same-filesystem rename.
        stage.rename(dest)
        return dest, results
    finally:
        shutil.rmtree(lock)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("sqlite","postgres"), required=True)
    parser.add_argument("--schema", help="PostgreSQL schema (default public)")
    parser.add_argument("--table", action="append", required=True, metavar="TABLE:KEY:COLUMN,COLUMN")
    parser.add_argument("--mode", choices=("full","incremental"), required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    try:
        path, stats = extract(args)
    except IngestError as error:
        # Do not expose connection strings, database contents or driver diagnostics.
        print("Extraction failed:", error, file=sys.stderr)
        return 1
    except Exception:
        print("Extraction failed. Check database access, schema and output directory.", file=sys.stderr)
        return 1
    print(json.dumps({"csv": str(path/"csv"), "checkpoint": str(path/"checkpoint.json"),
                      "rows": {k:v["rows"] for k,v in stats.items()}}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
