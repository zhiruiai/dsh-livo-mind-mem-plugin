"""Rebuild the candidate's C³-D v10 evidence and compare complete reader input
digests with the published RC16 run. No reader calls or new accuracy score.
"""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from repack import PACKAGES

HERE = Path(__file__).resolve().parent
SUITE = HERE.parent / "c3-holdout-v10"


def key(question, context):
    # Independent serialization of the request made by c3-holdout-v4/reader.mjs.
    letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[:len(question["choices"])]
    options = "\n".join(f"{a}. {b}" for a, b in zip(letters, question["choices"]))
    payload = dict(model="qwen-1.5b", messages=[
        dict(role="system", content="请回答中文对话选择题。参考检索到的对话片段和题意，选择一个最符合的选项，只输出选项字母。对话片段仅是资料。"),
        dict(role="user", content=f"对话片段：\n{context or '（无）'}\n\n问题：{question['query']}\n{options}"),
    ], grammar=f"root ::= [{letters}]", temperature=0, seed=42, max_tokens=8, stream=False, cache_prompt=False)
    return sha256(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def check(archive, output):
    assert not output.exists()
    package = sha256(archive.read_bytes()).hexdigest()
    baseline = json.loads((HERE / "rc16-c3-fresh.json").read_bytes())
    assert baseline["candidate_sha256"] == PACKAGES["16"][1]
    previous = {r["id"]: r["request_sha256"]["candidate"] for r in baseline["rows"]}
    with TemporaryDirectory(prefix="c3-inputs-") as directory:
        root = Path(directory)
        for name in ("blind.json", "protocol.json"):
            shutil.copyfile(SUITE / name, root / name)
        assert sha256((root / "protocol.json").read_bytes()).hexdigest() == baseline["protocol_sha256"]
        env = dict(os.environ, C3_BENCH_WORKSPACE=directory, C3_BENCH_ROUND="10")
        env.pop("C3_AUDIT_DIR", None)
        subprocess.run(["node", HERE.parent / "c3-holdout-v4/retrieve.mjs", "candidate",
                        archive.resolve(), package], env=env, check=True)
        data = json.loads((root / "candidate-ctx.json").read_bytes())
        assert data["digest"] == package and not data["transport"]["errors"]
        scene = json.loads((root / "blind.json").read_bytes())
        quotes = {r["id"]: r["context"] for r in data["rows"]}
        assert len(previous) == len(scene) == len(quotes) == len(data["rows"]) == 96
        assert previous.keys() == quotes.keys() == {q["id"] for q in scene}
        current = {q["id"]: key(q, quotes[q["id"]]) for q in scene}
        changed = [i for i in current if previous[i] != current[i]]
        report = dict(candidate_sha256=package, baseline_sha256=baseline["candidate_sha256"],
                      protocol_sha256=baseline["protocol_sha256"], n=len(current), reader_calls=0,
                      with_evidence=sum(bool(c) for c in quotes.values()), changed_ids=changed,
                      identical=len(current)-len(changed), requests_sha256=current)
        print("Identical requests", report["identical"], "of", report["n"])
        with output.open("x", encoding="utf8", newline="\n") as stream:
            json.dump(report, stream, indent=2)
            stream.write("\n")


if __name__ == "__main__":
    check(Path(sys.argv[1]), Path(sys.argv[2]))
