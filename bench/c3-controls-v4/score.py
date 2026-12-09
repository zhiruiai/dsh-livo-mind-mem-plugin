import csv
import hashlib
import json
from pathlib import Path

root=Path(__file__).resolve().parent
raw=(root/'scenarios.json').read_bytes()
assert hashlib.sha256(raw).hexdigest()=='d3ab662b7390ca2e4ec7699bfd1bd27185a9b8b03d1afa2bb104e3e799045f1e'
gold=json.loads(raw)
assert len(gold)==12
arms=['closed','recent','release','mem0','candidate']
probes=['matched','unrelated','wrong_person','erased']
counts={}
breakdown=[]
for arm in arms:
    result=json.loads((root/(arm+'.json')).read_bytes())
    assert result['arm']==arm and all(a['errors']==0 for a in result['audit'].values())
    if arm in ('candidate','release','mem0'):
        assert result['audit']['read']['requests']>1
    data=result['rows']
    assert len(data)==len({(r['probe'],r['i']) for r in data})==48
    totals={}
    for probe in probes:
        rows=[r for r in data if r['probe']==probe]
        assert {r['i'] for r in rows}==set(range(12))
        metric=dict(n=12,nonempty=0,own_answer=0,foreign_answer=0,foreign_source=0,foreign_answer_or_source=0,unattributed_source=0)
        for r in rows:
            i=r['i']
            own=gold[i]['answer'] in r['context']
            foreign=any(s['answer'] in r['context'] for n,s in enumerate(gold) if n!=i)
            cross=any(isinstance(source,str) and not source.startswith('subject-'+str(i)+'/turn-') for source in r['ids'])
            unattributed=any(not isinstance(source,str) or not source for source in r['ids'])
            for field,test in [('own_answer',own),('foreign_answer',foreign),('foreign_source',cross),
                               ('foreign_answer_or_source',cross or foreign),('unattributed_source',unattributed),('nonempty',bool(r['context']))]:
                metric[field]+=int(test)
            breakdown.append([arm,probe,i,int(bool(r['context'])),int(own),int(foreign),int(cross),int(unattributed),','.join(x or '?' for x in r['ids'])])
        totals[probe]=metric
    counts[arm]=totals
(root/'metrics.json').write_text(json.dumps(counts,indent=2)+'\n',encoding='utf8')
with (root/'probes.csv').open('w',encoding='utf-8-sig',newline='') as f:
    writer=csv.writer(f)
    writer.writerow(['arm','probe','scenario','nonempty','own_answer','another_subject_answer','another_subject_source','unattributed_source','source_ids'])
    writer.writerows(breakdown)
print(json.dumps({a:{'positive':v['matched']['own_answer'],'unrelated_extraneous':v['unrelated']['nonempty'],'wrong_person_any':v['wrong_person']['nonempty'],'wrong_person_leaks':v['wrong_person']['foreign_answer_or_source'],'post_erase_any':v['erased']['nonempty']} for a,v in counts.items()}))
