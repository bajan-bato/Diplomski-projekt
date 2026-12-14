"""Prebacivanje SQLite baze (baza2.db) u Postgres (npr. Neon).

Ciljna baza se cita iz NEON_DATABASE_URL ili DATABASE_URL (u .env u korijenu repoa ili u okolini).

  python db/sqlite_to_postgres.py --sqlite db/baza2.db --dry-run   # samo pregled, nista ne pise
  python db/sqlite_to_postgres.py --sqlite db/baza2.db             # stvori shemu i prebaci podatke
  python db/sqlite_to_postgres.py --sqlite db/baza2.db --replace   # prvo obrisi postojece tablice

Napomene:
  - Shema je ista kao u db/bazaPodataka-setup.sql (verzija s TEXT stupcima i tablicama pipelinea).
  - Postgres provodi strane kljuceve, a SQLite nije: suggestioni ciji paket ne postoji se preskacu.
"""
import argparse
import os
import sqlite3
import sys
from pathlib import Path

from sqlalchemy import create_engine, inspect, text

ROOT = Path(__file__).resolve().parent.parent

SCHEMA = """
CREATE TABLE PACKAGE (
  packageId VARCHAR(100) NOT NULL, title VARCHAR(255) NOT NULL, description TEXT NOT NULL,
  url VARCHAR(1000) NOT NULL, PRIMARY KEY (packageId));
CREATE TABLE SUGGESTION (
  suggestionId INT NOT NULL, text TEXT NOT NULL, title VARCHAR(255) NOT NULL, datetime TIMESTAMP NOT NULL,
  packageId VARCHAR(100) NOT NULL, PRIMARY KEY (suggestionId),
  FOREIGN KEY (packageId) REFERENCES PACKAGE(packageId));
CREATE TABLE ISSUE (
  issueId INT NOT NULL, text VARCHAR(255) NOT NULL, suggestionId INT NOT NULL, PRIMARY KEY (issueId),
  FOREIGN KEY (suggestionId) REFERENCES SUGGESTION(suggestionId));
CREATE TABLE RESOURCE (
  resourceId VARCHAR(100) NOT NULL, format VARCHAR(50) NOT NULL, url VARCHAR(1000) NOT NULL,
  packageId VARCHAR(100) NOT NULL, name VARCHAR(500), hash VARCHAR(128), PRIMARY KEY (resourceId),
  FOREIGN KEY (packageId) REFERENCES PACKAGE(packageId));
CREATE TABLE ANALYSIS (
  analysisId INT NOT NULL, datetime TIMESTAMP NOT NULL, idPrev INT, idNext INT, PRIMARY KEY (analysisId),
  FOREIGN KEY (idPrev) REFERENCES ANALYSIS(analysisId), FOREIGN KEY (idNext) REFERENCES ANALYSIS(analysisId),
  UNIQUE (idPrev), UNIQUE (idNext));
CREATE TABLE REVIEW (
  status INT NOT NULL CHECK (status in (0, 1, 2)), issueId INT NOT NULL, analysisId INT NOT NULL,
  explanation TEXT, evidence TEXT, PRIMARY KEY (issueId, analysisId),
  FOREIGN KEY (issueId) REFERENCES ISSUE(issueId), FOREIGN KEY (analysisId) REFERENCES ANALYSIS(analysisId));
CREATE TABLE PIPELINE_STATE (
  contentHash VARCHAR(64) NOT NULL, suggestionId INT NOT NULL, processedAt TIMESTAMP NOT NULL,
  ignored INT NOT NULL CHECK (ignored in (0, 1)), ignoreReason TEXT, model VARCHAR(100) NOT NULL,
  PRIMARY KEY (contentHash));
CREATE TABLE ISSUE_CHECK (
  issueId INT NOT NULL, category VARCHAR(50) NOT NULL, specific INT NOT NULL CHECK (specific in (0, 1)),
  checkInstruction TEXT NOT NULL, targetResources TEXT, PRIMARY KEY (issueId),
  FOREIGN KEY (issueId) REFERENCES ISSUE(issueId));
"""

