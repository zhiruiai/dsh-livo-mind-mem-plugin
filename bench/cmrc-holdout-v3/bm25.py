"""Supplemental no-training BM25 retrieval baseline on the frozen libraries."""
from collections import Counter
from hashlib import sha256
from math import log1p
from pathlib import Path
import json
import re
import unicodedata

root = Path(__file__).resolve().parent
data = (root/'inputs.json').read_bytes()
digest = sha256(data).hexdigest()
assert digest == '679e2a52a8047fe24d74a03a73024b2ea505b3902a71fd25c995ec4acd41063d'
han = r'[\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U0003134f]+'
pattern = re.compile(han + r'|[a-z0-9]+')

def tokenize(value):
    for block in pattern.findall(unicodedata.normalize('NFKC',value).casefold()):
        if block.isascii():
            yield block
        else:
            yield from block
            yield from (block[i:i+2] for i in range(len(block)-1))

rows, stats = [], []
for scene in json.loads(data):
    docs = [(r['id'],Counter(tokenize(r['text']))) for r in scene['records']]
    count = len(docs)
    lengths = [sum(terms.values()) for _,terms in docs]
    avg_len = sum(lengths)/count
    df = Counter(term for _,terms in docs for term in terms)
    idf = {term:log1p((count-freq+0.5)/(freq+0.5)) for term,freq in df.items()}
    k1, b = 1.2, 0.75
    for q in scene['questions']:
        query = sorted(set(tokenize(q['question'])))
        ranking = []
        for (rid,terms),length in zip(docs,lengths):
            norm = k1*(1-b+b*length/avg_len)
            score = sum(idf[t]*terms[t]*(k1+1)/(terms[t]+norm) for t in query if t in terms)
            ranking.append((rid,score))
        # Python stable sorting resolves equal scores in source order.
        ranking.sort(key=lambda row:-row[1])
        rows.append({'key':q['key'],'ids':[rid for rid,_ in ranking[:2]]})
    stats.append({'scene':scene['title'],'input':count,'stored':count})
(root/'bm25.json').write_text(json.dumps(dict(arm='bm25',hash=sha256(Path(__file__).read_bytes()).hexdigest(),inputs=digest,rows=rows,stats=stats)),encoding='utf8')
print(len(rows),'queries',len(stats),'libraries')
