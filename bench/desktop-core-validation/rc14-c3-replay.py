"""Replay the published 96 C³-D v10 scenes with RC14 and the original reader.

Run after reproducing the RC13 artifacts per bench/c3-holdout-v10/README.md.
Requires local BGE on 19872 and Qwen on 19942. Pass the frozen RC14 archive.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
BENCH = HERE.parent
SUITE = BENCH / "c3-holdout-v10"
OLD = BENCH.parent / "dist/c3-rc13-v10-verify"
SHA13 = "79c380340d1ae65c265c7882a264888530d648e9cc74fb96e561fc6f0adbcabc"
SHA14 = "e468b28700f3d0628b67cf16ae9d5aff3c9b5ec45a4d8866f3d214a1952cc02f"
sys.path.insert(0, str(BENCH / "c3-holdout-v7"))
from paired import compare


def read(path):
    return json.loads(path.read_bytes())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def by_id(rows):
    result = {row["id"]: row for row in rows}
    assert len(result) == len(rows) == 96
    return result


def main(archive):
    assert sha(archive) == SHA14
    previous = read(SUITE / "rc13-verification.json")
    assert previous["candidate_sha256"] == SHA13
    receipt = by_id(previous["rows"])
    before = read(OLD / "candidate-ctx.json")
    assert before["digest"] == SHA13
    old_rows = by_id(before["rows"])
    old_predictions = by_id(read(OLD / "candidate-predictions.json"))
    assert all(row["key"] == receipt[i]["rc13_reader_sha256"]
               and row["finish"] == "stop" for i, row in old_predictions.items())

    with tempfile.TemporaryDirectory(prefix="c3-rc14-replay-") as directory:
        work = Path(directory)
        env = dict(os.environ, C3_BENCH_WORKSPACE=directory, C3_BENCH_ROUND="10")
        env.pop("C3_AUDIT_DIR", None)
        for name in ("blind.json", "gold.json", "protocol.json", "infer-manifest.json",
                     "mem0-ctx.json", "mem0-predictions.json"):
            shutil.copyfile(SUITE / name, work / name)
        for subdir in ("infer", "infer-full"):
            (work / subdir).mkdir()
            for name in ("rows.jsonl", "failed.jsonl", "predictions.json"):
                source = SUITE / subdir / name
                if source.exists():
                    shutil.copyfile(source, work / subdir / name)
        cache = work / "reader-cache.jsonl"
        cache.write_text("".join(json.dumps({k: row[k] for k in ("key", "prediction", "finish")})
                                 + "\n" for row in old_predictions.values()), encoding="utf8")
        subprocess.run(["node", BENCH / "c3-holdout-v4/retrieve.mjs", "candidate",
                        archive, SHA14], env=env, check=True)
        subprocess.run(["node", BENCH / "c3-holdout-v4/reader.mjs", "candidate"], env=env, check=True)
        subprocess.run([sys.executable, SUITE / "score-default.py", SHA14], env=env, check=True)
        after = read(work / "candidate-ctx.json")
        assert after["digest"] == SHA14 and not after["transport"]["errors"]
        cur = by_id(after["rows"])
        predictions = by_id(read(work / "candidate-predictions.json"))
        scores = read(work / "default96.json")
        control = by_id(read(OLD / "default96.json")["rows"])
        current = by_id(scores["rows"])
        seen = set(read(SUITE / "infer-manifest.json")["ids"][:8])
        rows = []
        for i, row in predictions.items():
            old_pred = old_predictions[i]
            same = row["key"] == old_pred["key"]
            assert same == (cur[i]["context"] == old_rows[i]["context"])
            if same:
                assert row == old_pred
            for arm in ("mem0", "infer_full"):
                assert current[i]["request_sha256"][arm] == control[i]["request_sha256"][arm]
                assert current[i]["correct"][arm] == control[i]["correct"][arm]
            rows.append(dict(id=i, receipt_already_public=i in seen, reused=same,
                             same_retrieval_row=cur[i] == old_rows[i],
                             previous_request=old_pred["key"], current_request=row["key"],
                             rc13_correct=control[i]["correct"]["candidate"],
                             rc14_correct=current[i]["correct"]["candidate"],
                             mem0_raw_correct=current[i]["correct"]["mem0"],
                             mem0_native_correct=current[i]["correct"]["infer_full"]))
        fresh = [r for r in rows if not r["reused"]]
        calls = len(cache.read_text(encoding="utf8").splitlines()) - len(old_predictions)
        assert calls == len(fresh) and len(seen) == 8

        def results(group):
            arms = ("rc13_correct", "rc14_correct", "mem0_raw_correct", "mem0_native_correct")
            return dict(n=len(group), correct={a: sum(r[a] for r in group) for a in arms},
                        paired_vs_rc14={a: compare([r["rc14_correct"] for r in group],
                                                  [r[a] for r in group]) for a in arms if a != "rc14_correct"})

        report = dict(protocol_sha256=sha(SUITE / "protocol.json"),
                      rc13_release_sha256=SHA13, rc14_archive_sha256=SHA14,
                      rc13_verification_sha256=sha(SUITE / "rc13-verification.json"),
                      task="Historical C³-D round 10, 96 previously evaluated cases. Package retrieval with "
                           "the same local BGE, at most two original citations and standalone local Qwen reader. "
                           "Reused only matching RC13 candidate request hashes. Mem0 OSS 3.3.1 baseline writes, "
                           "retrieval and predictions reused from the sealed original run.",
                      candidate_embedding_transport=after["transport"],
                      identical_retrieval_rows=sum(r["same_retrieval_row"] for r in rows),
                      identical_reader_requests=len(rows)-len(fresh), fresh_qwen_requests=calls,
                      all_public_96=results(rows),
                      excluding_eight_host_development_cases=results([r for r in rows if r["id"] not in seen]),
                      rows=rows)
        (HERE / "rc14-c3-results.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")
        print("C3-D:", report["all_public_96"]["correct"], "reader cache hits:", len(rows)-calls,
              "fresh local Qwen calls:", calls)


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
