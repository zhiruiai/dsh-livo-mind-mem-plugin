"""Replay the RC35 mixed pool with automatic writes or opt-in transcript imports."""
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
previous = root.parent / "perltqa-rc35"
dist = root.parents[1] / "dist"
runner = root.parent / "cmrc-holdout-v3" / "run.mjs"
archives = {
    36: "cf38c7d4fca2268122194090ec6a7046980c3c4f60f1f8c8e1a166009db6a436",
    37: "582cbefe917cf515e0658e62521e56c9e89aa4c894fcd828f5e48587e315f53e",
    38: "547089c70a7c4f7b4cf29efeb36b112679e2b0f51386c09bef6c221cfe3696a8",
    42: "350ac62aa6b6bb797ab70262d59c6f99de28557a4aff57daf7c70b62b7a3ccce",
    43: "4ff97e1c6374e3f7ca003034bc6d01735622c04e36d4345418cf626ce433ce0d",
    44: "318c1d12f7fa5941b77df03d219f2da51d663cbecddc42ede66803bbd5a69396",
}


def encode(data):
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()


def digest(data):
    return sha256(data).hexdigest()


def lines(turns):
    return turns if isinstance(turns, str) else "\n".join(map(lines, turns))


def transcript_ids():
    # Match the source section in the published memory file, before reading any gold.
    raw = (dist / "perlt35/perltmem.json").read_bytes()
    assert digest(raw) == protocol["raw_sha256"]["perltmem"]
    transcripts = {
        "\n".join(time + "\n" + lines(turns) for time, turns in entry["contents"].items())
        for person in json.loads(raw) for entry in person["dialogues"].values()
    }
    ids = [r["id"] for s in scenes for r in s["records"] if r["text"] in transcripts]
    assert len(ids) == len(set(ids)) == 671
    return ids


def run_batch(index):
    batch = scenes[index:index + 4]
    payload = encode(batch)
    keys = [q["key"] for scene in batch for q in scene["questions"]]
    sub = dict(config, inputs_sha256=digest(payload), questions=len(keys), people=len(batch),
               records=sum(len(s["records"]) for s in batch))
    for attempt in range(4):
        if attempt == 0:
            candidates = sorted(work.glob(f"p{index}-{index + 3}-*/candidate.json")) if args.resume else []
            cached = [f.parent for f in candidates if (f.parent / "protocol.json").read_bytes() == encode(sub)]
            if not cached:
                continue
            path = cached[0]
            assert (path / "inputs.json").read_bytes() == payload
            break
        path = Path(tempfile.mkdtemp(dir=work, prefix=f"p{index}-{index + 3}-"))
        (path / "inputs.json").write_bytes(payload)
        (path / "protocol.json").write_bytes(encode(sub))
        env = dict(os.environ, BLIND_EVAL_DIR=str(path), BLIND_OUTPUT_DIR=str(path),
                   TEMP=str(path), TMP=str(path), TMPDIR=str(path))
        proc = subprocess.run(["node", runner, "candidate", args.archive], env=env,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        (path / "run.log").write_bytes(proc.stdout)
        if proc.returncode:
            if attempt < 3 and b"Local embedding transport failed" in proc.stdout:
                print("Retrying entire batch after transport error", index, flush=True)
                continue
            raise RuntimeError(f"Batch failed, see {path / 'run.log'}")
        break
    data = json.loads((path / "candidate.json").read_bytes())
    assert data["arm"] == "candidate" and data["hash"] == candidate_sha
    assert data["inputs"] == digest(payload) and [r["key"] for r in data["rows"]] == keys
    assert [s["scene"] for s in data["stats"]] == [s["title"] for s in batch]
    assert data["transport"]["requests"] > 1
    assert all(data["transport"][k] == 0 for k in ("non2xx", "fetchErrors", "bodyErrors"))
    print(args.mode, index, len(keys), "questions, attempt", attempt, flush=True)
    return data


if not __debug__:
    raise RuntimeError("Python assertions are required for the audit")
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("mode", choices=("auto", "explicit"))
parser.add_argument("archive", type=Path)
parser.add_argument("--rc", type=int, choices=archives, default=36)
parser.add_argument("--resume", action="store_true", help="Reuse fully validated batches for this exact build.")
parser.add_argument("--workers", type=int, choices=(1, 2), default=2)
args = parser.parse_args()
candidate_sha = archives[args.rc]
assert digest(args.archive.read_bytes()) == candidate_sha, f"Wrong RC{args.rc} archive"
base = (previous / "mixed.protocol.json").read_text(encoding="utf8").encode()
protocol = json.loads(base)
prior = json.loads((previous / "mixed.results.json").read_bytes())
assert digest(base) == prior["protocol_sha256"]
inputs = (previous / "inputs.json").read_bytes()
assert digest(inputs) == protocol["inputs_sha256"] and protocol["questions"] == 8593
scenes = json.loads(inputs)
assert len(scenes) == 32
dialogues = transcript_ids()
baseline = (dist / "perlt35/mixed/mem0.json").read_bytes()
mem0 = json.loads(baseline)
assert mem0["inputs"] == digest(inputs)
assert digest(encode(mem0["rows"])) == prior["arms"]["mem0"]["rows_sha256"]
config = dict(protocol, candidate_sha256=candidate_sha, observePassages=True,
              comparison=f"RC{args.rc} {args.mode} vs fixed RC35 Mem0 OSS 3.3.1 raw ranking",
              importDialogueIds=dialogues if args.mode == "explicit" else [])
work = dist / f"perlt{args.rc}" / args.mode
report = root.parent / f"perltqa-rc{args.rc}"
report.mkdir(exist_ok=True)
work.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(max_workers=args.workers) as pool:
    batches = list(pool.map(run_batch, range(0, 32, 4)))
merged = {
    "arm": "candidate", "hash": candidate_sha, "inputs": digest(inputs),
    "rows": [row for batch in batches for row in batch["rows"]],
    "stats": [stats for batch in batches for stats in batch["stats"]],
    "transport": {k: sum(b["transport"][k] for b in batches) for k in batches[0]["transport"]},
}
observed = {source for stats in merged["stats"] for source in stats["observationIds"]}
for name in ("mixed.protocol.json", "protocol.json"):
    (work / name).write_bytes(encode(config))
(work / "inputs.json").write_bytes(inputs)
(work / "candidate.json").write_bytes(encode(merged))
(work / "mem0.json").write_bytes(baseline)
(work / "gold.json").write_bytes((previous / "gold.json").read_bytes())
subprocess.run([sys.executable, previous / "score.py", "mixed", "--workspace", work],
               check=True, stdout=subprocess.DEVNULL)
result = json.loads((work / "mixed.results.json").read_bytes())
assert result["arms"]["mem0"] == prior["arms"]["mem0"]
result.update(mode=args.mode, inputs_sha256=digest(inputs), base_protocol_sha256=prior["protocol_sha256"],
              dialogue_sources=len(dialogues), dialogue_sources_observed=len(observed.intersection(dialogues)))
(report / f"{args.mode}.results.json").write_bytes((json.dumps(result, indent=2) + "\n").encode())
print(result["overall"], "observed dialogues", result["dialogue_sources_observed"])