# redoslijed zbog stranih kljuceva
TABLES = ["PACKAGE", "SUGGESTION", "RESOURCE", "ISSUE", "ISSUE_CHECK", "PIPELINE_STATE", "ANALYSIS", "REVIEW"]
SKIP_ORPHANS = {
    "SUGGESTION": "SELECT * FROM SUGGESTION WHERE packageId IN (SELECT packageId FROM PACKAGE)",
    "RESOURCE": "SELECT * FROM RESOURCE WHERE packageId IN (SELECT packageId FROM PACKAGE)",
}


def load_env():
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--sqlite", default=str(ROOT / "db" / "baza2.db"))
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--replace", action="store_true", help="obrisi postojece tablice u Postgresu prije prebacivanja")
    args = p.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    load_env()
    url = os.environ.get("NEON_DATABASE_URL") or os.environ.get("DATABASE_URL")
    if not url or not url.startswith(("postgres://", "postgresql")):
        sys.exit("Postgres URL nije postavljen: dodaj NEON_DATABASE_URL ili DATABASE_URL (postgresql://...) u .env.")
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]

    src = sqlite3.connect(args.sqlite)
    src.row_factory = sqlite3.Row
    src_tables = {r[0].upper() for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    missing = [t for t in TABLES if t not in src_tables]
    if missing:
        sys.exit(f"SQLite baza {args.sqlite} nema tablice {missing} - je li to puna baza s natuknicama i analizama?")

    print(f"Izvor: {args.sqlite}")
    rows = {}
    for t in TABLES:
        rows[t] = [dict(r) for r in src.execute(SKIP_ORPHANS.get(t, f"SELECT * FROM {t}"))]
        total = src.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
        skipped = total - len(rows[t])
        print(f"  {t:15} {len(rows[t]):6} redaka" + (f"  (preskaceno {skipped} bez paketa)" if skipped else ""))

    engine = create_engine(url, future=True)
    existing = {n.upper() for n in inspect(engine).get_table_names()}
    clash = [t for t in TABLES if t in existing]
    host = engine.url.host
    print(f"Cilj: Postgres na {host} | postojece tablice: {sorted(existing) or 'nema'}")
    if clash and not args.replace:
        with engine.connect() as c:
            for t in clash:
                print(f"  postoji {t}: {c.execute(text(f'SELECT COUNT(*) FROM {t}')).scalar()} redaka")
        sys.exit("Ciljne tablice vec postoje. Pokreni s --replace ako ih zelis obrisati i napuniti iznova.")
    if args.dry_run:
        print("Dry-run: nista nije zapisano.")
        return

    with engine.begin() as c:
        if clash:
            for t in reversed(TABLES):
                c.execute(text(f"DROP TABLE IF EXISTS {t} CASCADE"))
            print("Obrisane postojece tablice.")
        for stmt in SCHEMA.split(";"):
            if stmt.strip():
                c.execute(text(stmt))
        for t in TABLES:
            data = rows[t]
            if not data:
                continue
            if t == "ANALYSIS":  # samoreferencirajuci kljucevi: prvo bez veza, zatim veze
                links = [{"a": r["analysisId"], "p": r["idPrev"], "n": r["idNext"]} for r in data]
                data = [{**r, "idPrev": None, "idNext": None} for r in data]
            cols = list(data[0].keys())
            sql = text(f"INSERT INTO {t} ({', '.join(cols)}) VALUES ({', '.join(':' + k for k in cols)})")
            for i in range(0, len(data), 500):
                c.execute(sql, data[i:i + 500])
            if t == "ANALYSIS":
                c.execute(text("UPDATE ANALYSIS SET idPrev = :p, idNext = :n WHERE analysisId = :a"),
                          [l for l in links if l["p"] is not None or l["n"] is not None] or [{"a": -1, "p": None, "n": None}])
            print(f"  prebaceno {t}: {len(data)}")

    with engine.connect() as c:
        bad = [(t, len(rows[t]), c.execute(text(f"SELECT COUNT(*) FROM {t}")).scalar()) for t in TABLES]
    diff = [b for b in bad if b[1] != b[2]]
    print("Provjera broja redaka: " + ("SVE ODGOVARA" if not diff else f"RAZLIKE {diff}"))


if __name__ == "__main__":
    main()
