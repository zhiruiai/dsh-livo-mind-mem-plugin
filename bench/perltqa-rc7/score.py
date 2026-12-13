"""Score official evidence IDs. Keep all questions and resample entire people."""
import argparse
import hashlib
import json
from pathlib import Path
import random

root = Path(__file__).resolve().parent
protocol_sha = "169cb679e9690c405db7ef664dcf7bbbbf693afecc5197c5226dc2bacbe1bcf5"


def read(name, expected=None):
    raw = (root / name).read_bytes()
    assert expected is None or hashlib.sha256(raw).hexdigest() == expected
    return json.loads(raw)


def bootstrap(groups):
    rng = random.Random(20261212)
    values = [(sum(items), len(items)) for items in groups.values()]
    estimates = []
    for _ in range(10000):
        draw = rng.choices(values, k=len(values))
        estimates.append(100 * sum(v for v, _ in draw) / sum(n for _, n in draw))
    estimates.sort()
    return [round(estimates[249], 3), round(estimates[9749], 3)]


protocol = read("protocol.json", protocol_sha)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--candidate-file", default="candidate.json")
parser.add_argument("--candidate-sha", default=protocol["candidate_sha256"])
parser.add_argument("--output", default="results.json")
args = parser.parse_args()
gold = read("gold.json", protocol["gold_sha256"])
inputs = read("inputs.json", protocol["inputs_sha256"])
assert len(inputs) == 8 and len(gold) == protocol["questions"]
sources = {s["title"]: {r["id"] for r in s["records"]} for s in inputs}
report = {"protocol_sha256": protocol_sha, "people": len(inputs), "questions": len(gold),
          "arms": {}, "candidate_vs_mem0": {}, "rows": []}
for arm, artifact in (("candidate", args.candidate_sha), ("mem0", "mem0ai/oss@3.3.1")):
    predictions = read(args.candidate_file if arm == "candidate" else "mem0.json")
    assert predictions["hash"] == artifact and predictions["inputs"] == protocol["inputs_sha256"]
    transport = predictions["transport"]
    assert transport["requests"] > 1 and all(transport[k] == 0 for k in ("non2xx", "fetchErrors", "bodyErrors"))
    rows = {r["key"]: r["ids"] for r in predictions["rows"]}
    assert set(rows) == set(gold) and len(rows) == len(predictions["rows"])
    for key, ids in rows.items():
        assert len(ids) <= 2 and len(set(ids)) == len(ids)
        assert set(ids) <= sources[key.split("#")[0]]
    report["arms"][arm] = {"artifact": artifact, "transport": transport}
    for k in (1, 2):
        correct = {key: bool(set(rows[key][:k]) & set(refs)) for key, refs in gold.items()}
        report["arms"][arm][f"hit_at_{k}"] = sum(correct.values())
        if arm == "candidate":
            if k == 1:
                report["rows"] = [{"key": key} for key in gold]
        for row in report["rows"]:
            row[f"{arm}_{k}"] = correct[row["key"]]

for k in (1, 2):
    grouped = {}
    for row in report["rows"]:
        diff = int(row[f"candidate_{k}"]) - int(row[f"mem0_{k}"])
        grouped.setdefault(row["key"].split("#")[0], []).append(diff)
    values = [v for person in grouped.values() for v in person]
    report["candidate_vs_mem0"][f"hit_at_{k}"] = {
        "candidate_only": values.count(1), "mem0_only": values.count(-1),
        "delta_pp": round(100 * sum(values) / len(values), 3),
        "ci95_person_bootstrap_pp": bootstrap(grouped),
    }
(root / args.output).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
print(report["arms"], report["candidate_vs_mem0"])
