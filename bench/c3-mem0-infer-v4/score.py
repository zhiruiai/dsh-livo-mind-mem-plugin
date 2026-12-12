"""Join saved predictions only after all three arms and 24 selections are final."""
import hashlib
import json
import os
import sys
from collections import Counter
from math import comb
from pathlib import Path

root = Path(__file__).resolve().parent
main = root.parent / 'c3-holdout-v4'
suite = os.environ.get('C3_BENCH_ROUND', '4')
assert suite in ('4', '5', '7', '9', '10')
current = suite in ('7', '9', '10')
size = 16 if suite in ('9','10') else 24
round5 = suite == '5'
if round5:
    root = root.parent/'c3-mem0-infer-v5'
    main = root.parent/'c3-holdout-v5'
if current:
    main = root.parent/('c3-holdout-v'+suite)
    root = main/'infer'
    sys.path.insert(0, str(main.parent/'c3-holdout-v7'))
    from paired import compare
dest = root
manifest = ((main if current else root)/('infer-manifest.json' if size == 16 else 'manifest.json')).read_bytes()
if current:
    protocol_bytes = (main/'protocol.json').read_bytes()
    assert hashlib.sha256(protocol_bytes).hexdigest() == json.loads((main.parent/'c3-holdout-v4/protocol-hashes.json').read_bytes())[suite]
    protocol = json.loads(protocol_bytes)
    assert hashlib.sha256(manifest).hexdigest() == protocol.get('infer_sha256',protocol['subset_sha256'])
ids = json.loads(manifest)['ids']
assert len(ids)==len(set(ids))==size
rows = [json.loads(s) for s in (root/'rows.jsonl').read_text(encoding='utf8').splitlines() if s]
assert {r['id'] for r in rows}==set(ids) and len(rows)==size
expected = {'infer':dest/'predictions.json', **{arm:main/(arm+'-predictions.json') for arm in ['candidate','mem0','recent','closed','release']}}
predictions={}
allowed = {}
if current:
    blind = (main/'blind.json').read_bytes()
    assert hashlib.sha256(blind).hexdigest() == protocol['inputs_sha256']
    allowed = {q['id']:'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[:len(q['choices'])] for q in json.loads(blind)}
for arm,path in expected.items():
    data=json.loads(path.read_bytes()); predictions[arm]={r['id']:r['prediction'] for r in data if r['id'] in ids}
    assert set(ids)==set(predictions[arm]) and all(len(p)==1 for p in predictions[arm].values())
    if current:
        subset_rows = [r for r in data if r['id'] in ids]
        assert len(subset_rows) == size and all(r['finish']=='stop' and r['prediction'] in allowed[r['id']] for r in subset_rows)
labels=(main/'gold.json').read_bytes()
label_hash = protocol['gold_sha256'] if current else ('883f4e2452f18adb578e289b0d909122d2b002f099b1b24437f28728021b1769' if round5 else '114d9152d08beb819a55a2960741f5a73bb8e2673afe2f81ec7a489b2fb6651c')
assert hashlib.sha256(labels).hexdigest()==label_hash
gold=json.loads(labels)
out={'n':size,'correct':{},'paired':{}}
correct={a:{i:p[i]==gold[i] for i in ids} for a,p in predictions.items()}
for a,v in correct.items():
    out['correct'][a]=sum(v.values())
    if a!='candidate':
        if current:
            out['paired'][a] = compare([correct['candidate'][i] for i in ids], [v[i] for i in ids])
            continue
        wins=sum(correct['candidate'][i] and not v[i] for i in ids)
        losses=sum(not correct['candidate'][i] and v[i] for i in ids)
        out['paired'][a]={'candidate_only':wins,'baseline_only':losses,'both_correct':sum(correct['candidate'][i] and v[i] for i in ids),'neither_correct':sum(not correct['candidate'][i] and not v[i] for i in ids),'p_exact_two_sided':min(1,2*sum(comb(wins+losses,k) for k in range(min(wins,losses)+1))/2**(wins+losses))}
calls=[v for r in rows for v in r['audit']['llm']]
out['extraction']={'stored_total':sum(r['stored'] for r in rows),'scenes_empty_after_add':sum(not r['stored'] for r in rows),'scenes_with_context':sum(bool(r['context']) for r in rows),'embedding_requests':sum(r['audit']['embedCalls'] for r in rows),'provider_errors':sum(len(r['audit']['transportErrors']) for r in rows),'sdk_error_scenes':sum(bool(r['audit']['sdkErrors']) for r in rows),'completion_finish':dict(Counter(v['finish'] for v in calls)),'completion_shape':dict(Counter(v['shape'] for v in calls)),'calls':len(calls),'output_tokens':sum(v['tokens']['completion_tokens'] for v in calls)}
if current:
    assert not (root/'failed.jsonl').exists() or not (root/'failed.jsonl').read_bytes().strip()
    assert out['extraction']['provider_errors'] == 0 and all(r['audit']['embedCalls'] > 0 and r['audit']['llm'] for r in rows)
    out.update(protocol_sha256=hashlib.sha256(protocol_bytes).hexdigest(),subset_sha256=hashlib.sha256(manifest).hexdigest(),
               candidate_sha256=json.loads((main/'candidate-ctx.json').read_bytes())['digest'])
(dest/'summary.json').write_text(json.dumps(out,indent=2),encoding='utf8')
(dest/'paired-rows.json').write_text(json.dumps([{'id':i,**{a:correct[a][i] for a in expected}} for i in ids],indent=2),encoding='utf8')
print(json.dumps(out))
