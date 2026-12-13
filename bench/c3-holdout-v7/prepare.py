"""Freeze one untouched question per scene, excluding the six prior published rounds."""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import gettempdir

root = Path(__file__).resolve().parent
sha = lambda data: hashlib.sha256(data).hexdigest()
seed = "dsh-c3-independent-v7/"
sample_size = 160
reference_sha = "a4f3ff718919e30a8ebc48aa50512c07d3300b82400f11a8bfd343baafbd1f41"
protocol_pins = json.loads((root.parent/"c3-holdout-v4/protocol-hashes.json").read_bytes())
def read_pinned(path, digest):
    data = path.read_bytes()
    assert sha(data) == digest, path
    return json.loads(data)

def freeze(name, data):
    payload = json.dumps(data, ensure_ascii=False, indent=2).encode()
    dest = root/name
    if dest.exists():
        assert dest.read_bytes() == payload, name
    else:
        dest.write_bytes(payload)
    return sha(payload)

digest = lambda turns: sha("".join("".join(turns).split()).encode())
prior = root.parent/"c3-holdout-v4"
ids, transcripts = map(set, zip(*read_pinned(prior/"previous-sample-ids.json",
    "71193e1149b9806c8a6ec754117cdcde7d9090c7e79c977ece65be3170a6b96b")))
for suite in ("4","5","6"):
    folder = root.parent/f"c3-holdout-v{suite}"
    if not (folder/"blind.json").exists():
        script = (prior if suite=="4" else root.parent/"c3-holdout-v5")/"prepare.py"
        subprocess.run([sys.executable, str(script)],env={**os.environ,"C3_BENCH_ROUND":suite},check=True)
    protocol = read_pinned(folder/"protocol.json",protocol_pins[suite])
    for row in read_pinned(folder/"blind.json",protocol.get("inputs_sha256",protocol.get("inputSHA256"))):
        ids.add(row["id"].rsplit("/",1)[0])
        transcripts.add(digest(row["text"]))
assert len(ids)==608
corpus = Path(gettempdir())/"dsh-c3-d-test-1f41682e.json"
if not corpus.exists():
    subprocess.run([sys.executable, str(prior/"prepare.py")],check=True)
raw_sha = "e9920491b31f9d00ecf31e51727b495dd6b0d05f4a96f273a343e81b6775a8f0"
raw = read_pinned(corpus,raw_sha)
rank = lambda key: sha((seed+key).encode())
sample, gold = [], {}
for turns, questions, scene in sorted(raw,key=lambda row:rank(row[2])):
    fingerprint = digest(turns)
    if scene in ids or fingerprint in transcripts:
        continue
    transcripts.add(fingerprint)
    i = min(range(len(questions)),key=lambda i:rank(f"{scene}/{i}"))
    key, q = f"{scene}/{i}", questions[i]
    assert q["choice"].count(q["answer"])==1
    sample.append(dict(id=key,text=turns,query=q["question"],choices=q["choice"]))
    gold[key]=chr(65+q["choice"].index(q["answer"]))
    if len(sample)==sample_size:
        break
assert len(sample)==sample_size
subset_seed="dsh-c3-v7-mem0-infer-audit-24/"
subset=sorted(gold,key=lambda k:sha((subset_seed+k).encode()))[:24]
protocol = dict(seed=seed, questions=sample_size, excluded_prior_scenes=len(ids),
    corpus_sha256=raw_sha, release_sha256=reference_sha, release_version="0.13.0-rc.6",
    inputs_sha256=freeze("blind.json",sample), gold_sha256=freeze("gold.json",gold),
    subset_seed=subset_seed, subset_sha256=freeze("manifest.json",dict(referenceArchive=reference_sha,ids=subset)),
    selection="One original question per new dialogue using SHA256(seed+sceneID) then SHA256(seed+sceneID/index). Exclude prior IDs and identical whitespace-normalized transcript; no replacements.",
    primary="All 160 single-choice official C3-D answers. Matched-pair exact two-sided McNemar and scene bootstrap percentile 95% interval, 10000 draws seed 20261209.",
    arms=["closed","recent","release","mem0","candidate"], reader="v4 fixed prompt and choices; Qwen2.5-1.5B-Instruct Q5_K_M single-slot CPU seed=42 temperature=0",
    retrieval="Question only without choices, 2 snippets x 160 codepoints, BGE-small-zh-v1.5. Each scene is an isolated subject.",
    infer_subset="First 24 by SHA256(subset_seed+questionID); compare all primary arms and actual OSS 3.3.1 infer:true, 16384 context and 2048 output tokens, same local reader. Keep all scenes and score paired intervals.",
    remote_subset="Same 24 IDs; secondary comparison of candidate vs Mem0 raw using sodu-prd-medium, identical public C3 inputs, chat prompt, temperature 0 and 2048 output tokens. Cache byte-identical requests. Normal stop without a single valid option counts as incorrect per arm, transport and incomplete completions prevent a complete score. Two-sided paired McNemar and 95% scene-paired bootstrap. Hosted reader requires user authorization.")
print("Frozen protocol",freeze("protocol.json",protocol))
