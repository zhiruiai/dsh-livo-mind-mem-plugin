"""Freeze one question per new dialogue, before evaluating a candidate."""
import hashlib
import json
from pathlib import Path
from tempfile import gettempdir
from urllib.request import urlopen

root = Path(__file__).resolve().parent
sha = lambda b: hashlib.sha256(b).hexdigest()
fixed = '1f41682ebb684d63afe7c583c8f38e137fc8a826'
url = f'https://raw.githubusercontent.com/nlpdata/c3/{fixed}/data/c3-d-test.json'
dest = Path(gettempdir()) / 'dsh-c3-d-test-1f41682e.json'
if not dest.exists():
    dest.write_bytes(urlopen(url, timeout=45).read())
assert sha(dest.read_bytes()) == 'e9920491b31f9d00ecf31e51727b495dd6b0d05f4a96f273a343e81b6775a8f0'
dialogs = json.loads(dest.read_bytes())
assert len(set(i for _,_,i in dialogs)) == len(dialogs) ==1627
normalize = lambda turns: sha(''.join(''.join(turns).split()).encode())
previous = (root/'previous-sample-ids.json').read_bytes()
assert sha(previous) == '71193e1149b9806c8a6ec754117cdcde7d9090c7e79c977ece65be3170a6b96b'
excluded, seen_text = map(set,zip(*json.loads(previous)))
assert len(excluded)==288
seed = 'dsh-c3-independent-v4/'
order = lambda key: sha((seed+key).encode())
sample, gold = [], {}
for turns, qs, did in sorted(dialogs,key=lambda d:order(d[2])):
    sig = normalize(turns)
    if did in excluded or sig in seen_text: continue
    seen_text.add(sig)
    i=min(range(len(qs)), key=lambda i: order(f'{did}/{i}'))
    q=qs[i]
    key=f'{did}/{i}'
    assert q['choice'].count(q['answer'])==1
    sample.append(dict(id=key,text=turns,query=q['question'],choices=q['choice']))
    gold[key]=chr(65+q['choice'].index(q['answer']))
    if len(sample)==160: break
assert len(sample)==160
def save(name, val):
    b=json.dumps(val,ensure_ascii=False,indent=2).encode()
    (root/name).write_bytes(b)
    return sha(b)
protocol=dict(url=url,revision=fixed,raw_sha256=sha(dest.read_bytes()),seed=seed,questions=160,
              exclusions='Prior 288 IDs and all whitespace-normalized transcripts; within-sample transcript deduplication',
              selection='First 160 eligible dialogues by SHA256(seed+dialogueID), first question by SHA256(seed+dialogueID/index)',
              primary='Exact option letter on published labels; one scene per subject and question',
              reader='Qwen2.5-1.5B-Instruct Q5_K_M CPU temperature=0 seed=42, max 2 sources x 160 Unicode characters',
              arms=['closed', 'release (0.13.0-rc.3)', 'mem0 (OSS 3.3.1, infer=false)', 'recent (last two original utterances)', 'candidate'],
              statistics='Paired exact McNemar, 2-sided; 10000 matched dialogue bootstrap draws, seed 20261209',
              inputSHA256=save('blind.json',sample),goldSHA256=save('gold.json',gold))
print(save('protocol.json',protocol),protocol['inputSHA256'],protocol['goldSHA256'])
