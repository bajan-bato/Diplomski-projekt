import sqlite3
import urllib.parse
import urllib.request
import json
from datetime import datetime

DB_PATH = 'baza2.db'


def fetch(url):
    try:
        resp = urllib.request.urlopen(url, timeout=60)
    except Exception:
        return {}

    return json.loads(resp.read())


# Stranica prijedloga na portalu ovisi o tipu prijedloga (svaki tip ima svoj brojac ID-jeva)
SUGGESTION_PATHS = {'new': 'suggestions', 'edit': 'suggestionsedit', 'fix': 'suggestionsfix'}


def suggestion_url(d):
    """Link na stranicu prijedloga, kao na portalu: /suggestionsfix/215/Naslov%20prijedloga"""
    path = SUGGESTION_PATHS.get(d.get('type'))
    if not path:
        return None
    # isto kao JavaScript encodeURIComponent koji koristi portal
    title = urllib.parse.quote(d['title'] or '', safe="!'()*-._~")
    return f"https://data.gov.hr/{path}/{int(d['suggestionId'])}/{title}"


def package_url(name):
    """Link na stranicu skupa podataka (ne na API poziv)."""
    return f"https://data.gov.hr/ckan/hr/dataset/{name}"


def package_publisher(data):
    """Izdavac skupa podataka: naziv organizacije na CKAN-u (npr. "Grad Zagreb")."""
    return ((data.get('organization') or {}).get('title') or '').strip() or None


def get_suggestions():
    data = fetch('https://data.gov.hr/Suggestions/selectAllRow').get('root', [])
    ret = []
    for d in data:
        if not d.get('datasetId') or not (d.get('description') or '').strip():
            continue
        ret.append({
            # suggestionId na portalu ne ide preko 999 i ponavlja se, pa se kombinira s userId
            'suggestionId'  :   int(d['suggestionId']) + int(d['userId']) * 1000,
            'text'          :   d['description'],
            'title'         :   d['title'],
            'datetime'      :   d['dateTime'],
            'packageId'     :   d['datasetId'],
            'url'           :   suggestion_url(d),
        })
    return ret


def resource_name(r):
    # Neki resursi nemaju 'name', ali gotovo uvijek imaju 'description'
    return (r.get('name') or r.get('description') or '').strip() or None


def get_packages_and_resources(ids):
    packages    = []
    resources   = []
    for id in ids:
        if not id:
            continue
        print(f"Trying out {id}")
        data = fetch(f'https://data.gov.hr/ckan/api/3/action/package_show?id={id}')
        if not data or not data.get('result'):
            continue
        data = data['result']
        packages.append({
            'packageId'     :   data['id'],
            'title'         :   data['title'],
            'description'   :   data['notes'] or '',
            'url'           :   package_url(data['name']),
            'publisher'     :   package_publisher(data),
        })
        for r in data['resources']:
            if not r:
                continue
            resources.append({
                'resourceId'    :   r['id'],
                'format'        :   r['format'] or '',
                'url'           :   r['url'] or '',
                'packageId'     :   r['package_id'],
                'name'          :   resource_name(r),
            })
    return packages, resources


def clean_suggestions(s):
    best = {}
    for item in s:
        key = (item['text'], item['title'], item['packageId'])
        dt = datetime.strptime(item['datetime'], "%Y-%m-%d %H:%M:%S")
        if key not in best or dt > best[key][0]:
            best[key] = (dt, item)
    return [item for _, item in best.values()]


if __name__ == '__main__':
    suggestions = clean_suggestions(get_suggestions())
    packages, resources = get_packages_and_resources(set(s['packageId'] for s in suggestions))

    print(f"Valid suggestions: {len(suggestions)}")
    print(f"Unique packages: {len(packages)}")
    print(f"Unique resources: {len(resources)}")

    con = sqlite3.connect(DB_PATH)
    cur = con.cursor()

    for p in packages:
        # url i izdavac se osvjezavaju i za postojece pakete
        cur.execute("INSERT INTO PACKAGE(packageId, title, description, url, publisher) "
                    "VALUES (?, ?, ?, ?, ?) "
                    "ON CONFLICT(packageId) DO UPDATE SET url = excluded.url, publisher = excluded.publisher;",
                    (p['packageId'], p['title'], p['description'], p['url'], p['publisher']))

    for s in suggestions:
        cur.execute("INSERT INTO SUGGESTION(suggestionId, text, title, datetime, packageId, url) "
                    "VALUES (?, ?, ?, ?, ?, ?) "
                    "ON CONFLICT(suggestionId) DO UPDATE SET url = excluded.url;",
                    (s['suggestionId'], s['text'], s['title'], s['datetime'], s['packageId'], s['url']))

    for r in resources:
        # name se osvjezava i za postojece resurse
        cur.execute("INSERT INTO RESOURCE(resourceId, format, url, packageId, name) "
                    "VALUES (?, ?, ?, ?, ?) "
                    "ON CONFLICT(resourceId) DO UPDATE SET name = excluded.name;",
                    (r['resourceId'], r['format'], r['url'], r['packageId'], r['name']))

    con.commit()
    con.close()
