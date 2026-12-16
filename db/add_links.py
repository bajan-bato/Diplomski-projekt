"""Jednokratno: dodaje prave linkove na stranice portala u bazu.

- SUGGESTION.url (novi stupac): https://data.gov.hr/{suggestions|suggestionsedit|suggestionsfix}/{id}/{naslov}
  ID u bazi je id + userId * 1000, pa se prijedlog na portalu pronalazi po toj formuli (i naslovu,
  ako formula da vise kandidata), a tip prijedloga odreduje pocetak putanje.
- PACKAGE.url: umjesto API poziva (package_show) link na stranicu skupa podataka
  https://data.gov.hr/ckan/hr/dataset/{name}; svaki novi link se provjeri (HTTP 200).

Radi nad bazom iz DATABASE_URL (Neon) ili lokalnim SQLiteom, kao i pipeline.
Pokretanje (iz korijena repoa):
  python db/add_links.py --dry-run     # samo ispise sto bi promijenio
  python db/add_links.py               # upise u bazu
"""
import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "db"))

from sqlalchemy import inspect  # noqa: E402

from pipeline import db  # noqa: E402
from populatae_db import package_url, suggestion_url  # noqa: E402

UA = {"User-Agent": "datacheck-links/1.0"}


def get_json(url):
    req = urllib.request.Request(url, headers=UA)
    return json.loads(urllib.request.urlopen(req, timeout=120).read())


def link_ok(url):
    try:
        req = urllib.request.Request(url, headers=UA)
        return urllib.request.urlopen(req, timeout=60).status == 200
    except urllib.error.HTTPError:
        return False
    except Exception:
        return False


def ensure_column():
    cols = {c["name"].lower() for c in inspect(db.engine()).get_columns("suggestion")}
    if "url" not in cols:
        with db.transaction() as conn:
            db.execute(conn, "ALTER TABLE SUGGESTION ADD COLUMN url VARCHAR(1000)")
        print("  + SUGGESTION.url")


def suggestion_links():
    portal = get_json("https://data.gov.hr/Suggestions/selectAllRow")["root"]
    by_key = defaultdict(list)
    for a in portal:
        by_key[int(a["suggestionId"]) + int(a["userId"]) * 1000].append(a)

    out, missing, ambiguous = {}, [], []
    for s in db.rows("SELECT suggestionId AS id, title AS title, packageId AS pkg FROM SUGGESTION"):
        cands = by_key.get(s["id"], [])
        if len(cands) > 1:   # ista formula za vise tipova prijedloga -> odluci po naslovu i skupu podataka
            cands = [a for a in cands if a["title"] == s["title"] and a["datasetId"] == s["pkg"]]
        if not cands:
            missing.append(s["id"])
        elif len(cands) > 1:
            ambiguous.append(s["id"])
        else:
            out[s["id"]] = suggestion_url(cands[0])
    return out, missing, ambiguous


def package_links():
    out, failed = {}, []
    pkgs = db.rows("SELECT packageId AS id FROM PACKAGE ORDER BY packageId")
    for n, p in enumerate(pkgs, 1):
        try:
            name = get_json(f"https://data.gov.hr/ckan/api/3/action/package_show?id={p['id']}")["result"]["name"]
            url = package_url(name)
            if link_ok(url):
                out[p["id"]] = url
            else:
                failed.append((p["id"], f"link ne radi: {url}"))
        except Exception as e:
            failed.append((p["id"], str(e)[:100]))
        if n % 50 == 0:
            print(f"  paketi {n}/{len(pkgs)}")
        time.sleep(0.1)
    return out, failed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    print("Prijedlozi...")
    s_links, missing, ambiguous = suggestion_links()
    print(f"  link za {len(s_links)} prijedloga; nema ih na portalu: {len(missing)}; dvoznacnih: {len(ambiguous)}")
    for sid, url in list(s_links.items())[:3]:
        print(f"    {sid} -> {url}")

    print("Paketi (dohvat naziva i provjera linka)...")
    p_links, failed = package_links()
    print(f"  ispravan link za {len(p_links)} paketa; neuspjelo: {len(failed)}")
    for pid, err in failed[:10]:
        print(f"    ! {pid}: {err}")
    for pid, url in list(p_links.items())[:3]:
        print(f"    {pid} -> {url}")

    if args.dry_run:
        print("DRY RUN - nista nije upisano.")
        return
    ensure_column()
    with db.transaction() as conn:
        for sid, url in s_links.items():
            db.execute(conn, "UPDATE SUGGESTION SET url = :u WHERE suggestionId = :i", u=url, i=sid)
        for pid, url in p_links.items():
            db.execute(conn, "UPDATE PACKAGE SET url = :u WHERE packageId = :i", u=url, i=pid)
    print(f"Upisano: {len(s_links)} linkova prijedloga, {len(p_links)} linkova paketa.")


if __name__ == "__main__":
    main()
