"""Read actual retrieved excerpts. Reuse only identical model requests across arms."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import random
import unicodedata
from urllib.request import Request, urlopen

root = Path(__file__).resolve().parent
protocol_bytes = (root / 'protocol.json').read_bytes()
assert sha256(protocol_bytes).hexdigest() == '13b0a61676ed282ce0173c62cfa6fb8ed9e417ebed10a32a69954eefc088df4d'
protocol = json.loads(protocol_bytes)

def read(name, digest=None):
    data = (root / name).read_bytes()
    assert digest is None or sha256(data).hexdigest() == digest
    return json.loads(data)

scenes = read('inputs.json', protocol['inputs_sha256'])
gold = read('gold.json', protocol['gold_sha256'])
reader_gold = read('reader-gold.json', protocol['reader_gold_sha256'])
sources = {q['key']: s for s in scenes for q in s['questions']}
questions = {q['key']: q['question'] for s in scenes for q in s['questions']}
assert len(questions) == len(gold) == 363 and len(reader_gold) == 96
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('arms', nargs='+', choices=['mem0', 'rc6', 'candidate'])
parser.add_argument('--candidate-sha')
parser.add_argument('--candidate-file', default='candidate.json')
parser.add_argument('--output', default='metrics.json')
args = parser.parse_args()
files = {'mem0':'mem0.json', 'rc6':'rc6/candidate.json', 'candidate':args.candidate_file}
expected = {'mem0':'mem0ai/oss@3.3.1','rc6':'a4f3ff718919e30a8ebc48aa50512c07d3300b82400f11a8bfd343baafbd1f41','candidate':args.candidate_sha}
cache_path = root / 'reader-cache.jsonl'
cache = {}
if cache_path.exists():
    for line in cache_path.read_bytes().splitlines():
        item=json.loads(line)
        cache[item['key']]=item['answer']

def normalized(s):
    return ''.join(c for c in unicodedata.normalize('NFKC', s).casefold()
                   if not c.isspace() and not unicodedata.category(c).startswith('P'))

def paired(metric, by_arm):
    a, b = by_arm['candidate'], by_arm['mem0']
    groups={}
    for key, value in a.items():
        groups.setdefault(key.split('#')[0],[]).append(value-b[key])
    rng=random.Random(20261212)
    stats=[(sum(group),len(group)) for group in groups.values()]
    samples=[]
    for _ in range(10000):
        batch=rng.choices(stats,k=len(stats))
        samples.append(100*sum(x[0] for x in batch)/sum(x[1] for x in batch))
    samples.sort()
    return dict(metric=metric,wins=sum(a[k]>v for k,v in b.items()),losses=sum(a[k]<v for k,v in b.items()),
                delta_pp=100*(sum(a.values())-sum(b.values()))/len(a),ci95_library_pp=[samples[249],samples[9749]])

with cache_path.open('a',encoding='utf-8') as log:
    scores={}
    for arm in args.arms:
        data=read(files[arm]); assert data['hash']==expected[arm] and data['inputs']==protocol['inputs_sha256']
        assert all(data['transport'][k]==0 for k in ('non2xx','fetchErrors','bodyErrors')) and data['transport']['requests']>1
        rows={r['key']:r for r in data['rows']}; assert set(rows)==set(gold) and len(rows)==len(data['rows'])
        matches={}; hits={}; first_hits={}; hashes={}
        for key,row in rows.items():
            ids,quotes=row['ids'],row['quotes']
            assert len(ids)==len(quotes)<=2 and len(set(ids))==len(ids)
            source={r['id']:r['text'] for r in sources[key]['records']}
            assert all(0<len(q)<=160 and q in source[i] for i,q in zip(ids,quotes))
            hits[key]=int(bool(set(ids)&set(gold[key])))
            first_hits[key]=int(bool(set(ids[:1])&set(gold[key])))
            if key not in reader_gold:
                continue
            request={'model':'qwen-1.5b','temperature':0,'seed':42,'max_tokens':96,'stream':False,
                     'messages':[{'role':'system','content':'只根据给出的资料回答。仅输出最简短、完整的原文答案，不加解释；资料不足就回答不知道。'},
                                 {'role':'user','content':'资料：\n'+'\n'.join(quotes)+'\n\n问题：'+questions[key]}]}
            body=json.dumps(request,ensure_ascii=False,separators=(',',':')).encode()
            token=sha256(body).hexdigest(); hashes[key]=token
            if token not in cache:
                req=Request('http://127.0.0.1:19942/v1/chat/completions',data=body,headers={'Content-Type':'application/json'})
                with urlopen(req,timeout=240) as r: choice=json.load(r)['choices'][0]
                assert choice['finish_reason'] in ('stop','length')
                answer=choice['message']['content'] if choice['finish_reason']=='stop' else ''
                log.write(json.dumps(dict(key=token,answer=answer),ensure_ascii=False)+'\n'); log.flush(); cache[token]=answer
            matches[key]=int(normalized(cache[token]) in {normalized(a) for a in reader_gold[key]})
        scores[arm]=dict(artifact=data['hash'],hit1=first_hits,hit2=hits,em=matches,request_hashes=hashes)
    if set(scores)==set(files):
        result={'protocol_sha256':sha256(protocol_bytes).hexdigest(),'articles':96,'libraries':12,
                'retrieval_questions':len(gold),'qa_questions':len(reader_gold),'reader':'Qwen2.5-1.5B-Instruct Q5_K_M',
                'arms':{a:{'artifact':v['artifact'],'hit_at_1':sum(v['hit1'].values()),'hit_at_2':sum(v['hit2'].values()),'exact_match':sum(v['em'].values())} for a,v in scores.items()},
                'candidate_vs_mem0':{m:paired(m,{a:v[m] for a,v in scores.items()}) for m in ('hit1','hit2','em')},
                'rows':{a:{k:{'hit1':v['hit1'][k],'hit2':v['hit2'][k],**({'em':v['em'][k],'request_sha256':v['request_hashes'][k]} if k in reader_gold else {})} for k in gold} for a,v in scores.items()}}
        (root/args.output).write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
        print(result['arms'],result['candidate_vs_mem0'])
    else:
        print('Prepared reader calls for', ', '.join(scores),flush=True)
