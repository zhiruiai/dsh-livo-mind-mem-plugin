"""Recompute the RC11 sensitivity checks using only committed compact results.

Run python bench/c3-holdout-v10/sensitivity.py from a full Git checkout.
The eight exclusions are determined by the dated RC10 host publication.
"""
import csv
import hashlib
import json
import subprocess
import sys
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "c3-holdout-v7"))
from paired import compare


PROTOCOL_COMMIT = "d13d65b"
HOST_COMMIT = "0e5a2ff"
RUNTIME_COMMIT = "ebccb11"
HOST_PATH = "bench/c3-holdout-v10/host-rc10-sodu-extractor.json"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def read(name):
    return json.loads((HERE / name).read_bytes())


def summary(ids, excluded, candidate, baseline):
    assert len(ids) == len(set(ids))
    kept = [i for i in ids if i not in excluded]
    a, b = [candidate[i] for i in kept], [baseline[i] for i in kept]
    return dict(full_n=len(ids), excluded_n=len(ids) - len(kept), n=len(kept),
                candidate_correct=sum(a), baseline_correct=sum(b), paired=compare(a, b))


def main():
    for a, b in ((PROTOCOL_COMMIT, HOST_COMMIT), (HOST_COMMIT, RUNTIME_COMMIT)):
        git("merge-base", "--is-ancestor", a, b)
    published = git("show", HOST_COMMIT + ":" + HOST_PATH)
    assert sha(published) == "07fde0ca409f0d01726847cdd4ad101d20d0e249afd45ff343ea5af35e0692f4"
    host = json.loads(published)
    metrics = read("metrics.json")
    protocol = read("protocol.json")
    assert sha((HERE / "protocol.json").read_bytes()) == host["protocolSha256"] == metrics["protocol_sha256"]
    assert host["packageSha256"] == protocol["release_sha256"] == metrics["arms"]["release"]["archive_sha256"]
    infer_ids = read("infer-manifest.json")["ids"]
    excluded = set(infer_ids[:8])
    assert len(excluded) == 8 and len(host["rows"]) == 16
    for arm in ("candidate", "mem0"):
        assert {r["id"] for r in host["rows"] if r["arm"] == arm} == excluded

    with (HERE / "questions.csv").open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    gold = {r["原题号"]: r["标准选项"] for r in rows}
    assert len(gold) == len(rows) == 96
    letters = {sha(letter.encode()): letter for letter in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
    recoverable = {r["id"] for r in host["rows"] if r["correct"] and r["formatValid"]
                   and letters.get(r["responseHash"]) == gold[r["id"]]}
    raw = {arm: {r["原题号"]: r[arm] == r["标准选项"] for r in rows} for arm in ("candidate", "mem0")}
    assert {arm:sum(scores.values()) for arm, scores in raw.items()} == {
        arm:metrics["arms"][arm]["correct"] for arm in raw}
    out = dict(
        method="Post-hoc sensitivity check. Remove the eight scenes with published RC10 host results "
               "before the final RC11 runtime change. The preregistered estimates remain full-sample.",
        commits={key:git("rev-parse", sha_id).decode().strip() for key, sha_id in
                 (("protocol",PROTOCOL_COMMIT),("early_rc10_host_results",HOST_COMMIT),
                  ("last_rc11_runtime_before_package",RUNTIME_COMMIT))},
        candidate_sha256=metrics["arms"]["candidate"]["archive_sha256"],
        early_host_blob_sha256=sha(published), excluded_scenes=len(excluded),
        labels_directly_recoverable_from_published_answer_hash_and_correct=len(recoverable),
        local_raw=summary(list(gold), excluded, raw["candidate"], raw["mem0"]),
    )
    remote = read("remote-result.json")
    remote_ids = read("manifest.json")["ids"]
    assert remote["complete"] and remote["candidateSha256"] == out["candidate_sha256"]
    assert len(remote["rows"]) == len(set(remote_ids)) == 24
    assert {r["id"] for r in remote["rows"]} == set(remote_ids)
    rp = {arm:{r["id"]:r[arm] == gold[r["id"]] for r in remote["rows"]} for arm in raw}
    out["remote_raw"] = summary(remote_ids, excluded, rp["candidate"], rp["mem0"])
    extracted = read("infer/paired-rows.json")
    assert len(extracted) == len(set(infer_ids)) == 16 and {r["id"] for r in extracted} == set(infer_ids)
    assert all(r["candidate"] == raw["candidate"][r["id"]] for r in extracted)
    out["registered_local_infer"] = summary(
        infer_ids, excluded, raw["candidate"], {r["id"]:r["infer"] for r in extracted})
    if (HERE / "default96.json").exists():
        full = read("default96.json")
        assert full["candidate_sha256"] == out["candidate_sha256"] and full["n"] == 96
        assert len(full["rows"]) == 96 and {r["id"] for r in full["rows"]} == set(gold)
        assert all(r["correct"]["candidate"] == raw["candidate"][r["id"]] for r in full["rows"])
        out["supplemental_local_infer"] = summary(
            list(gold), excluded, raw["candidate"], {r["id"]:r["correct"]["infer_full"] for r in full["rows"]})
    (HERE / "sensitivity.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf8")
    for name, data in out.items():
        if isinstance(data, dict) and "n" in data:
            print(name, data["candidate_correct"], data["baseline_correct"], data["n"])


if __name__ == "__main__":
    main()
