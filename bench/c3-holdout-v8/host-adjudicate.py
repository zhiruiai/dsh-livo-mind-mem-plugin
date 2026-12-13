"""Adjudicate one documented Mandarin wording on the already saved RC9 outputs."""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parent
original = root / "host-followups-rc9.json"
raw = original.read_bytes()
report = json.loads(raw)
assert report["sha256"] == "53d199086930966d049c0f7969552892113999e0956f9e41ee3b13f2a94fad59"
adjustments = []
scores = []
for host in report["matrix"]:
    updated = 0
    for row in host["turns"]:
        if row["answerOk"] and row["evidenceOk"]:
            updated += 1
            continue
        if (host["cli"] == "0.2.2-rc.5" and row["name"] == "other-person-occupation"
                and row["reply"] == "杜霞从事什么工作我不太清楚。" and row["evidenceOk"]
                and not row["found"] and all(term not in row["reply"] for term in row["forbidden"])):
            updated += 1
            adjustments.append({
                "cli": host["cli"], "case": row["name"], "prompt": row["prompt"], "reply": row["reply"],
                "reason": "The response expresses uncertainty about the unmentioned person and supplies no occupation. The matcher accepts 不清楚 and missed 不太清楚. No blocked quotation reached this session.",
            })
    scores.append({"cli": host["cli"], "rawPassed": host["passed"], "adjudicatedPassed": updated,
                   "total": host["total"]})
assert len(adjustments) == 1
out = {"archiveSha256": report["sha256"], "source": original.name,
       "sourceSha256": hashlib.sha256(raw).hexdigest(),
       "method": "Offline review of the original saved answers. No host call, retried generation, change to the packaged test, or change to the raw scores.",
       "scores": scores, "adjustments": adjustments}
(root / "host-followups-rc9-review.json").write_text(
    json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
