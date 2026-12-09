"""Join saved predictions only after all three arms and 24 selections are final."""
import hashlib
import json
import sys
from collections import Counter
from math import comb
from pathlib import Path

root = Path(__file__).resolve().parent
main = root.parent / 'c3-holdout-v3'
repair = '--repair16k' in sys.argv
dest = root/'repair16k' if repair else root
ids = json.loads((root/'manifest.json').read_bytes())['ids']
assert len(ids)==len(set(ids))==24
rows = [json.loads(s) for s in (root/'rows.jsonl').read_text(encoding='utf8').splitlines() if s]
if repair:
    patched=[json.loads(s) for s in (dest/'rows.jsonl').read_text(encoding='utf8').splitlines() if s]
    rows=list({r['id']:r for r in rows+patched}.values())
assert {r['id'] for r in rows}==set(ids) and len(rows)==24
expected = {'infer':dest/'predictions.json', **{arm:main/(arm+'-predictions.json') for arm in ['candidate','mem0','recent','closed','release']}}
predictions={}
for arm,path in expected.items():
    data=json.loads(path.read_bytes()); predictions[arm]={r['id']:r['prediction'] for r in data if r['id'] in ids}
    assert set(ids)==set(predictions[arm]) and all(len(p)==1 for p in predictions[arm].values())
labels=(main/'gold.json').read_bytes()
assert hashlib.sha256(labels).hexdigest()=='ed7bb66f8d22ce0b78cd300820cb6a041418eef9434ee032d336a9ecb841bda5'
gold=json.loads(labels)
out={'n':24,'correct':{},'paired':{}}
correct={a:{i:p[i]==gold[i] for i in ids} for a,p in predictions.items()}
for a,v in correct.items():
    out['correct'][a]=sum(v.values())
    if a!='candidate':
        wins=sum(correct['candidate'][i] and not v[i] for i in ids)
        losses=sum(not correct['candidate'][i] and v[i] for i in ids)
        out['paired'][a]={'candidate_only':wins,'baseline_only':losses,'both_correct':sum(correct['candidate'][i] and v[i] for i in ids),'p_exact_two_sided':min(1,2*sum(comb(wins+losses,k) for k in range(min(wins,losses)+1))/2**(wins+losses))}
calls=[v for r in rows for v in r['audit']['llm']]
out['extraction']={'stored_total':sum(r['stored'] for r in rows),'scenes_empty_after_add':sum(not r['stored'] for r in rows),'scenes_with_context':sum(bool(r['context']) for r in rows),'embedding_requests':sum(r['audit']['embedCalls'] for r in rows),'provider_errors':sum(len(r['audit']['transportErrors']) for r in rows),'sdk_error_scenes':sum(bool(r['audit']['sdkErrors']) for r in rows),'completion_finish':dict(Counter(v['finish'] for v in calls)),'completion_shape':dict(Counter(v['shape'] for v in calls)),'calls':len(calls),'output_tokens':sum(v['tokens']['completion_tokens'] for v in calls)}
if repair: out['input_context_retested_scenes']=len(patched)
(dest/'summary.json').write_text(json.dumps(out,indent=2),encoding='utf8')
(dest/'paired-rows.json').write_text(json.dumps([{'id':i,**{a:correct[a][i] for a in expected}} for i in ids],indent=2),encoding='utf8')
print(json.dumps(out))
