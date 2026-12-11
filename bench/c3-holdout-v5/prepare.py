"""Freeze new C³-D scenes before testing the candidate. Reuse the v4 test split and exclusions."""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import gettempdir

suite = os.environ.get("C3_BENCH_ROUND", "5")
assert suite in ("5", "6")
root = Path(__file__).resolve().parent.parent / f"c3-holdout-v{suite}"
root.mkdir(exist_ok=True)
prior = root.parent / "c3-holdout-v4"
sha = lambda data: hashlib.sha256(data).hexdigest()
seed = f"dsh-c3-independent-v{suite}/"
count = 96 if suite == "5" else 64
rc4 = "368e128a9a861e62c7af4b146e9d449ba516c4a66fa5983c1cf3fc0aa45f260f"

corpus = Path(gettempdir()) / "dsh-c3-d-test-1f41682e.json"
if not (prior / "blind.json").exists() or not corpus.exists():
    subprocess.run([sys.executable, str(prior / "prepare.py")], check=True)
assert sha(corpus.read_bytes()) == "e9920491b31f9d00ecf31e51727b495dd6b0d05f4a96f273a343e81b6775a8f0"
assert sha((prior / "blind.json").read_bytes()) == "23baf579fc92275f0e35599e56695cfe979f8d032b881a61fa110e410b13655c"
assert sha((prior / "previous-sample-ids.json").read_bytes()) == "71193e1149b9806c8a6ec754117cdcde7d9090c7e79c977ece65be3170a6b96b"
ids, transcripts = map(set, zip(*json.loads((prior / "previous-sample-ids.json").read_bytes())))
digest = lambda turns: sha("".join("".join(turns).split()).encode())
prior_inputs = [prior / "blind.json"]
if suite == "6":
    fifth = root.parent / "c3-holdout-v5" / "blind.json"
    if not fifth.exists():
        subprocess.run([sys.executable, __file__], env={**os.environ, "C3_BENCH_ROUND":"5"}, check=True)
    assert sha(fifth.read_bytes()) == "3d3e9c494a436dadd279cb9864c53ea48899c119fce19a3f21e1805f63754fa8"
    prior_inputs.append(fifth)
for path in prior_inputs:
    for old in json.loads(path.read_bytes()):
        ids.add(old["id"].rsplit("/", 1)[0])
        transcripts.add(digest(old["text"]))
assert len(ids) == (448 if suite == "5" else 544)
rank = lambda key: sha((seed + key).encode())
sample, gold = [], {}
for turns, qs, scene in sorted(json.loads(corpus.read_bytes()), key=lambda row: rank(row[2])):
    signature = digest(turns)
    if scene in ids or signature in transcripts:
        continue
    transcripts.add(signature)
    idx = min(range(len(qs)), key=lambda n: rank(f"{scene}/{n}"))
    key, q = f"{scene}/{idx}", qs[idx]
    assert q["choice"].count(q["answer"]) == 1
    sample.append(dict(id=key, text=turns, query=q["question"], choices=q["choice"]))
    gold[key] = chr(65 + q["choice"].index(q["answer"]))
    if len(sample) == count:
        break
assert len(sample) == count

def freeze(name, record):
    raw = json.dumps(record, ensure_ascii=False, indent=2).encode()
    file = root / name
    if file.exists():
        assert file.read_bytes() == raw, name
    else:
        file.write_bytes(raw)
    return sha(raw)

protocol = dict(seed=seed, questions=count, excluded_prior_scenes=len(ids),
                corpus_sha256=sha(corpus.read_bytes()), release_sha256=rc4,
                selection="Ascending SHA256(seed+scene), then SHA256(seed+scene/questionIndex); "
                          "deduplicate normalized transcripts from all previous rounds.",
                inputs_sha256=freeze("blind.json", sample), gold_sha256=freeze("gold.json", gold),
                arms=["closed", "recent", "release", "mem0", "candidate"],
                inference_subset="First 24 by SHA256('dsh-c3-v5-mem0-infer-audit-24/'+questionID)",
                inference_context=16384, inference_max_output=2048,
                primary="Exact option agreement with C3-D published answers",
                reader="v4 prompt; Qwen2.5-1.5B-Instruct Q5_K_M, seed 42, temperature 0",
                retrieval="BGE-small-zh-v1.5; query stem only; <=2 sources x 160 Unicode code points",
                statistics="Dialogue-paired two-sided exact McNemar and bootstrap interval, 10000 draws, seed 20261209.")
if suite == "6":
    for field in ("inference_subset", "inference_context", "inference_max_output"):
        del protocol[field]
print("Frozen protocol", freeze("protocol.json", protocol), protocol["inputs_sha256"])
