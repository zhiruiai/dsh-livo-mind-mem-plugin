"""Score official retrieval references with paired bootstrap over people."""
import argparse
import hashlib
import json
import random
from pathlib import Path

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("mode", choices=("mixed", "semantic"))
parser.add_argument("--workspace", type=Path, help="Score a separate run without overwriting this report.")
args = parser.parse_args()
mode = args.mode
raw = args.workspace or root.parents[1] / "dist" / "perlt35" / mode
root = args.workspace or root


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(path, expected=None):
    data = path.read_bytes()
    if expected and digest(data) != expected:
        raise ValueError(f"Wrong SHA256 for {path.name}")
    return json.loads(data)


def bootstrap(groups):
    rng = random.Random(20261212)
    estimates = []
    for _ in range(10000):
        draw = rng.choices(groups, k=len(groups))
        estimates.append(100 * sum(v for v, _ in draw) / sum(n for _, n in draw))
    estimates.sort()
    return [round(estimates[249], 3), round(estimates[9749], 3)]


def summarize(keys):
    result = {
        "questions": len(keys),
        "candidate_observed_reference": sum(gold[key][0] in observations for key in keys),
    }
    for k in (1, 2):
        grouped = {}
        hits = []
        for key in keys:
            one, two = [int(gold[key][0] in predictions[arm][key][:k]) for arm in ("candidate", "mem0")]
            hits.append((one, two))
            grouped.setdefault(key.partition("#")[0], []).append(one - two)
        groups = [(sum(values), len(values)) for values in grouped.values()]
        a, b = sum(x for x, y in hits), sum(y for x, y in hits)
        result[f"hit_at_{k}"] = {
            "candidate": a, "mem0": b,
            "candidate_only": hits.count((1, 0)), "mem0_only": hits.count((0, 1)),
            "delta_pp": round(100 * (a - b) / len(hits), 3),
            "ci95_person_bootstrap_pp": bootstrap(groups),
        }
    return result


if not __debug__:
    raise RuntimeError("Python assertions are required for the audit")
protocol_sha = digest((root / f"{mode}.protocol.json").read_text(encoding="utf8").encode())
protocol = read(root / "protocol.json", protocol_sha)
gold = read(root / "gold.json", protocol["gold_sha256"])
scenes = read(root / "inputs.json", protocol["inputs_sha256"])
assert protocol["mode"] == mode
assert len(scenes) == protocol["people"] and len(gold) == protocol["questions"]
sources = {s["title"]: {r["id"] for r in s["records"]} for s in scenes}
assert sum(map(len, sources.values())) == protocol["records"]
assert set(gold) == {q["key"] for s in scenes for q in s["questions"]}
assert all(len(refs) == 1 for refs in gold.values())
assert sum(refs[0] not in sources[key.partition("#")[0]] for key, refs in gold.items()) == protocol["unanswerable"]

predictions, arms, observations = {}, {}, set()
for arm, artifact in (("candidate", protocol["candidate_sha256"]), ("mem0", "mem0ai/oss@3.3.1")):
    data = read(raw / f"{arm}.json")
    assert data["arm"] == arm and data["hash"] == artifact and data["inputs"] == protocol["inputs_sha256"]
    transport = data["transport"]
    assert transport["requests"] > 1 and all(transport[k] == 0 for k in ("non2xx", "fetchErrors", "bodyErrors"))
    rows = {r["key"]: r["ids"] for r in data["rows"]}
    assert set(rows) == set(gold) and len(rows) == len(data["rows"])
    for key, ids in rows.items():
        assert len(ids) <= 2 and len(set(ids)) == len(ids)
        assert set(ids) <= sources[key.partition("#")[0]]
    stored = 0
    for scene, stats in zip(scenes, data["stats"], strict=True):
        ids = sources[scene["title"]]
        assert stats["scene"] == scene["title"] and stats["input"] == len(ids)
        if arm == "candidate":
            observed = set(stats["observationIds"])
            assert observed <= ids
            observations.update(observed)
            stored += len(observed)
        else:
            stored += stats["stored"]
    predictions[arm] = rows
    arms[arm] = {
        "artifact": artifact, "transport": transport, "stored": stored,
        "empty_returns": list(rows.values()).count([]),
        "rows_sha256": digest(json.dumps(data["rows"], separators=(",", ":")).encode()),
    }

sections = {}
for key in gold:
    sections.setdefault(key.partition("#")[2].partition("-")[0], []).append(key)
result = {
    "protocol_sha256": protocol_sha, "arms": arms, "overall": summarize(gold),
    "sections": {name: summarize(keys) for name, keys in sections.items()},
}
(root / f"{mode}.results.json").write_bytes((json.dumps(result, indent=2) + "\n").encode())
print(json.dumps(result, indent=2))
