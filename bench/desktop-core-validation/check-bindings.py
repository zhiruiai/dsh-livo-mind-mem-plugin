"""Check the saved DSH answers against a single fixed set of regression steps."""
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import re

from repack import PACKAGES

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("owner", HERE / "owner-correction.py")
owner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(owner)


def check(arm):
    report = json.loads((HERE / f"{arm}-bindings.json").read_bytes())
    assert report["cli"] == "0.2.2-rc.5" and report["reader"] == "qwen-1.5b"
    plugin = arm.startswith("rc")
    if plugin:
        assert report["packageSha256"] == PACKAGES[arm[2:]][1]
    else:
        assert report["version"] == "3.3.1"
        assert report["infer"] == (arm == "mem0-native")
        fixture = (HERE / "rc23-bindings.json").read_bytes()
        assert report["fixtureSha256"] == sha256(fixture).hexdigest()
    results = []
    for (question, expected), row in zip(owner.bindings_steps(), report["rows"], strict=True):
        assert row["input"] == question
        if plugin:
            assert row["exitCode"] == 0
        if expected is None:
            if plugin:
                assert row["passed"] and row["acknowledgementChars"] >= 0
            else:
                assert row["operations"] >= 0
            continue
        if question == "/mindmem forget all":
            if plugin:
                assert re.fullmatch(expected, row["actual"]) and row["passed"]
            else:
                assert row["operation"] == "deleteAll"
            continue
        assert row["expectedPattern"] == expected
        assert isinstance(row["injected"], list)
        passed = bool(re.fullmatch(expected, row["actual"]))
        assert row["passed"] == passed
        results.append(passed)
    assert not report["rows"][-1]["injected"]
    if not plugin:
        assert report["correct"] == sum(results) and report["total"] == len(results)
    print(f"{arm}: {sum(results)}/{len(results)}")


if __name__ == "__main__":
    for label in ("rc22", "rc23", "rc24", "rc25", "mem0-native", "mem0-raw"):
        check(label)
