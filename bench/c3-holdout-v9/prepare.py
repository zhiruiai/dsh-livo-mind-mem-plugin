"""Reserve one question per new C³-D scene, with separate dated evaluation artifacts."""
import hashlib
import json
import runpy
from pathlib import Path

root = Path(__file__).resolve().parent
sha = lambda b: hashlib.sha256(b).hexdigest()
prev = runpy.run_path(str(root.parent / "c3-holdout-v8" / "prepare.py"))
assert sha((prev["here"] / "protocol.json").read_bytes()) == "8fdd060087003d8d1e419172e75b9eb02554acaf00c252b9df5f4d602f0d323e"
seen = prev["ids"] | {r["id"].rsplit("/", 1)[0] for r in prev["sample"]}
assert len(seen) == 864
digest = prev["prior"]["digest"]
transcripts = prev["transcripts"].copy()
assert all(digest(r["text"]) in transcripts for r in prev["sample"])
seed = "dsh-c3-independent-v9/"
reference = "53d199086930966d049c0f7969552892113999e0956f9e41ee3b13f2a94fad59"

def rank(value):
    return sha((seed + value).encode())

def freeze(name, content):
    data = json.dumps(content, ensure_ascii=False, indent=2).encode()
    path = root / name
    if path.exists():
        assert path.read_bytes() == data, name
    else:
        path.write_bytes(data)
    return sha(data)

sample, gold = [], {}
for turns, questions, scene in sorted(prev["raw"], key=lambda row: rank(row[2])):
    signature = digest(turns)
    if scene in seen or signature in transcripts:
        continue
    seen.add(scene)
    transcripts.add(signature)
    i = min(range(len(questions)), key=lambda j: rank(f"{scene}/{j}"))
    row, key = questions[i], f"{scene}/{i}"
    assert row["choice"].count(row["answer"]) == 1
    sample.append(dict(id=key, text=turns, query=row["question"], choices=row["choice"]))
    gold[key] = chr(65 + row["choice"].index(row["answer"]))
    if len(sample) == 96:
        break
assert len(sample) == len(gold) == 96

def subset(prefix, size):
    return dict(referenceArchive=reference, ids=sorted(gold, key=lambda k: sha((prefix+k).encode()))[:size])

infer_seed = "dsh-c3-v9-mem0-infer-audit-16/"
remote_seed = "dsh-c3-v9-remote-24/"
protocol = dict(
    seed=seed, questions=96, excluded_prior_scenes=864, corpus_sha256=prev["prior"]["raw_sha"],
    release_version="0.13.0-rc.9", release_sha256=reference,
    inputs_sha256=freeze("blind.json", sample), gold_sha256=freeze("gold.json",gold),
    subset_seed=remote_seed, subset_sha256=freeze("manifest.json",subset(remote_seed,24)),
    infer_seed=infer_seed, infer_sha256=freeze("infer-manifest.json",subset(infer_seed,16)),
    selection="Official C3-D test. Exclude prior eight rounds by both scene ID and normalized transcript. Select one original question per scene by fixed hash order; keep all 96.",
    primary="Correct official option, candidate minus Mem0 OSS 3.3.1 raw, all 96. Two-sided exact McNemar and 10000 paired scene bootstrap draws, seed 20261209.",
    arms=["closed","recent","release","mem0","candidate"], reader=prev["protocol"]["reader"],
    retrieval=prev["protocol"]["retrieval"],
    remote_subset="First 24 by SHA256(subset_seed+questionID). Strict sodu-prd-medium, same prompt and evidence budget, all items; invalid normal answers count wrong. No scores with incomplete transport. Compare candidate vs raw Mem0.",
    inference_subset="First 16 by SHA256(infer_seed+questionID), native SDK add(infer:true) once per isolated scene. Default SDK extraction instructions; same local Qwen weights, 16384 context, 2048 maximum generation. Read and compare all 16 against the shared primary arms.",
    host_subset="For a supplemental true Harness comparison use the first 8 IDs in the infer manifest in that order, separate from the local reader. No replacements.",
)
print("Frozen v9 protocol", freeze("protocol.json",protocol), protocol["inputs_sha256"],protocol["subset_sha256"],protocol["infer_sha256"])
