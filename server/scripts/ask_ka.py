"""Asks the Knowledge Assistant questions through the server, one fresh chat each, and prints sources, citation check and seconds.

    python3 server/scripts/ask_ka.py --server http://127.0.0.1:8030 --person p-alex "question" ...

Standard library only. Calls the real model if the agent runs on one, so it costs a little per question.
"""
import argparse
import json
import time
import urllib.request


def post(url, person, body):
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Authorization": f"Bearer {person}", "Content-Type": "application/json"})
    return urllib.request.urlopen(req, timeout=180)


def events(raw: str):
    out = []
    for block in raw.split("\n\n"):
        data = "".join(l[5:].strip() for l in block.splitlines() if l.startswith("data:"))
        if data:
            try:
                out.append(json.loads(data))
            except ValueError:
                pass
    return out


ap = argparse.ArgumentParser()
ap.add_argument("--server", default="http://127.0.0.1:8030")
ap.add_argument("--person", default="p-alex")
ap.add_argument("--out")
ap.add_argument("questions", nargs="+")
a = ap.parse_args()
records = []
for q in a.questions:
    session = json.load(post(f"{a.server}/api/v1/assistant/sessions", a.person, {"language": "en"}))
    t0 = time.monotonic()
    raw = post(f"{a.server}/api/v1/assistant/sessions/{session['id']}/turns", a.person, {"message": q}).read().decode()
    secs = time.monotonic() - t0
    ev = events(raw)
    msg = next((e for e in ev if e.get("type") in ("message", "no_source")), {})
    cites = msg.get("citations", [])
    rec = {"q": q, "seconds": round(secs, 1), "type": msg.get("type"), "text": msg.get("text") or msg.get("detail"), "unverified": msg.get("unverified"),
           "sources": [{"document": c.get("document_id"), "title": (c.get("title") or "")[:70], "quote": c.get("quote")} for c in cites],
           "kinds": [e.get("type") for e in ev if e.get("type") != "text_delta"]}
    records.append(rec)
    print(f"\n== {q}\n{rec['type']} in {rec['seconds']}s, unverified={rec['unverified']}, events={rec['kinds']}\n{rec['text']}")
    for s in rec["sources"]:
        print(f"  [{s['document']}] {s['title']} :: {(s['quote'] or '')[:140]}")
if a.out:
    json.dump(records, open(a.out, "w"), indent=1)
