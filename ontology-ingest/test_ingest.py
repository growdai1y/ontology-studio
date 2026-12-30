"""Local SQLite only. No external credentials or network required."""
import csv
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import ingest


class IngestTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.source = self.root / "한 글 #1.db"
        self.out = self.root / "results"
        self.db = sqlite3.connect(self.source)
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE orders(id INTEGER PRIMARY KEY, label TEXT, private TEXT);
            CREATE TABLE stores(id INTEGER PRIMARY KEY, label TEXT);
            CREATE TABLE invalid(id INTEGER, label TEXT);
            CREATE VIEW all_orders AS SELECT * FROM orders;
            INSERT INTO stores VALUES (1, '성수점');
            INSERT INTO orders VALUES (9, '메뉴', 'not exported');
            INSERT INTO orders VALUES (1, '아메리카노', 'not exported');
        """)
        self.spec = ["orders:id:id,label", "stores:id:label,id"]

    def invoke(self, mode="full", specs=None, ok=True):
        cmd = [sys.executable, "-B", str(Path(__file__).with_name("ingest.py")),
               "--source", "sqlite", "--mode", mode, "--output", str(self.out)]
        for spec in specs or self.spec:
            cmd.extend(["--table", spec])
        result = subprocess.run(cmd, env={**os.environ, "ONTO_SQLITE_PATH":str(self.source)},
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode == 0, ok, result.stderr)
        self.assertNotIn(str(self.source), result.stdout + result.stderr)
        if ok:
            return json.loads(result.stdout)

    @staticmethod
    def read(result, name):
        with (Path(result["csv"]) / (name+".csv")).open(newline="", encoding="utf-8") as f:
            return list(csv.reader(f))

    def test_read_only(self):
        with patch.dict(os.environ, {"ONTO_SQLITE_PATH": str(self.source)}):
            with ingest.snapshot("sqlite") as (conn, _):
                self.assertEqual(conn.execute("PRAGMA query_only").fetchone(), (1,))
                with self.assertRaises(sqlite3.OperationalError):
                    conn.execute("DELETE FROM orders")
        self.assertEqual(self.db.execute("SELECT count(*) FROM orders").fetchone(), (2,))

    def test_sequence(self):
        initial = self.source.read_bytes()
        first = self.invoke()
        self.assertEqual(self.source.read_bytes(), initial)
        self.assertEqual(self.read(first, "orders"),
                         [["id","label"], ["1","아메리카노"], ["9","메뉴"]])
        self.assertEqual(self.read(first,"stores"), [["label","id"], ["성수점","1"]])
        self.assertNotIn(str(self.source), Path(first["checkpoint"]).read_text())
        label = 'new,"quoted"\n행'
        with self.db:
            self.db.execute("INSERT INTO orders VALUES (?,?,?)", (15,label,"secret"))
        delta = self.invoke("incremental")
        self.assertEqual(self.read(delta,"orders"), [["id","label"],["15",label]])
        self.assertEqual(delta["rows"], {"orders":1,"stores":0})
        empty = self.invoke("incremental")
        self.assertEqual(empty["rows"], {"orders":0,"stores":0})
        self.assertEqual(json.loads(Path(empty["checkpoint"]).read_text())["results"]["orders"]["last"],15)
        self.assertEqual(self.invoke()["rows"]["orders"],3)
        self.assertEqual(len(list(self.out.glob("run-*/checkpoint.json"))), 4)
        self.assertEqual(len(self.read(first, "orders")), 3)

    def test_reject_invalid_sources(self):
        self.invoke("incremental", ok=False)
        for spec in ["orders;DROP TABLE stores:id:id", "orders:id:id,label;bad",
                     "orders:id:label", "orders:id:id,id", "orders:label:id,label",
                     "all_orders:id:id", "invalid:id:id", "orders:id:id,unknown"]:
            self.invoke(specs=[spec], ok=False)
        self.assertEqual(self.db.execute("SELECT count(*) FROM stores").fetchone(),(1,))
        self.assertFalse(list(self.out.glob("run-*")))

    def test_partial_failure_and_retry(self):
        first = self.invoke()
        with self.db:
            self.db.execute("INSERT INTO orders VALUES (10, 'a', NULL)")
            self.db.execute("INSERT INTO stores VALUES (2, ?)", (b"binary",))
        self.invoke("incremental", ok=False)
        self.assertEqual(list(self.out.iterdir()), [Path(first["checkpoint"]).parent])
        with self.db:
            self.db.execute("UPDATE stores SET label='정정' WHERE id=2")
        self.assertEqual(self.invoke("incremental")["rows"], {"orders":1,"stores":1})

    def test_prevent_source_switch_and_concurrent_writer(self):
        self.invoke()
        self.invoke("incremental", specs=self.spec[:1], ok=False)
        self.source = self.root / "missing.sqlite"
        self.invoke("incremental", ok=False)
        self.assertFalse(self.source.exists())
        self.source.write_bytes((self.root / "한 글 #1.db").read_bytes())
        self.invoke("incremental", ok=False)
        (self.out / ".extracting").mkdir()
        self.invoke("incremental", ok=False)
        self.assertTrue((self.out / ".extracting").is_dir())


if __name__ == "__main__":
    unittest.main()
