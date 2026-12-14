"""Rebuild plugin evidence for the historical C³-D v10 scenes and reread all arms.

Requires the v10 inputs, two original Mem0 evidence sets and local BGE/Qwen.
Only byte-identical requests *within this run* share an answer.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

BENCH = Path(__file__).resolve().parents[1]
SUITE = BENCH / "c3-holdout-v10"
DRIVER = BENCH / "c3-holdout-v4"
sys.path.insert(0, str(BENCH / "c3-holdout-v7"))
from paired import compare


def load(path):
    return json.loads(path.read_bytes())


def run(archive, expected, output):
    assert not output.exists()
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == expected
    original = {r["id"]: r for r in load(SUITE / "default96.json")["rows"]}
    with tempfile.TemporaryDirectory(prefix="c3-fresh-") as directory:
        root = Path(directory)
        env = dict(os.environ, C3_BENCH_WORKSPACE=directory, C3_BENCH_ROUND="10")
        env.pop("C3_AUDIT_DIR", None)
        for name in ("protocol.json", "blind.json", "gold.json", "infer-manifest.json", "mem0-ctx.json"):
            shutil.copyfile(SUITE / name, root / name)
        for subdir in ("infer", "infer-full"):
            (root / subdir).mkdir()
            for name in ("rows.jsonl", "failed.jsonl"):
                src = SUITE / subdir / name
                if src.is_file():
                    shutil.copyfile(src, root / subdir / name)
        rows = [json.loads(line) for line in (root / "infer-full/rows.jsonl").read_bytes().splitlines()]
        assert len(rows) == len(original) == 96 and {r["id"] for r in rows} == original.keys()
        # Use the existing reader's third input slot for Mem0 infer:true.
        # score-default.py independently recomputes every request from its source.
        (root / "release-ctx.json").write_text(json.dumps({"rows": [
            {"id": r["id"], "context": r["context"]} for r in rows
        ]}), encoding="utf8")
        subprocess.run(["node", DRIVER / "retrieve.mjs", "candidate", archive.resolve(), expected],
                       env=env, check=True)
        assert not (root / "reader-cache.jsonl").exists()
        subprocess.run(["node", DRIVER / "reader.mjs", "candidate", "mem0", "release"],
                       env=env, check=True)
        shutil.copyfile(root / "release-predictions.json", root / "infer-full/predictions.json")
        subprocess.run([sys.executable, SUITE / "score-default.py", expected], env=env, check=True)
        report = load(root / "default96.json")
        for row in report["rows"]:
            for arm in ("infer_full", "mem0"):
                assert row["request_sha256"][arm] == original[row["id"]]["request_sha256"][arm]
        requests = {key for r in report["rows"] for key in r["request_sha256"].values()}
        calls = (root / "reader-cache.jsonl").read_bytes().splitlines()
        assert len(calls) == len(requests) and {json.loads(c)["key"] for c in calls} == requests
        seen = set(load(root / "infer-manifest.json")["ids"][:8])
        rest = [r["correct"] for r in report["rows"] if r["id"] not in seen]
        assert len(rest) == 88
        report["excluding_eight_host_development_cases"] = {
            "n": len(rest),
            "correct": {arm: sum(row[arm] for row in rest) for arm in report["correct"]},
            "paired_vs_candidate": {arm: compare([r["candidate"] for r in rest], [r[arm] for r in rest])
                                    for arm in ("mem0", "infer_full")},
        }
        report["source"] = {
            "suite": "Historical C³-D v10; standalone local reader, no DSH host",
            "candidate": "Fresh writes, retrieval and answers",
            "mem0": "Original raw evidence, fresh answers",
            "infer_full": "Original infer:true evidence and extraction audit, fresh answers",
            "candidate_embedding_transport": load(root / "candidate-ctx.json")["transport"],
            "prior_answers_reused": 0,
            "distinct_reader_requests": len(requests),
        }
        with output.open("x", encoding="utf8", newline="\n") as stream:
            json.dump(report, stream, indent=2)
            stream.write("\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("sha256")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run(args.archive, args.sha256, args.output)
