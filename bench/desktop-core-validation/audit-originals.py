"""Audit the eight existing round-ten DSH scenes using a saved host-reader journal.

Call after running host-reader.mjs --round10. Pass the host score JSON and a new
output JSON path. The journal directory is derived exactly as in the host runner.
The declared witnesses are zero-based input-turn indices, not model output labels.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile


# Each tuple is one sufficient set of original source turns (exact quotations).
# This audits source coverage, not the quality of a paraphrase or a reader's reasoning.
WITNESSES = {
    "56-102/0": [(0,)],
    "47-177/0": [(1,)],
    "56-10/0": [(1,)],
    "m16-3/0": [(0,), (7,)],
    "47-294/0": [(0, 1)],
    "34-198/0": [(3,)],
    "m22-24/2": [(5,)],
    "54-302/0": [(2,)],
}


def load(path):
    return json.loads(path.read_text(encoding="utf8"))


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def transcript(arm, world, stage):
    stdout = load(world / (stage + ".json"))["stdout"]
    session = next(e["sessionId"] for line in stdout.splitlines()
                   if (e := json.loads(line))["type"] == "session")
    path, = (arm / "logs").glob("*/" + session + "/session*.jsonl")
    return [json.loads(line) for line in path.read_text(encoding="utf8").splitlines()]


def audit(score_path):
    scores = load(score_path)
    journal_key = digest(str(score_path.resolve()) + scores["packageSha256"])[:20]
    journal = Path(tempfile.gettempdir()) / ("mindmem-c3-journal-" + journal_key)
    arm = journal / "candidate"
    identity = load(journal / "identity.json")
    assert identity["expectedPackage"] == scores["packageSha256"]
    root = Path(__file__).resolve().parents[1] / "c3-holdout-v10"
    source_file = root / "blind.json"
    assert hashlib.sha256(source_file.read_bytes()).hexdigest() == identity["questions"]
    examples = {r["id"]: r for r in load(source_file)}
    answers = {r["id"]: r for r in scores["rows"] if r["arm"] == "candidate"}
    assert set(answers) == set(identity["ids"]) == set(WITNESSES)
    db = (arm / "profiles/headless/mind-mem/memory.sqlite").resolve()
    rows = []
    with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True) as conn:
        for index, scene in enumerate(identity["ids"]):
            world = arm / ("world-" + str(index))
            texts = examples[scene]["text"]
            saved = []
            for turn, text in enumerate(texts):
                logs = transcript(arm, world, "input-" + str(turn))
                original, = [e["data"] for e in logs if e["type"] == "user/message"
                             and e["data"].get("source", {}).get("kind") == "user"]
                assert any(b.get("text") == text for b in original["content"])
                if conn.execute("SELECT 1 FROM mem_observations WHERE id=? AND quote=?",
                                (original["id"], text.strip())).fetchone():
                    saved.append(turn)
            read_log = transcript(arm, world, "reader")
            context = "\n".join(b["text"] for e in read_log if e["type"] == "user/message"
                                and e["data"].get("source", {}).get("kind") == "dsh-mind-mem-plugin"
                                for b in e["data"]["content"] if b["type"] == "text")
            assert digest(context) == answers[scene]["contextSha256"]
            quoted = [t for t, text in enumerate(texts) if text in context]
            covered = any(set(witness) <= set(quoted) for witness in WITNESSES[scene])
            rows.append(dict(id=scene, inputTurns=len(texts), savedTurns=saved,
                             quotedTurns=quoted, sufficientOriginalQuoted=covered,
                             correct=answers[scene]["correct"]))
    return dict(packageSha256=scores["packageSha256"], reader=scores["reader"],
                measure="Full source turn coverage using the declared witness sets", rows=rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host_scores", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = audit(args.host_scores)
    with args.output.open("x", encoding="utf8", newline="\n") as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
