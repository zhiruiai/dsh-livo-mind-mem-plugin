"""Per-question gold source retrieval and paired cluster bootstrap."""
import argparse
import csv
import hashlib
import json
import random
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('run_dir',type=Path)
parser.add_argument('--output-dir',type=Path,help='Read candidate.json and write metrics here when replaying frozen data')
parser.add_argument('--prior-candidate',type=Path,help='An independently frozen rc.1 prediction file for matched comparison')
args = parser.parse_args()
root = args.run_dir.resolve()
out=args.output_dir.resolve() if args.output_dir else root
def path_for(filename):
    if filename=='rc1.json' and args.prior_candidate:
        return args.prior_candidate.resolve()
    return (out if filename=='candidate.json' else root)/filename
read = lambda filename: json.loads(path_for(filename).read_bytes())
sha = lambda filename: hashlib.sha256(path_for(filename).read_bytes()).hexdigest()
protocol = read('protocol.json')
assert sha('gold.json') == protocol['gold_sha256']
assert sha('inputs.json') == protocol['inputs_sha256']
gold, scenes = read('gold.json'),read('inputs.json')
groups = [[q['key'] for q in s['questions']] for s in scenes]
arms = ('release','candidate','mem0','bm25') + (('rc1',) if args.prior_candidate else ())
results, by_key = {}, {k:{} for k in gold}
for arm in arms:
    path=arm+'.json'
    result=read(path)
    assert result['inputs']==protocol['inputs_sha256'] and result['arm']==('candidate' if arm=='rc1' else arm)
    if arm != 'bm25':
        audit=result['transport']
        assert audit['requests']>1 and audit['non2xx']+audit['fetchErrors']+audit['bodyErrors']==0
    if arm=='rc1':
        assert result['hash']=='30134f75bdee811b770a7b96367b41ba6a754cef1a21a603235f4e39a8172b2f'
    assert len(result['rows'])==len(gold)==len({row['key'] for row in result['rows']})
    for row in result['rows']:
        key,ids=row['key'],row['ids']
        assert key in gold and len(ids)==len(set(ids))<=2
        by_key[key][arm]=[int(bool(set(ids[:limit]) & set(gold[key]))) for limit in [1,2]]
    results[arm]={
        'artifact':result['hash'],'prediction_sha256':sha(path),
        'local_embedding_transport':result.get('transport'),
        'retrieved_at_least_one':sum(bool(row['ids']) for row in result['rows']),
        'stored_observations_or_mem0_rows':sum(s['stored'] for s in result['stats']),
        'hit_at_1':sum(x[arm][0] for x in by_key.values()),
        'hit_at_2':sum(x[arm][1] for x in by_key.values()),
    }
    if arm in ('release','candidate'):
        by_scene={s['scene']:set(s['observationIds']) for s in result['stats']}
        incorrect=[k for k,v in by_key.items() if not v[arm][1]]
        missing=sum(not (set(gold[k]) & by_scene[k.partition('#')[0]]) for k in incorrect)
        results[arm]['top2_miss_with_gold_absent_from_visible_observations']=missing
        results[arm]['top2_miss_with_gold_in_visible_observations']=len(incorrect)-missing
def paired(base, level):
    scores={k:x['candidate'][level]-x[base][level] for k,x in by_key.items()}
    totals=[(len(keys),sum(scores[k] for k in keys)) for keys in groups]
    # Draw whole scene / eight-article libraries, preserving within-group dependence.
    rng=random.Random(20261208)
    deltas=[]
    for _ in range(10000):
        sample=rng.choices(totals,k=len(totals))
        deltas.append(sum(y for _,y in sample)*100/sum(n for n,_ in sample))
    deltas.sort()
    return {'wins':sum(x==1 for x in scores.values()),
            'losses':sum(x==-1 for x in scores.values()),
            'ties':sum(x==0 for x in scores.values()),
            'delta_pp':sum(scores.values())*100/len(scores),
            'ci95_percentile_pp':[deltas[249],deltas[9749]]}
report = {'protocol':protocol,'primary':'source Hit@2', 'questions':len(gold),'arms':results,
          'bootstrap':'10000 paired draws of complete scenes/libraries, fixed 20261208; percentile intervals',
          'candidate_deltas':{base:{f'hit_at_{level+1}':paired(base,level) for level in [0,1]}
                              for base in arms if base!='candidate'}}
old_order={r['key']:r['ids'] for r in read('release.json')['rows']}
new_order={r['key']:r['ids'] for r in read('candidate.json')['rows']}
report['vs_release_changed']={
    'ordered_source_ids_changed':sum(new_order[k]!=v for k,v in old_order.items()),
    'source_set_changed':sum(set(new_order[k])!=set(v) for k,v in old_order.items()),
    'hit1_changed':sum(v['release'][0]!=v['candidate'][0] for v in by_key.values()),
    'hit2_changed':sum(v['release'][1]!=v['candidate'][1] for v in by_key.values()),
}
if args.prior_candidate:
    prior={r['key']:r['ids'] for r in read('rc1.json')['rows']}
    report['vs_rc1_changed']={
        'ordered_source_ids_changed':sum(new_order[k]!=v for k,v in prior.items()),
        'source_set_changed':sum(set(new_order[k])!=set(v) for k,v in prior.items()),
        'hit1_changed':sum(v['rc1'][0]!=v['candidate'][0] for v in by_key.values()),
        'hit2_changed':sum(v['rc1'][1]!=v['candidate'][1] for v in by_key.values()),
    }
(out/'metrics.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
with (out/'questions.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f)
    w.writerow(['question_id','gold_utterance_ids']+[arm+f'_hit{n}' for arm in arms for n in [1,2]])
    for key,x in by_key.items():
        w.writerow([key,' '.join(gold[key])]+[hit for arm in arms for hit in x[arm]])
print(json.dumps({'n':len(gold),'arms':results,'deltas':report['candidate_deltas']}))
