"""Freeze the eighth C³-D round after all published and v7 exclusions."""
import hashlib
import json
import runpy
from pathlib import Path

here = Path(__file__).resolve().parent
prior_suite = here.parent/'c3-holdout-v7'
sha = lambda b: hashlib.sha256(b).hexdigest()
assert sha((prior_suite/'protocol.json').read_bytes()) == '5271e5175c5fd99f89b76f027896d5f84f39dee2007f2f2263e45a5c5400b974'
# The seventh-round recipe reconstructs all earlier IDs and normalized
# transcripts from the published digests and verifies the upstream download.
prior = runpy.run_path(str(prior_suite/'prepare.py'))
ids = prior['ids'] | {s['id'].rsplit('/',1)[0] for s in prior['sample']}
transcripts = prior['transcripts'].copy()
assert len(ids) == 768
assert all(prior['digest'](s['text']) in transcripts for s in prior['sample'])
seed = 'dsh-c3-independent-v8/'
rank = lambda value: sha((seed+value).encode())
raw = sorted(prior['raw'], key=lambda item: rank(item[2]))
sample, gold = [], {}
for turns, questions, scene in raw:
    signature = prior['digest'](turns)
    if scene in ids or signature in transcripts:
        continue
    transcripts.add(signature)
    index = min(range(len(questions)), key=lambda i: rank(f'{scene}/{i}'))
    q = questions[index]
    assert q['choice'].count(q['answer']) == 1
    key = f'{scene}/{index}'
    sample.append(dict(id=key,text=turns,query=q['question'],choices=q['choice']))
    gold[key] = chr(65+q['choice'].index(q['answer']))
    if len(sample) == 96:
        break
assert len(sample) == 96


def freeze(name, data):
    content = json.dumps(data, ensure_ascii=False, indent=2).encode()
    dest = here/name
    if dest.exists():
        assert dest.read_bytes() == content, name
    else:
        dest.write_bytes(content)
    return sha(content)


subset_seed = 'dsh-c3-v8-remote-32/'
subset = sorted(gold, key=lambda i: sha((subset_seed+i).encode()))[:32]
reference = '1110670aa7e03726e34c0f94d12b56ac02984f6e0228517f4d8bd1e60d5aaf2a'
protocol = dict(seed=seed, questions=96, excluded_prior_scenes=len(ids),corpus_sha256=prior['raw_sha'],
    release_version='0.13.0-rc.7', release_sha256=reference, inputs_sha256=freeze('blind.json',sample),
    gold_sha256=freeze('gold.json',gold), subset_seed=subset_seed,
    subset_sha256=freeze('manifest.json',dict(referenceArchive=reference,ids=subset)),
    selection='Official C3-D test. One original question per new dialogue by SHA256(seed+sceneID) and SHA256(seed+sceneID/index). Exclude all seven prior rounds by ID and whitespace-normalized transcript. No replacements.',
    primary='Exact published option on all 96 scenes, candidate minus Mem0 OSS 3.3.1 infer:false. Matched-pair exact two-sided McNemar and scene bootstrap percentile 95% interval, 10000 draws seed 20261209.',
    arms=['closed','recent','release','mem0','candidate'],
    reader='v4 fixed Qwen2.5-1.5B-Instruct Q5_K_M single-slot CPU seed=42 temperature=0. Equivalent requests share the answer.',
    retrieval='Question only, no choices, 2 sources x 160 codepoints. BGE-small-zh-v1.5. One isolated subject per scene.',
    remote_subset='First 32 by SHA256(subset_seed+questionID). RC8 candidate and Mem0 raw use the same sodu-prd-medium system/user prompt as v7, temperature zero, 2048 output tokens. Score normal stop with invalid final option as wrong. Transport/incomplete responses prevent a complete score. Two-sided exact paired McNemar and matching 95% scene bootstrap. Only public C3 content. No Mem0 inference arm in this round.')
print('Frozen v8 protocol',freeze('protocol.json',protocol),protocol['inputs_sha256'],protocol['subset_sha256'])
