"""Prepare PerLTQA Chinese evidence retrieval without giving either arm gold labels."""
import argparse
import ast
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

root = Path(__file__).resolve().parent
cache = root.parents[1] / "dist" / "perlt35"
revision = "8d9e19868e239740ef701e603ec205cd581f221b"
url = f"https://raw.githubusercontent.com/Elvin-Yiming-Du/PerLTQA/{revision}/Dataset/zh/"
checksums = {
    "perltmem": "5869ee39e944cf835af5c163c5213723bd2d30c44eb6705271031a644ee0ab7b",
    "perltqa": "aa19a0623312b5ffe1153ee5d04e20e0d054ba27eccc4f35baa9710a6e8ca9bd",
}
labels = dict(zip(
    "Protagonist|Gender|Nickname|Title|Age|Occupation|Nationality|Physical Characteristics|Hobbies|Achievements|Ethnic Background|Education Background|Employer|Awards and Role Models|Awards|Role Models".split("|"),
    "姓名|性别|昵称|职称|年龄|职业|国籍|外貌特征|爱好|成就|族裔背景|教育背景|雇主|奖项和榜样|奖项|榜样".split("|"),
    strict=True,
))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load(name):
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / (name + ".json")
    if not path.exists():
        with urlopen(url + path.name, timeout=120) as response:
            path.write_bytes(response.read())
    data = path.read_bytes()
    assert digest(data) == checksums[name]
    return json.loads(data)


def save(name, data):
    payload = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()
    (root / name).write_bytes(payload)
    return digest(payload)


def lines(turns):
    if isinstance(turns, str):
        return turns
    assert isinstance(turns, list)
    return "\n".join(lines(part) for part in turns)


def dialogue(entry):
    return "\n".join(f"{time}\n{lines(turns)}" for time, turns in entry["contents"].items())


def order(name):
    return digest(("dsh-perltqa-semantic-v1|" + name).encode())


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("mode", choices=("mixed", "semantic"))
args = parser.parse_args()
if not __debug__:
    raise RuntimeError("Python assertions are required for data integrity checks")
mixed = args.mode == "mixed"
memories = load("perltmem")
qa = {name: questions for entry in load("perltqa") for name, questions in entry.items()}
ordered = sorted(qa, key=order)
assert len(ordered) == 32
scenes, gold, empty = [], {}, set()
for pos, name in enumerate(ordered):
    person = f"p{pos}"
    source, = [entry for entry in memories if entry["profile"]["Protagonist"] == name]
    facts = {k: f"我是{name}，我的{labels[k]}是{v}。" for k, v in source["profile"].items()}
    for key, rel in source["social_relationship"].items():
        assert key not in facts
        facts[key] = f"我是{name}，{rel['Supporting Characters']}是我的{rel['Relationship']}。{rel['Description']}"
    groups = {"profile": qa[name]["profile"]}
    for section in ("social_relationship", "events", "dialogues"):
        if section != "social_relationship":
            if not mixed:
                continue
            for key, entry in source[section].items():
                assert key not in facts
                facts[key] = entry["content"] if section == "events" else dialogue(entry)
        group = "social" if section == "social_relationship" else section
        groups[group] = [row for rows in qa[name][section].values() for row in rows]
    ids = {key: f"{person}-m{i}" for i, key in enumerate(facts)}
    empty.update(ids[k] for k, v in facts.items() if not v.strip())
    records = [{"id": ids[k], "text": v} for k, v in facts.items() if v.strip()]
    questions = []
    for group, rows in groups.items():
        for i, row in enumerate(rows):
            key = f"{person}#{group}-{i}"
            raw = row["Reference Memory"]
            ref, = ast.literal_eval(raw) if raw.startswith("[") else [raw]
            if ref not in ids and ref in ("Awards", "Role Models"):
                ref = "Awards and Role Models"
            gold[key] = [ids[ref]]
            questions.append({"key": key, "question": row["Question"]})
    scenes.append({"title": person, "records": records, "questions": questions})

protocol = {
    "url": url, "revision": revision, "language": "zh", "raw_sha256": checksums,
    "mode": args.mode, "people": len(scenes),
    "selection": "All 32 people with questions, ordered by SHA256(dsh-perltqa-semantic-v1|name).",
    "scope": ("One mixed profile, social, event and dialogue pool per person, no question type supplied."
              if mixed else "Profile and social only, same as the RC7 protocol expanded to all people."),
    "primary": "Official Reference Memory at rank one across all questions",
    "secondary": "Official Reference Memory within top two across all questions",
    "comparison": "Frozen RC35 and Mem0 OSS 3.3.1 raw, same Chinese BGE, paired by person.",
    "candidate_sha256": "c4bc990bd10aee9dceb4a703fa2933cab40d4117630a610d32daabdd39038ebd",
    "records": sum(len(s["records"]) for s in scenes), "questions": len(gold),
    "empty_sources": len(empty), "unanswerable": sum(ref in empty for ref, in gold.values()),
    "inputs_sha256": save("inputs.json", scenes), "gold_sha256": save("gold.json", gold),
}
assert len(gold) == (8593 if mixed else 1254)
assert protocol["unanswerable"] == (5 if mixed else 0)
expected = digest((root / f"{args.mode}.protocol.json").read_text(encoding="utf8").encode())
actual = save("protocol.json", protocol)
if actual != expected:
    raise ValueError(f"Protocol mismatch: {actual} != {expected}")
print("protocol", actual, "questions", len(gold), "records", protocol["records"])
