"""With a run label audit local rankings. Without arguments recheck the public totals and intervals."""
from pathlib import Path
import json
import random
import sys
from hashlib import sha256

base = Path(__file__).resolve().parent


def read(file):
    return json.loads(file.read_bytes())


def lines(item):
    return item if isinstance(item, str) else "\n".join(map(lines, item))


def extract(folder):
    protocol = read(Path("bench/perltqa-rc35/mixed.protocol.json"))
    raw = Path("dist/perlt35/perltmem.json").read_bytes()
    assert sha256(raw).hexdigest() == protocol["raw_sha256"]["perltmem"]
    turns = {
        "\n".join(k + "\n" + lines(v) for k, v in item["contents"].items())
        for person in json.loads(raw) for item in person["dialogues"].values()
    }
    candidate = read(folder / "candidate.json")
    mem0 = read(folder / "mem0.json")
    scenes = read(folder / "inputs.json")
    gold = read(folder / "gold.json")
    prior = read(Path("docs/rc45-metrics.json"))["perltqa"]["auto"]
    report = read(folder / "summary.json")
    dialogues = {r["id"] for s in scenes for r in s["records"] if r["text"] in turns}
    observed = {r for s in candidate["stats"] for r in s["observationIds"]}
    assert len(dialogues) == 671
    groups = []
    pairs = iter(zip(candidate["rows"], mem0["rows"], strict=True))
    for scene in scenes:
        row = [len(scene["questions"])] + [0] * 6
        for question in scene["questions"]:
            a, b = next(pairs)
            assert a["key"] == b["key"] == question["key"]
            source, = gold[question["key"]]
            for k in [1, 2]:
                index = int(source in a["ids"][:k]) + 2 * int(source in b["ids"][:k])
                if index:
                    row[3 * (k - 1) + index] += 1
        groups.append(row)
    assert next(pairs, None) is None
    check = {
        "records": sum(len(s["records"]) for s in scenes),
        "people": len(scenes),
        "dialogue_sources": len(dialogues),
        "dialogue_sources_observed": len(observed & dialogues),
        "same_order_as_RC45": report["arms"]["candidate"]["rows_sha256"] == prior["arms"]["candidate"]["rows_sha256"],
        "columns": ["questions", "only_candidate_1", "only_mem0_1", "both_1", "only_candidate_2", "only_mem0_2", "both_2"],
        "people_counts": groups,
    }
    (folder / "audit.json").write_bytes((json.dumps(check, separators=(",", ":")) + "\n").encode())


def verify(folder):
    groups = read(folder / "audit.json")["people_counts"]
    results = read(folder / "summary.json")["overall"]
    assert len(groups) == 32 and sum(row[0] for row in groups) == results["questions"] == 8593
    for k, index in [(1, 1), (2, 4)]:
        section = results[f"hit_at_{k}"]
        assert all(min(row) >= 0 and sum(row[index:index+3]) <= row[0] for row in groups)
        won, lost, both = (sum(row[i] for row in groups) for i in range(index, index + 3))
        assert section["candidate_only"] == won and section["mem0_only"] == lost
        assert section["candidate"] == won + both and section["mem0"] == lost + both
        assert section["delta_pp"] == round(100 * (won - lost) / results["questions"], 3)
        rng = random.Random(20261212)
        estimates = []
        for _ in range(10000):
            sample = rng.choices(groups, k=len(groups))
            delta = sum(row[index] - row[index+1] for row in sample)
            estimates.append(100 * delta / sum(row[0] for row in sample))
        estimates.sort()
        assert section["ci95_person_bootstrap_pp"] == [round(estimates[i], 3) for i in [249, 9749]]
        print(f"Hit@{k}", section)


if not __debug__:
    raise RuntimeError("Run with Python assertions enabled")
if sys.argv[1:2] == ["--verify"]:
    base = Path(sys.argv[2])
elif len(sys.argv) > 1:
    base = base / sys.argv[1]
    extract(base)
verify(base)
