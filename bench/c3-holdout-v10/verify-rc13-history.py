"""Reproduce RC13 vs RC12 on the same 672 scenes and package-level controls.

Run the RC12 replay first (HISTORICAL.md), then pass the RC13 and RC12 archives,
in that order. Start the local BGE and Qwen services used by the frozen drivers.
"""
import json
import runpy
import sys
from pathlib import Path


SUITE = Path(__file__).resolve().parent
ROOT = SUITE.parents[1]
WORK = ROOT / "dist/rc13-historical"
BASE = runpy.run_path(str(SUITE / "verify-history.py"))
CONTROLS = runpy.run_path(str(SUITE.parent / "c3-holdout-v9/historical-regressions.py"))
read, sha = BASE["read"], BASE["sha"]
DIGEST = {
    "rc13": "79c380340d1ae65c265c7882a264888530d648e9cc74fb96e561fc6f0adbcabc",
    "rc12": "e0be6bf2e00f3dac688b3927c05333fac8b9aa4f329b59b90bc315c68e407443",
}


def handwritten(probe, expected):
    systems = {}
    for system in DIGEST:
        target = WORK / f"{system}-{probe.stem}.json"
        CONTROLS["run"](target.with_suffix(".log"), probe, WORK / (system + "-unpacked/package"), target)
        rows = read(target)
        assert len({r["id"] for r in rows}) == len(rows) == expected
        systems[system] = {category: {
            "correct":sum(r["category"] == category and r["ok"] for r in rows),
            "n":sum(r["category"] == category for r in rows),
        } for category in sorted({r["category"] for r in rows})}
        systems[system]["failed_probes"] = [r["id"] for r in rows if not r["ok"]]
        systems[system]["results_sha256"] = sha(target)
    return {"probe_sha256":sha(probe), "systems":systems}


def main():
    archives = dict(zip(DIGEST, (Path(arg).resolve() for arg in sys.argv[1:]), strict=True))
    assert all(sha(p) == DIGEST[s] for s, p in archives.items())
    previous = read(SUITE / "rc12-history.json")
    assert previous["rc12_sha256"] == DIGEST["rc12"]
    original = read(SUITE / "regressions.json")
    assert previous["rc11_report_sha256"] == sha(SUITE / "regressions.json")
    rounds = []
    for source, old in zip(original["rounds"], previous["rounds"], strict=True):
        assert source["round"] == old["round"] and source["protocol_sha256"] == old["protocol_sha256"]
        source["outputs"]["rc12"] = {k:old[k] for k in ("contexts_sha256", "predictions_sha256")}
        source["correct"]["rc12"] = old["rc12_correct"]
        rounds.append(BASE["replay"](source, archives["rc13"], DIGEST["rc13"], DIGEST["rc12"], "rc13", "rc12"))
    assert [r["round"] for r in rounds] == list(range(4, 10))
    standard, speaker = CONTROLS["control_suites"](WORK, archives, DIGEST, tuple(archives))
    keys = ("n", "identical_source_id_lists", "identical_contexts", "identical_all_retrieval_fields",
            "identical_same_case_reader_request", "identical_predictions", "rc13_correct", "rc12_correct",
            "mem0_raw_correct", "newly_evaluated_unique_reader_requests")
    total = {k:sum(r[k] for r in rounds) for k in keys}
    assert total["n"] == 672
    report = {
        "scope": "Previously released C3-D rounds 4–9; 672 historical questions.",
        "method": "Fresh RC13 storage and retrieval compared with sealed RC12 outputs. Identical "
                  "reader request hashes reuse the original prediction; changed requests use "
                  "the same local Qwen. Both plugin archives rerun the 48 standard restart/erasure "
                  "controls, the 26 speaker checks, 27 handwritten follow-ups and 12 topic-switch probes.",
        "archives_sha256": DIGEST, "rc12_reference_report_sha256": sha(SUITE / "rc12-history.json"),
        "rounds": rounds, "pooled": total, "standard_controls": standard, "speaker_controls": speaker,
        "handwritten_followups": handwritten(SUITE / "followup-controls.mjs", 27),
        "topic_switch_controls": handwritten(SUITE / "topic-switch-controls.mjs", 12),
    }
    (SUITE / "rc13-history.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")
    print(total, flush=True)


if __name__ == "__main__":
    main()
