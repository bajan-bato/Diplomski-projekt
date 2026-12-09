"""Watcher: dnevna provjera jesu li se datoteke promijenile i ponovna analiza pogodenih natuknica.

Zasto vlastiti hash: na data.gov.hr jedan automatski korisnik svakih ~10 minuta ponovno uploada
iste datoteke, pa se CKAN last_modified/metadata_modified stalno mijenjaju iako je sadrzaj isti,
a CKAN hash je prazan kod vecine resursa. Zato:

  1. Gledamo samo pakete s "otvorenim" natuknicama: zadnji REVIEW ima status 0 ili 2,
     osim natuknica o metapodacima i nespecificnih natuknica (promjena datoteke ih ne rjesava).
  2. Za svaki resurs paketa slozimo "fingerprint" (CKAN last_modified/size/hash/url + HTTP
     ETag/Last-Modified/Content-Length). Ako je isti kao prosli put, datoteku ne preuzimamo.
  3. Inace datoteku preuzmemo i izracunamo sha256. Promjena = drugaciji sha256 od spremljenog,
     novi ili uklonjeni resurs u paketu, ili resurs koji je prije bio nedostupan, a sad nije.
     HTML stranice (npr. naslovnice portala) se ne racunaju: mijenjaju se kod svakog ucitavanja.
  4. Za natuknice pogodenih resursa (ISSUE_CHECK.targetResources, prazno = svi resursi paketa)
     pokrecemo postojeci analyzer -> nova ANALYSIS (povezana s prethodnom) + REVIEW zapisi.

Prvo pokretanje (prazan RESOURCE_STATE) samo zapise trenutno stanje, bez poziva LLM-a.
Paket se ponovno analizira svaki put kad se njegova datoteka promijeni (po potrebi se moze
postaviti WATCH_COOLDOWN_DAYS=N da se paket analizira najvise jednom u N dana). Novi hash promijenjenog paketa upisuje se
tek nakon sto je analiza paketa spremljena, pa promjena ne nestane ako se analiza prekine (limit troska).
Stanje je u tablici RESOURCE_STATE (koristi je samo pipeline, ne .NET).
"""
import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime

from . import config, db, resources

CKAN_PACKAGE_SHOW = "https://data.gov.hr/ckan/api/3/action/package_show?id="
REQUEST_PAUSE = 0.2          # pauza izmedu CKAN zahtjeva, da ne opterecujemo portal
COOLDOWN_DAYS = int(os.environ.get("WATCH_COOLDOWN_DAYS", "0"))  # 0 = analiziraj svaki put kad se promijeni
SKIP_CATEGORIES = {"metadata"}
SKIP_REASONS = ("[not_specific]", "[external_knowledge]")

CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS RESOURCE_STATE
(
  resourceId VARCHAR(100) NOT NULL,
  fingerprint TEXT,
  contentHash VARCHAR(64),
  checkedAt TIMESTAMP NOT NULL,
  changedAt TIMESTAMP,
  error TEXT,
  PRIMARY KEY (resourceId),
  FOREIGN KEY (resourceId) REFERENCES RESOURCE(resourceId)
)"""


def ensure_table() -> None:
    with db.transaction() as conn:
        db.execute(conn, CREATE_TABLE)


# ---------- sto pratimo ----------

def open_issues(package_ids: list[str] | None = None) -> dict[str, list[dict]]:
    """Natuknice ciji je zadnji status 0 ili 2, grupirane po paketu."""
    rows = db.rows(
        """SELECT i.issueId AS issue_id, s.packageId AS package_id, c.category AS category,
                  c.targetResources AS target_resources, r.status AS status, r.explanation AS explanation
           FROM ISSUE i
           JOIN SUGGESTION s ON s.suggestionId = i.suggestionId
           LEFT JOIN ISSUE_CHECK c ON c.issueId = i.issueId
           JOIN REVIEW r ON r.issueId = i.issueId
            AND r.analysisId = (SELECT MAX(r2.analysisId) FROM REVIEW r2 WHERE r2.issueId = i.issueId)
           WHERE r.status IN (0, 2)
           ORDER BY s.packageId, i.issueId""")
    out: dict[str, list[dict]] = {}
    for r in rows:
        if package_ids and r["package_id"] not in package_ids:
            continue
        if r["category"] in SKIP_CATEGORIES or (r["explanation"] or "").startswith(SKIP_REASONS):
            continue
        r["target_resources"] = json.loads(r["target_resources"] or "[]")
        out.setdefault(r["package_id"], []).append(r)
    return out


def load_state() -> dict[str, dict]:
    return {r["resource_id"]: r for r in db.rows(
        """SELECT rs.resourceId AS resource_id, rs.fingerprint AS fingerprint, rs.contentHash AS content_hash,
                  r.packageId AS package_id
           FROM RESOURCE_STATE rs JOIN RESOURCE r ON r.resourceId = rs.resourceId""")}


# ---------- CKAN i HTTP ----------

def _get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": resources.USER_AGENT})
    last = None
    for attempt in range(3):
        try:
            return json.loads(urllib.request.urlopen(req, timeout=60).read())["result"]
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise
            last = e
        except Exception as e:
            last = e
        time.sleep(2 * (attempt + 1))
    raise last


def http_head(url: str) -> dict:
    """ETag / Last-Modified / Content-Length bez preuzimanja datoteke ({} ako HEAD ne uspije)."""
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": resources.USER_AGENT})
        h = urllib.request.urlopen(req, timeout=30).headers
        return {"etag": h.get("ETag"), "last_modified": h.get("Last-Modified"), "length": h.get("Content-Length")}
    except Exception:
        return {}


def fingerprint(r: dict, head: dict) -> str:
    return json.dumps([r.get("last_modified"), r.get("size"), r.get("hash") or None, r.get("url"),
                       head.get("etag"), head.get("last_modified"), head.get("length")])


def resource_name(r: dict) -> str | None:
    name = (r.get("name") or r.get("description") or "").strip()
    return name[:500] or None


# ---------- provjera jednog paketa ----------

def last_analysis_dates() -> dict[str, datetime]:
    out = {}
    for r in db.rows("""SELECT s.packageId AS package_id, MAX(a.datetime) AS dt
                        FROM ANALYSIS a JOIN REVIEW r ON r.analysisId = a.analysisId
                        JOIN ISSUE i ON i.issueId = r.issueId JOIN SUGGESTION s ON s.suggestionId = i.suggestionId
                        GROUP BY s.packageId"""):
        dt = r["dt"]
        out[r["package_id"]] = dt if isinstance(dt, datetime) else datetime.fromisoformat(str(dt))
    return out


def check_package(pid: str, state: dict[str, dict], known_resources: set[str], dry_run: bool, log) -> dict:
    """Provjeri resurse paketa. Ne upisuje nista: upisi su u result['writes'] (izvrsava ih watch()).
    Vraca {'changed','added','removed': set, 'baseline': bool, 'downloads','errors': int, 'writes': list}."""
    result = {"changed": set(), "added": set(), "removed": set(), "baseline": False, "downloads": 0, "errors": 0}
    known = {rid for rid, s in state.items() if s["package_id"] == pid}
    result["baseline"] = not known
    try:
        pkg = _get_json(CKAN_PACKAGE_SHOW + pid)
    except Exception as e:
        log(f"    ! CKAN paket nije dostupan: {e}")
        result["errors"] += 1
        return result

    now = datetime.now().replace(microsecond=0)
    writes = []   # (sql, params) - upisujemo sve zajedno na kraju paketa
    seen = set()
    for r in pkg.get("resources", []):
        rid = r["id"]
        seen.add(rid)
        res = {"resource_id": rid, "url": r.get("url") or "", "format": r.get("format") or ""}
        cols = dict(r=rid, f=res["format"][:50], u=res["url"][:1000], n=resource_name(r))
        if rid in known_resources:
            writes.append(("UPDATE RESOURCE SET url = :u, format = :f, name = :n WHERE resourceId = :r", cols))
        else:
            writes.append(("INSERT INTO RESOURCE(resourceId, format, url, packageId, name) VALUES (:r, :f, :u, :p, :n)",
                           dict(cols, p=pid)))
            if not dry_run:
                known_resources.add(rid)

        head = http_head(res["url"]) if res["url"] else {}
        fp = fingerprint(r, head)
        old = state.get(rid)
        reliable_head = bool(head.get("etag") or head.get("last_modified"))
        if old and old["fingerprint"] == fp and old["content_hash"] and reliable_head:
            writes.append(("UPDATE RESOURCE_STATE SET checkedAt = :t WHERE resourceId = :r", dict(t=now, r=rid)))
            continue

        sha, err, data, meta = None, None, None, None
        try:
            data, meta = resources.fetch(res)
            sha = meta["sha256"]
            result["downloads"] += 1
        except resources.ResourceError as e:
            err = str(e)[:500]
            result["errors"] += 1

        if old is None:
            if known:                      # novi resurs u paketu koji vec pratimo
                result["added"].add(rid)
                log(f"    + novi resurs {rid} ({res['format']})")
            writes.append(("""INSERT INTO RESOURCE_STATE(resourceId, fingerprint, contentHash, checkedAt, changedAt, error)
                              VALUES (:r, :fp, :h, :t, NULL, :e)""", dict(r=rid, fp=fp, h=sha, t=now, e=err)))
            continue

        changed = bool(sha) and sha != old["content_hash"]
        if changed and resources.sniff(data) == "html":
            changed = False                # HTML stranica, ne podaci
        if changed:
            result["changed"].add(rid)
            what = "postao dostupan" if not old["content_hash"] else "sadrzaj promijenjen"
            log(f"    * {rid} ({res['format']}): {what}")
            if not dry_run:
                resources.save_to_cache(rid, data, meta)   # analyzer cita bas ovu verziju
        # ako preuzimanje nije uspjelo, zadrzavamo stari hash (nedostupnost nije promjena podataka)
        writes.append(("""UPDATE RESOURCE_STATE SET fingerprint = :fp, contentHash = COALESCE(:h, contentHash),
                          checkedAt = :t, changedAt = CASE WHEN :c = 1 THEN :t2 ELSE changedAt END, error = :e
                          WHERE resourceId = :r""", dict(r=rid, fp=fp, h=sha, t=now, t2=now, c=int(changed), e=err)))

    for rid in known - seen:
        result["removed"].add(rid)
        log(f"    - resurs {rid} vise nije u paketu")
        writes.append(("DELETE FROM RESOURCE_STATE WHERE resourceId = :r", dict(r=rid)))

    result["writes"] = writes
    return result


def commit(writes: list) -> None:
    with db.transaction() as conn:
        for sql, params in writes:
            db.execute(conn, sql, **params)


def affected_issues(issues: list[dict], res: dict) -> list[int]:
    """Natuknice na koje promjena utjece: ciljani resurs promijenjen/uklonjen, ili natuknica bez cilja
    (vrijedi za cijeli paket) uz bilo kakvu promjenu u paketu."""
    touched = res["changed"] | res["removed"]
    any_change = bool(touched or res["added"])
    out = []
    for it in issues:
        targets = set(it["target_resources"])
        if (targets and targets & touched) or (not targets and any_change):
            out.append(it["issue_id"])
    return out


# ---------- glavna funkcija ----------

def watch(package_ids: list[str] | None = None, limit: int | None = None, analyze: bool = True,
          dry_run: bool = False, max_cost: float | None = None, escalate: bool = True,
          ignore_cooldown: bool = False, log=print) -> dict:
    if not dry_run:
        ensure_table()
    try:
        state = load_state()
    except Exception:
        if not dry_run:
            raise
        state = {}                        # dry-run prije nego sto tablica postoji
    watched = open_issues(package_ids)
    known_resources = {r["resource_id"] for r in db.rows("SELECT resourceId AS resource_id FROM RESOURCE")}
    pids = sorted(watched)[:limit] if limit else sorted(watched)
    log(f"Watcher {datetime.now():%Y-%m-%d %H:%M} | {len(pids)} paketa s otvorenim natuknicama "
        f"({sum(len(watched[p]) for p in pids)} natuknica) | stanje za {len(state)} resursa"
        f"{' | DRY RUN' if dry_run else ''}")

    last = last_analysis_dates()
    now = datetime.now()
    to_analyze: dict[str, list[int]] = {}
    pending_writes: dict[str, list] = {}     # upisi paketa s promjenom, cekaju uspjesnu analizu
    totals = {"downloads": 0, "errors": 0, "baseline": 0, "changed": 0, "cooldown": 0}
    for n, pid in enumerate(pids, 1):
        has_state = any(s["package_id"] == pid for s in state.values())
        age = (now - last[pid]).days if pid in last else None
        if has_state and not ignore_cooldown and age is not None and age < COOLDOWN_DAYS:
            totals["cooldown"] += 1
            continue
        log(f"[{n}/{len(pids)}] {pid}")
        res = check_package(pid, state, known_resources, dry_run, log)
        totals["downloads"] += res["downloads"]
        totals["errors"] += res["errors"]
        issues = [] if res["baseline"] else affected_issues(watched[pid], res)
        if res["baseline"]:
            totals["baseline"] += 1
        if issues:
            totals["changed"] += 1
            to_analyze[pid] = issues
            log(f"    -> ponovna provjera natuknica: {issues}")
        if dry_run:
            pass
        elif issues and analyze:
            pending_writes[pid] = res["writes"]
        else:
            commit(res["writes"])
        time.sleep(REQUEST_PAUSE)

    n_issues = sum(len(v) for v in to_analyze.values())
    log(f"Gotovo: {totals['downloads']} preuzimanja, {totals['errors']} gresaka, "
        f"{totals['baseline']} paketa prvi put zapisano, {totals['cooldown']} preskoceno (analizirani u zadnjih "
        f"{COOLDOWN_DAYS} dana), {totals['changed']} paketa s promjenom ({n_issues} natuknica)")

    records = []
    if to_analyze and analyze and not dry_run:
        from . import analyzer
        records = analyzer.analyze(list(to_analyze), escalate=escalate, max_cost=max_cost, log=log,
                                   only_issues={i for v in to_analyze.values() for i in v})
        for r in records:
            commit(pending_writes.pop(r["package"]["package_id"], []))
        if pending_writes:
            log(f"Nije analizirano {len(pending_writes)} paketa s promjenom (limit troska ili prekid); "
                f"promjene ce se ponovno otkriti sljedeci put.")
    return {"to_analyze": to_analyze, "records": records, **totals}
