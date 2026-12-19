"""Run the unchanged Mem0 benchmark in eight isolated four-person batches."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parent
bench = root.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--check-semantic", action="store_true",
                    help="Check the grouped replay against a completed single-store semantic run.")
mode = "semantic" if parser.parse_args().check_semantic else "mixed"
out = bench.parent / "dist" / "perlt35" / mode
out.mkdir(parents=True, exist_ok=True)
work = Path(tempfile.mkdtemp(dir=out, prefix="mem0-"))
runner = bench / "cmrc-holdout-v3" / "run.mjs"
sdk = Path("node_modules/mem0ai/package.json")
# The existing runner checks ../node_modules relative to the input directory.
# Link the actual installed manifest. Module loading still resolves from bench.
(work / sdk).parent.mkdir(parents=True)
(work / sdk).hardlink_to(bench / sdk)
protocol = json.loads((root / f"{mode}.protocol.json").read_bytes())
inputs = (root / "inputs.json").read_bytes()
if sha256(inputs).hexdigest() != protocol["inputs_sha256"] or not __debug__:
    raise RuntimeError(f"Prepare {mode} inputs first and enable Python assertions")
scenes = json.loads(inputs)
assert len(scenes) == 32


def run(index):
    batch = scenes[index:index + 4]
    payload = json.dumps(batch, ensure_ascii=False).encode()
    digest = sha256(payload).hexdigest()
    keys = [q["key"] for scene in batch for q in scene["questions"]]
    sub = dict(protocol, inputs_sha256=digest, questions=len(keys), people=len(batch),
               records=sum(len(s["records"]) for s in batch))
    for attempt in range(1, 4):
        path = work / f"p{index}-{index + 3}-attempt{attempt}"
        path.mkdir()
        (path / "inputs.json").write_bytes(payload)
        (path / "protocol.json").write_bytes(json.dumps(sub).encode())
        env = dict(os.environ, BLIND_EVAL_DIR=str(path), BLIND_OUTPUT_DIR=str(path),
                   TEMP=str(path), TMP=str(path), TMPDIR=str(path))
        proc = subprocess.run(["node", runner, "mem0"], env=env, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT)
        (path / "run.log").write_bytes(proc.stdout)
        if proc.returncode:
            if attempt < 3 and b"Local embedding transport failed" in proc.stdout:
                print("Transport error, retrying entire batch", index, flush=True)
                continue
            raise RuntimeError(f"Batch failed, see {path / 'run.log'}")
        data = json.loads((path / "mem0.json").read_bytes())
        assert data["arm"] == "mem0" and data["hash"] == "mem0ai/oss@3.3.1"
        assert data["inputs"] == digest and [row["key"] for row in data["rows"]] == keys
        assert [s["scene"] for s in data["stats"]] == [s["title"] for s in batch]
        assert data["transport"]["requests"] > 1
        assert all(data["transport"][k] == 0 for k in ("non2xx", "fetchErrors", "bodyErrors"))
        print("Completed batch", index, "questions", len(keys), "attempt", attempt, flush=True)
        return data


with ThreadPoolExecutor(max_workers=4) as pool:
    batches = list(pool.map(run, range(0, 32, 4)))
merged = {
    "arm": "mem0", "hash": "mem0ai/oss@3.3.1", "inputs": protocol["inputs_sha256"],
    "rows": [row for batch in batches for row in batch["rows"]],
    "stats": [stats for batch in batches for stats in batch["stats"]],
    "transport": {k: sum(b["transport"][k] for b in batches) for k in batches[0]["transport"]},
}
assert len(merged["rows"]) == protocol["questions"] and len(merged["stats"]) == protocol["people"]
if mode == "semantic":
    direct = json.loads((out / "mem0.json").read_bytes())
    (out / "mem0-grouped.json").write_bytes(json.dumps(merged).encode())
    assert all(direct[k] == merged[k] for k in ("arm", "hash", "inputs", "rows", "stats"))
    print("Matched every semantic prediction and write count against the single store.")
else:
    (out / "mem0.json").write_bytes(json.dumps(merged).encode())
    subprocess.run([sys.executable, root / "score.py", "mixed"], check=True)
