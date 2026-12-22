"""Run python replay.py CANDIDATE.tgz SHA256 OUTPUT_NAME from the repository root.

Use the local caches described in bench/perltqa-rc35/README.md and place
the two BGE files in dist/bench-models. The output directory must be new.
"""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys


def digest(data):
    return sha256(data).hexdigest()


def encode(data):
    return json.dumps(data, separators=(",", ":")).encode()


if not __debug__:
    raise RuntimeError("Run with Python assertions enabled")
archive = Path(sys.argv[1]).resolve()
expected, name = sys.argv[2:4]
assert name.isalnum() and digest(archive.read_bytes()) == expected
bench = Path.cwd() / "bench"
root = bench / "perltqa-rc35"
model = Path("dist/bench-models")
work = Path(__file__).resolve().parent / name
for filename, sha in [
    ("bge.onnx", "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc"),
    ("tokenizer.json", "48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26"),
]:
    assert digest((model / filename).read_bytes()) == sha

base = (root / "mixed.protocol.json").read_text(encoding="utf8").encode()
prior = json.loads((root / "mixed.results.json").read_bytes())
assert digest(base) == prior["protocol_sha256"]
protocol = json.loads(base)
inputs = (root / "inputs.json").read_bytes()
gold = (root / "gold.json").read_bytes()
assert digest(inputs) == protocol["inputs_sha256"]
assert digest(gold) == protocol["gold_sha256"]
baseline = Path("dist/perlt35/mixed/mem0.json").read_bytes()
mem = json.loads(baseline)
assert mem["inputs"] == digest(inputs)
assert digest(encode(mem["rows"])) == prior["arms"]["mem0"]["rows_sha256"]
history = json.loads(Path("docs/rc45-metrics.json").read_bytes())
assert prior["arms"]["mem0"] == history["perltqa"]["auto"]["arms"]["mem0"]
scenes = json.loads(inputs)
assert len(scenes) == 32 and protocol["questions"] == 8593
protocol.update(
    candidate_sha256=expected, observePassages=True, importDialogueIds=[],
    comparison=f"{name} auto vs fixed RC35 Mem0 OSS 3.3.1 raw ranking",
)

# Keep scoring and retrieval unchanged. Isolate this loopback endpoint from
# other benchmark runs and resolve the verifier from the copied driver.
work.mkdir()
driver = bench / "cmrc-holdout-v3/run.mjs"
code = driver.read_text(encoding="utf8")
verify = bench / "c3-holdout-v3/verify-embeddings.mjs"
server = subprocess.Popen(["node", bench / "embeddings.mjs", model, "0"],
                          stdout=subprocess.PIPE, text=True)
try:
    line = server.stdout.readline()
    assert line.startswith("BGE ready on ")
    port = int(line.strip().split()[-1])
    runner = work / "run.mjs"
    assert code.count(":19872/") == 1
    local = code.replace(":19872/", f":{port}/")
    local = local.replace("../c3-holdout-v3/verify-embeddings.mjs", verify.as_uri())
    runner.write_text(local, encoding="utf8")
    batches = []
    for index in range(0, 32, 4):
        batch = scenes[index:index+4]
        data = encode(batch)
        keys = [q["key"] for scene in batch for q in scene["questions"]]
        sub = dict(protocol, inputs_sha256=digest(data), questions=len(keys),
                   people=4, records=sum(len(s["records"]) for s in batch))
        path = work / f"batch{index}"
        path.mkdir()
        (path / "inputs.json").write_bytes(data)
        (path / "protocol.json").write_bytes(encode(sub))
        env = dict(os.environ, BLIND_EVAL_DIR=str(path), BLIND_OUTPUT_DIR=str(path),
                   TEMP=str(path), TMP=str(path), TMPDIR=str(path))
        subprocess.run(["node", runner, "candidate", archive], env=env, check=True)
        result = json.loads((path / "candidate.json").read_bytes())
        assert result["hash"] == expected and result["inputs"] == digest(data)
        assert [r["key"] for r in result["rows"]] == keys
        batches.append(result)
        print(name, index // 4 + 1, "of 8", flush=True)
finally:
    server.terminate()
    server.wait()

merged = {
    "arm": "candidate", "hash": expected, "inputs": digest(inputs),
    "rows": [row for batch in batches for row in batch["rows"]],
    "stats": [stats for batch in batches for stats in batch["stats"]],
    "transport": {k: sum(b["transport"][k] for b in batches) for k in batches[0]["transport"]},
}
for filename, content in [
    ("mixed.protocol.json", encode(protocol)), ("protocol.json", encode(protocol)),
    ("inputs.json", inputs), ("gold.json", gold), ("mem0.json", baseline),
    ("candidate.json", encode(merged)),
]:
    (work / filename).write_bytes(content)

scorer = root / "score.py"
subprocess.run([sys.executable, scorer, "mixed", "--workspace", work],
               check=True, stdout=subprocess.DEVNULL)
report = json.loads((work / "mixed.results.json").read_bytes())
assert report["arms"]["mem0"] == prior["arms"]["mem0"]
report.update(
    mode="auto", inputs_sha256=digest(inputs), gold_sha256=digest(gold),
    base_protocol_sha256=digest(base), driver_sha256=digest(code.encode()),
    score_sha256=digest(scorer.read_text(encoding="utf8").encode()),
    provenance="Candidate rerun, Mem0 3.3.1 infer:false cached rankings, local bge-small-zh-v1.5.",
)
(work / "summary.json").write_bytes((json.dumps(report, indent=2) + "\n").encode())
print(report["overall"])
