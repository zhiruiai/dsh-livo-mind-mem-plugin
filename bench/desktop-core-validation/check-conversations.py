"""Recompute the fixed Chinese conversation checks without invoking a model."""
import json
from pathlib import Path
import re
import runpy
from repack import PACKAGES

HERE = Path(__file__).resolve().parent
SCENARIOS = runpy.run_path(str(HERE / "owner-correction.py"))["SCENARIOS"]


def load(name):
    return json.loads((HERE / (name + ".json")).read_bytes())


def inspect(rc, scenario, cli):
    suffix = f"-rc{cli}" if scenario == "linked" else ""
    record = load(f"rc{rc}-{scenario}{suffix}")
    assert record["reader"] == "qwen-1.5b" and record["cli"] == f"0.2.2-rc.{cli}"
    assert record["packageSha256"] == PACKAGES[str(rc)][1]
    answers = []
    erasures = 0
    for (prompt, pattern), row in zip(SCENARIOS[scenario](), record["rows"], strict=True):
        assert row["input"] == prompt and row["exitCode"] == 0
        if pattern is None:
            assert row["passed"] and re.fullmatch("[0-9a-f]{64}", row["acknowledgementSha256"])
            continue
        assert pattern == row["expectedPattern"]
        passed = bool(re.fullmatch(pattern, row["actual"]))
        assert row["passed"] == passed
        if prompt.startswith("/mindmem "):
            assert passed
            erasures += 1
        else:
            assert isinstance(row["injected"], list)
            answers.append(passed)
    print(f"rc{rc} DSH rc.{cli} {scenario}: {sum(answers)}/{len(answers)}, {erasures} erasures")


def check_matrix(rc):
    report = load(f"rc{rc}-matrix")
    assert report["sha256"] == PACKAGES[str(rc)][1]
    assert report["behaviorReader"] == "qwen-1.5b"
    steps = {"chinese": 9, "followups": 20, "notebook": 9, "contacts": 14}
    expected = {(f"0.2.2-rc.{v}", key) for v in [1, 5] for key in [*steps, "headless", "web"]}
    for result in report["matrix"]:
        name = result["test"]
        expected.remove((result["cli"], name))
        assert result["ok"] and result["exitCode"] == 0
        if name in steps:
            assert result["passed"] == result["expected"] == len(result["turns"]) == steps[name]
        else:
            assert result["assertions"]
    assert not expected
    print(f"rc{rc}: 12 host checks, {2 * sum(steps.values())} scripted turns")


if __name__ == "__main__":
    for version in [25, 26]:
        inspect(version, "usage", 5)
    for version in [27, 28]:
        for cli in [1, 5]:
            inspect(version, "linked", cli)
    for version in [26, 27, 28]:
        check_matrix(version)
