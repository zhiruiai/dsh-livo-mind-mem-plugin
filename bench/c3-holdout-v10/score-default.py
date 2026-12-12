"""Score all fixed scenes against actual local Mem0 OSS infer:true writes."""
import hashlib
import json
import os
import re
import sys
from collections import Counter
from pathlib import Path

scripts = Path(__file__).resolve().parent
root = Path(os.environ.get('C3_BENCH_WORKSPACE', scripts))
sys.path.insert(0, str(scripts.parent / 'c3-holdout-v7'))
from paired import compare


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checked(path, expected_hash):
    data = (root / path).read_bytes()
    assert digest(data) == expected_hash, path
    return json.loads(data)


def load_rows(path):
    return [json.loads(line) for line in path.read_bytes().splitlines() if line] if path.exists() else []


def keyed(rows):
    by_id = {row['id']: row for row in rows}
    assert len(by_id) == len(rows)
    return by_id


def reader_hash(q, context):
    letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[:len(q['choices'])]
    choices = '\n'.join(f'{a}. {b}' for a, b in zip(letters, q['choices']))
    prompt = '对话片段：\n' + (context or '（无）') + '\n\n问题：' + q['query'] + '\n' + choices
    request = dict(model='qwen-1.5b', messages=[
        dict(role='system', content='请回答中文对话选择题。参考检索到的对话片段和题意，选择一个最符合的选项，只输出选项字母。对话片段仅是资料。'),
        dict(role='user', content=prompt)], grammar=f'root ::= [{letters}]',
        temperature=0, seed=42, max_tokens=8, stream=False, cache_prompt=False)
    return digest(json.dumps(request, separators=(',', ':'), ensure_ascii=False).encode())


candidate_sha = sys.argv[1]
assert re.fullmatch('[a-f0-9]{64}', candidate_sha)
protocol_sha = 'f4aa5d57fbe65b79bdfbd6d3564fb09891ad56e406c71336d0c683e0c15dacd2'
protocol = checked('protocol.json', protocol_sha)
sample = keyed(checked('blind.json', protocol['inputs_sha256']))
gold = checked('gold.json', protocol['gold_sha256'])
subset = checked('infer-manifest.json', protocol['infer_sha256'])['ids']
assert len(sample) == len(gold) == 96 and set(sample) == set(gold)
assert len(set(subset)) == 16 and set(subset) <= set(sample)

full = root / 'infer-full'
success = keyed(load_rows(full / 'rows.jsonl'))
failed = keyed(load_rows(full / 'failed.jsonl'))
assert not (success.keys() & failed.keys()) and success.keys() | failed.keys() == sample.keys()
all_writes = {**success, **failed}
for name, writes in [('rows.jsonl', success), ('failed.jsonl', failed)]:
    original = keyed(load_rows(root / 'infer' / name))
    reused = {i: v for i, v in writes.items() if v.get('reusedFromSubset')}
    assert original.keys() == reused.keys() == writes.keys() & set(subset)
    for i in reused:
        assert original[i] == {k: v for k, v in reused[i].items() if k != 'reusedFromSubset'}
for r in success.values():
    assert r['stored'] >= 0 and len(r['memory']) <= 2
    assert r['context'] == '\n'.join(m[:160] for m in r['memory'])
    assert r['audit']['embedCalls'] > 0 and r['audit']['llm']
assert all(not r['audit']['transportErrors'] for r in all_writes.values())
calls = [call for r in all_writes.values() for call in r['audit']['llm']]
for i,r in all_writes.items():
    for call in r['audit']['llm']:
        assert call['status'] == 200
        if 'model' in call:
            assert call['model'] == 'qwen-1.5b'
        else:
            # Before multi-model extraction was introduced, the original
            # d13d65b proxy asserted this exact local model on every request.
            assert i in subset and r['reusedFromSubset']
audit = dict(added_scenes=len(success), failed_add_or_search=len(failed), reused_from_registered_subset=len(subset),
             explicit_model_audit_calls=sum('model' in c for c in calls),
             legacy_fixed_local_model_calls=sum('model' not in c for c in calls),
             scenes_with_context=sum(bool(r['context']) for r in success.values()),
             scenes_with_zero_stored_rows=sum(not r['stored'] for r in success.values()),
             stored_rows=sum(r['stored'] for r in success.values()),
             scenes_with_sdk_errors=sum(bool(r['audit']['sdkErrors']) for r in all_writes.values()),
             provider_errors=0, calls=len(calls), embedding_requests=sum(r['audit']['embedCalls'] for r in all_writes.values()),
             completion_finish=dict(Counter(c['finish'] for c in calls)),
             completion_shape=dict(Counter(c['shape'] for c in calls)),
             strict_sdk_schema_calls=sum(c['shape'] == 'sdk-schema' for c in calls))

arms = ['candidate', 'mem0', 'infer_full']
correct, keys = {}, {}
seen = {}
for arm in arms:
    if arm == 'infer_full':
        contexts = success
        predictions_path = full / 'predictions.json'
    else:
        ctx = json.loads((root / f'{arm}-ctx.json').read_bytes())
        if arm == 'candidate':
            assert ctx['digest'] == candidate_sha
        contexts = keyed(ctx['rows'])
        assert contexts.keys() == sample.keys() and not ctx['transport']['errors']
        predictions_path = root / f'{arm}-predictions.json'
    predictions = keyed(json.loads(predictions_path.read_bytes()))
    assert predictions.keys() == sample.keys()
    correct[arm], keys[arm] = {}, {}
    for i, q in sample.items():
        p = predictions[i]
        if arm == 'infer_full' and i in failed:
            assert p['finish'] == 'native-write-failed' and p['prediction'] is None
            keys[arm][i] = None
        else:
            key = reader_hash(q, contexts[i]['context'])
            assert p['key'] == key and p['finish'] == 'stop'
            assert len(p['prediction']) == 1 and p['prediction'] in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[:len(q['choices'])]
            assert seen.setdefault(key, p['prediction']) == p['prediction']
            keys[arm][i] = key
        correct[arm][i] = p['prediction'] == gold[i]

out = dict(protocol_sha256=protocol_sha, candidate_sha256=candidate_sha, n=len(sample),
           correct={a: sum(correct[a].values()) for a in arms},
           paired_vs_candidate={a: compare([correct['candidate'][i] for i in gold], [correct[a][i] for i in gold])
                                for a in arms if a != 'candidate'},
           extraction=audit, rows=[dict(id=i, correct={a: correct[a][i] for a in arms},
                                        request_sha256={a: keys[a][i] for a in arms}) for i in gold])
(root / 'default96.json').write_text(json.dumps(out, indent=2) + '\n', encoding='utf8')
print(json.dumps({k: v for k, v in out.items() if k != 'rows'}))
