"""Convert a disjoint set of PerLTQA personal profiles to attributed memory records."""
import ast
import hashlib
import json
from pathlib import Path
from tempfile import gettempdir
from urllib.request import urlopen

root = Path(__file__).resolve().parent
cache = Path(gettempdir()) / "dsh-perltqa"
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
    cache.mkdir(exist_ok=True)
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


memories = load("perltmem")
qa = {name: questions for entry in load("perltqa") for name, questions in entry.items()}
order = lambda name: digest(("dsh-perltqa-semantic-v1|" + name).encode())
ordered = sorted(qa, key=order)
selected = ordered[24:32]
assert len(selected) == 8
scenes, gold = [], {}
for pos, name in enumerate(selected, 24):
    profile_questions = qa[name]
    relationships = profile_questions["social_relationship"]
    source, = [entry for entry in memories if entry["profile"]["Protagonist"] == name
               and relationships.keys() <= entry["social_relationship"].keys()]
    person = f"p{pos}"
    facts = {k: f"我是{name}，我的{labels[k]}是{v}。" for k, v in source["profile"].items()}
    for key, rel in source["social_relationship"].items():
        assert key not in facts
        facts[key] = f"我是{name}，{rel['Supporting Characters']}是我的{rel['Relationship']}。{rel['Description']}"
    ids = {key: f"{person}-m{i}" for i, key in enumerate(facts)}
    questions = []
    for group, rows in (("profile", profile_questions["profile"]),
                        ("social", [row for block in relationships.values() for row in block])):
        for i, row in enumerate(rows):
            key = f"{person}#{group}-{i}"
            raw = row["Reference Memory"]
            refs = ast.literal_eval(raw) if raw.startswith("[") else [raw]
            resolved = [ids[ref if ref in ids else "Awards and Role Models"]
                        for ref in refs if ref in ids or ref in ("Awards", "Role Models")]
            assert len(refs) == len(resolved) and resolved
            gold[key] = list(dict.fromkeys(resolved))
            questions.append({"key": key, "question": row["Question"]})
    scenes.append({"title": person, "records": [{"id": ids[k], "text": v} for k, v in facts.items()],
                   "questions": questions})

protocol = {"url": url, "revision": revision, "language": "zh", "raw_sha256": checksums,
            "selection": "Positions 25 through 32 by SHA256(dsh-perltqa-semantic-v1|name); first 24 excluded.",
            "scope": "All officially annotated profile and social-relationship questions, per person.",
            "primary": "Any official Reference Memory at rank one",
            "secondary": "Any official Reference Memory within top two",
            "comparison": "Frozen RC7 and Mem0 OSS 3.3.1 raw with the same Chinese BGE; paired by person.",
            "candidate_sha256": "1110670aa7e03726e34c0f94d12b56ac02984f6e0228517f4d8bd1e60d5aaf2a",
            "excluded_person_sha256": list(map(order, ordered[:24])), "selected_person_sha256": list(map(order, selected)),
            "records": sum(len(s["records"]) for s in scenes), "questions": len(gold),
            "inputs_sha256": save("inputs.json", scenes), "gold_sha256": save("gold.json", gold)}
print("protocol", save("protocol.json", protocol), "questions", len(gold), "records", protocol["records"])
