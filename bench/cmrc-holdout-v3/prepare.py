"""Pre-register 128 new articles in sixteen libraries of eight. Score annotated source sentences."""
import hashlib
import json
from pathlib import Path
import re
import unicodedata
from tempfile import gettempdir
from urllib.request import urlopen

root=Path(__file__).resolve().parent
rev = 'c0eb1b6ba219847457e6af3180da722bbeb656af'
url = f'https://raw.githubusercontent.com/ymcui/cmrc2018/{rev}/squad-style-data/cmrc2018_dev.json'
expected = 'e9ff74231f05c230c6fa88b84441ee334d97234cbb610991cd94b82db00c7f1f'
sha = lambda b: hashlib.sha256(b).hexdigest()
p = Path(gettempdir()) / 'dsh-cmrc2018-c0eb1b6-dev.json'
if not p.exists():
    p.write_bytes(urlopen(url, timeout=45).read())
assert sha(p.read_bytes()) == expected
articles = json.loads(p.read_bytes())['data']
assert len(articles) == len({v['id'] for v in articles}) == 848

def signature(s):
    return sha(''.join(unicodedata.normalize('NFKC',s).casefold().split()).encode())
previous_ids=(root/'previous-sample-ids.json').read_bytes()
assert sha(previous_ids)=='93f7c7754f8808bbba3280ecaa7b216b61ada1fa2437f4f6818dd42a484de7c5'
old_ids=set(json.loads(previous_ids))
assert len(old_ids)==160
previous=[a for a in articles if str(a['id']) in old_ids]
seen_title={signature(a['title']) for a in previous}
seen_body={signature(a['paragraphs'][0]['context']) for a in previous}
chosen=[]
for a in sorted(articles,key=lambda a:sha(('dsh-cmrc2018-independent-v3/'+str(a['id'])).encode())):
    t,b=signature(a['title']),signature(a['paragraphs'][0]['context'])
    if str(a['id']) in old_ids or t in seen_title or b in seen_body:continue
    chosen.append(a)
    seen_title.add(t)
    seen_body.add(b)
    if len(chosen)==128:break
assert len(chosen)==128
inputs, gold, excluded = [], {}, []
for i in range(0,len(chosen),8):
    title = 'lib-'+str(i//8)
    records, questions = [], []
    for article in chosen[i:i+8]:
        pp, = article['paragraphs']
        context = pp['context']
        # Offsets are retained in the preparation step. No sentence carries a QA or gold label.
        boundaries = [0] + [m.end() for m in re.finditer(r'[。！？]+[”」』）]*',context)] + [len(context)]
        spans = []
        for begin,end in zip(boundaries,boundaries[1:]):
            if not context[begin:end].strip():
                continue
            rid= str(article['id'])+'/'+str(begin)
            records.append({'id':rid,'text':context[begin:end].strip()})
            spans.append((begin,end,rid))
        for q in pp['qas']:
            labelled = set()
            for a in q['answers']:
                start, text = a['answer_start'], a['text']
                if not text or context[start:start+len(text)] != text:
                    continue
                labelled.update(r for lo,hi,r in spans if lo<=start and start+len(text)<=hi)
            key = title+'#'+q['id']
            if not labelled:
                excluded.append(key)
                continue
            questions.append({'key':key,'question':q['question']})
            gold[key] = sorted(labelled)
    inputs.append({'title':title,'records':records,'questions':questions})
def save(name,value):
    data=json.dumps(value,ensure_ascii=False,separators=(',',':')).encode()
    (root/name).write_bytes(data)
    return sha(data)
manifest={'url':url,'revision':rev,'raw_sha256':expected,'split':'public dev',
          'selection':"First eligible 128 SHA256('dsh-cmrc2018-independent-v3/'+str(article.id)); excluded 160 prior articles by ID, normalized text, and title; groups of 8 articles",
          'primary':'annotated source-sentence Hit@2','secondary':'Hit@1','articles':len(chosen),
          'exclusions':'no exact single-sentence character-span match to any original reference',
          'excluded_ids':excluded,'scenes':len(inputs),'questions':len(gold),
          'turns':sum(len(s['records']) for s in inputs),
          'inputs_sha256':save('inputs.json',inputs),'gold_sha256':save('gold.json',gold)}

save('protocol.json',manifest)
print('n articles/scenes/questions/turns, inputs/gold',manifest['articles'],manifest['scenes'],manifest['questions'],manifest['turns'],manifest['inputs_sha256'],manifest['gold_sha256'])
