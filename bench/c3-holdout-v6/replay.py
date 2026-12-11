"""Score a fixed new package on the previously evaluated v5 rows, preserving every original file."""
import csv
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parent
prior = root.parent / "c3-holdout-v5"
scripts = root.parent / "c3-holdout-v4"
archive, digest = Path(sys.argv[1]).resolve(), sys.argv[2]
assert hashlib.sha256(archive.read_bytes()).hexdigest() == digest
rc5 = "9ec5e62eb6a37d908568f38b79708d7dd6a2628dff518aaec311fd96008a4b59"

def read(file):
    return json.loads(file.read_bytes())

def candidate_request_hashes(folder):
    # The request hash covers the full evidence text, question, options and reader settings.
    with (folder / "audit.csv").open(encoding="utf-8-sig", newline="") as file:
        return {row["question_id"]:row["reader_request_sha256"]
                for row in csv.DictReader(file) if row["arm"]=="candidate"}

assert read(prior / "metrics.json")["arms"]["candidate"]["archive_sha256"] == rc5
with TemporaryDirectory() as directory:
    work = Path(directory)
    for pattern in ("protocol.json","blind.json","gold.json","reader-cache.jsonl","*-ctx.json","*-predictions.json"):
        for src in prior.glob(pattern):
            if not src.name.startswith("candidate-"):
                shutil.copy2(src, work / src.name)
    env = {**os.environ, "C3_BENCH_ROUND":"5", "C3_BENCH_WORKSPACE":str(work)}
    env.pop("C3_AUDIT_DIR", None)
    subprocess.run(["node", scripts / "retrieve.mjs", "candidate", archive, digest], env=env, check=True)
    subprocess.run(["node", scripts / "reader.mjs", "candidate"], env=env, check=True)
    subprocess.run([sys.executable, scripts / "score.py"], env=env, stdout=subprocess.DEVNULL, check=True)
    metrics = read(work / "metrics.json")
    before, after = candidate_request_hashes(prior), candidate_request_hashes(work)
    assert before.keys() == after.keys()
    gold = read(prior / "gold.json")
    answers = {row["id"]:row["prediction"] for row in read(work / "candidate-predictions.json")}
    infer = root.parent / "c3-mem0-infer-v5"
    infer_rows = read(infer / "paired-rows.json")
    replay = {
        "prior_archive":rc5,
        "replay_archive":digest,
        "round":"v5 (previously evaluated, not independent)",
        "changed_evidence":sum(after[k]!=before[k] for k in before),
        "arms":metrics["arms"],
        "paired_vs_candidate":metrics["paired_vs_candidate"],
        "inference_subset_n":len(infer_rows),
        "inference_subset_candidate":sum(answers[row["id"]]==gold[row["id"]] for row in infer_rows),
        "inference_subset_mem0":sum(row["infer"] for row in infer_rows),
    }
    (root / "v5-replay.json").write_text(json.dumps(replay,indent=2)+"\n",encoding="utf8")
    print("Previously evaluated v5 inputs", replay["changed_evidence"], "of", len(after),"changed")
