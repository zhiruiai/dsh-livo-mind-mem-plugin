"""Reserve a fresh C³-D sample after RC10, excluding every prior scene and duplicate."""
import hashlib
import json
import runpy
from pathlib import Path

root = Path(__file__).resolve().parent
sha = lambda value: hashlib.sha256(value).hexdigest()
previous = runpy.run_path(str(root.parent / "c3-holdout-v9/prepare.py"))
prior = previous["protocol"]
assert sha((previous["root"] / "protocol.json").read_bytes()) == "51894e05549cd089ecbc7b7d7db56b593ad86006a39855ba2b5c595490cc965b"
seen = previous["seen"].copy()
transcripts = previous["transcripts"].copy()
digest = previous["digest"]
raw = previous["prev"]["raw"]
remaining = {digest(turns) for turns, _, scene in raw if scene not in seen} - transcripts
assert len(seen) == 960 and len(remaining) == 667
seed = "dsh-c3-independent-v10/"
rank = lambda value: sha((seed + value).encode())
reference = "377ca0fab32a33159678b117a4a04a238cd2d07a67855bc1b35bd505b8e83057"

def freeze(name, value):
    payload = json.dumps(value, ensure_ascii=False, indent=2).encode()
    path = root/name
    if path.exists():
        assert path.read_bytes() == payload, name
    else:
        path.write_bytes(payload)
    return sha(payload)

sample, gold = [], {}
for turns, questions, scene in sorted(raw, key=lambda row: rank(row[2])):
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

infer_seed = "dsh-c3-v10-mem0-infer-audit-16/"
remote_seed = "dsh-c3-v10-remote-24/"
protocol = dict(prior, seed=seed, excluded_prior_scenes=960, eligible_unique_transcripts=len(remaining),
                release_version="0.13.0-rc.10", release_sha256=reference,
                inputs_sha256=freeze("blind.json",sample), gold_sha256=freeze("gold.json",gold),
                subset_seed=remote_seed, subset_sha256=freeze("manifest.json",subset(remote_seed,24)),
                infer_seed=infer_seed, infer_sha256=freeze("infer-manifest.json",subset(infer_seed,16)),
                selection="Official C3-D test. Exclude all nine prior rounds by scene ID and normalized transcript. Select one original question per scene by fixed hash order; keep all 96.")
print("Frozen v10 protocol", freeze("protocol.json",protocol),protocol["inputs_sha256"],protocol["subset_sha256"],protocol["infer_sha256"])
