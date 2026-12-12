"""Score all fixed-sample arms and the exact matched-pair differences."""
from collections import Counter
from hashlib import sha256
from math import comb
from pathlib import Path
import csv
import json
import os
import random
import re

scripts = Path(__file__).resolve().parent
suite = os.environ.get('C3_BENCH_ROUND','4')
hashes = json.loads((scripts/'protocol-hashes.json').read_bytes())
assert suite in hashes
root = Path(os.environ.get('C3_BENCH_WORKSPACE',scripts.parent/f'c3-holdout-v{suite}'))
protocol_file = (root/'protocol.json').read_bytes()
assert sha256(protocol_file).hexdigest()==hashes[suite]
protocol = json.loads(protocol_file)
gold_file = root/'gold.json'
assert sha256(gold_file.read_bytes()).hexdigest()==protocol.get('gold_sha256',protocol.get('goldSHA256'))
gold = json.loads(gold_file.read_bytes())
blind_file=root/'blind.json'
assert sha256(blind_file.read_bytes()).hexdigest()==protocol.get('inputs_sha256',protocol.get('inputSHA256'))
sample=json.loads(blind_file.read_bytes())
allowed={r['id']:'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[:len(r['choices'])] for r in sample}
arms = ['closed','release','mem0','recent','candidate']
scores, predictions, totals, paired = {}, {}, {}, {}
for arm in arms:
    rows = json.loads((root/f'{arm}-predictions.json').read_bytes())
    assert {r['id'] for r in rows} == set(gold) and len(rows) == len(gold) == protocol['questions']
    assert all(len(r['prediction'])==1 and r['prediction'] in allowed[r['id']] for r in rows)
    if suite in ('7','8','9','10'):
        assert all(r['finish'] == 'stop' for r in rows)
    predictions[arm] = {r['id']: r for r in rows}
    scores[arm] = {r['id']: int(r['prediction']==gold[r['id']]) for r in rows}
    totals[arm] = dict(correct=sum(scores[arm].values()),n=len(gold),
                       finishes=dict(Counter(r['finish'] for r in rows)))
    if arm != 'closed':
        ctx = json.loads((root/f'{arm}-ctx.json').read_bytes())
        if arm != 'recent':
            assert ctx['transport']['errors']==0 and ctx['transport']['requests']>1
        assert len(ctx['rows'])==len(gold) and {r['id'] for r in ctx['rows']}==set(gold)
        totals[arm]['nonempty'] = sum(bool(r['context']) for r in ctx['rows'])
        if arm in ('release','candidate'):
            missing = [r for r in ctx['rows'] if not r['context']]
            totals[arm]['empty_no_stored_observation'] = sum(r['stored'] == 0 for r in missing)
            totals[arm]['empty_with_stored_observation'] = sum(r['stored'] > 0 for r in missing)
            totals[arm]['empty_decision_counts'] = dict(Counter(r.get('decision') or 'unspecified' for r in missing))
seen = {}
for rows in predictions.values():
    for r in rows.values():
        assert seen.setdefault(r['key'],r['prediction']) == r['prediction']
for arm in arms[:-1]:
    counts = Counter((scores['candidate'][i], scores[arm][i]) for i in gold)
    wins,losses = counts[1,0],counts[0,1]
    p = min(1,2*sum(comb(wins+losses,k) for k in range(min(wins,losses)+1))/(2**(wins+losses)))
    rng=random.Random(20261209)
    delta=[scores['candidate'][i]-scores[arm][i] for i in gold]
    boot=sorted(100*sum(rng.choices(delta,k=len(delta)))/len(delta) for _ in range(10000))
    paired[arm] = dict(wins=wins,losses=losses,both=counts[1,1],neither=counts[0,0],p=p,
                       delta_pp=100*sum(delta)/len(delta),ci95_pp=[boot[249],boot[9749]])
with (root/'questions.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w = csv.writer(f)
    w.writerow(['原题号','标准选项']+arms)
    for i, label in gold.items():
        w.writerow([i,label]+[predictions[arm][i]['prediction'] for arm in arms])
evidence={arm:{r['id']:r['context'] for r in json.loads((root/f'{arm}-ctx.json').read_bytes())['rows']} for arm in arms if arm!='closed'}
with (root/'audit.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f)
    w.writerow(['question_id','arm','correct','reader_request_sha256','input_turns','stored_observations_or_mem0_rows','decision','returned_source_ids','context_characters'])
    for arm in ('release','mem0','candidate','recent'):
        for r in json.loads((root/f'{arm}-ctx.json').read_bytes())['rows']:
            i=r['id']
            w.writerow([i,arm,scores[arm][i],predictions[arm][i]['key'],r.get('input_count'),r.get('stored'),r.get('decision'),','.join(r['ids']),len(r['context'])])
def group(keys):
    return dict(n=len(keys),correct={a:sum(scores[a][k] for k in keys) for a in arms})
subsets={
    k:group([i for i in gold if bool(evidence['candidate'][i])==v])
    for k,v in [('candidate_with_evidence',True),('candidate_without_evidence',False)]}
reference_name = {'4':'rc3','5':'rc4','6':'rc4','7':'rc6','8':'rc7','9':'rc9','10':'rc10'}[suite]
subsets['candidate_changed_from_'+reference_name]=group([i for i in gold if evidence['candidate'][i]!=evidence['release'][i]])
sizes={r['id']:len(r['text']) for r in sample}
for title,low,high in [('one_or_two_turns',0,2),('three_or_four_turns',3,4),('five_plus_turns',5,10**9)]:
    subsets[title]=group([i for i in gold if low<=sizes[i]<=high])
report=dict(arms=totals,paired_vs_candidate=paired,unique_requests=len(seen),subsets=subsets)
if suite!='4':
    report['protocol_sha256']=hashes[suite]
    for arm in ('candidate','release','mem0'):
        retrieval=json.loads((root/(arm+'-ctx.json')).read_bytes())
        report['arms'][arm]['embedding_transport']=retrieval['transport']
        if arm!='mem0':
            digest=retrieval['digest']
            assert re.fullmatch('[a-f0-9]{64}', digest)
            report['arms'][arm]['archive_sha256']=digest
    assert report['arms']['release']['archive_sha256']==protocol['release_sha256']
(root/'metrics.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(report))
