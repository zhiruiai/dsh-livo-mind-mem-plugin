"""Repeat the sealed RC9 run without modifying any RC8 result."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
repo = here.parent.parent
shared = here.parent/'c3-holdout-v4'
workspace = repo/'dist/c3-rc9-v8-verify'
workspace.mkdir(parents=True, exist_ok=True)
archive = Path(sys.argv[1]).resolve()
rc9_sha = '53d199086930966d049c0f7969552892113999e0956f9e41ee3b13f2a94fad59'
rc8_sha = '01a6ea4c57d733321fa84bf2dd3f3cd29ad0f28f3d65c4aaaddc34fa06b8ca39'
sha = lambda b: hashlib.sha256(b).hexdigest()
read = lambda p: json.loads(p.read_bytes())
assert sha(archive.read_bytes()) == rc9_sha
env = dict(os.environ, C3_BENCH_ROUND='8', C3_BENCH_WORKSPACE=str(workspace))
for name in ('blind.json','gold.json','protocol.json','reader-cache.jsonl'):
    shutil.copyfile(here/name,workspace/name)
for arm in ('closed','release','recent','mem0'):
    shutil.copyfile(here/f'{arm}-predictions.json',workspace/f'{arm}-predictions.json')
    if arm != 'closed':
        shutil.copyfile(here/f'{arm}-ctx.json',workspace/f'{arm}-ctx.json')
with TemporaryDirectory(dir=workspace) as tmp:
    subprocess.run(['node', str(shared/'retrieve.mjs'),'candidate',str(archive),rc9_sha],check=True,
                   env={**env, 'C3_AUDIT_DIR':tmp})
    generated = Path(tmp)/'candidate-ctx.json'
    dest = workspace/'candidate-ctx.json'
    if dest.exists():
        assert generated.read_bytes() == dest.read_bytes()
    else:
        shutil.copyfile(generated, dest)

def cache_size():
    return len((workspace/'reader-cache.jsonl').read_bytes().splitlines())


before = cache_size()
subprocess.run(['node',str(shared/'reader.mjs'),'candidate'],check=True,env=env)
after = cache_size()
subprocess.run([sys.executable,str(shared/'score.py')],check=True,env=env,stdout=subprocess.DEVNULL)
old, new = read(here/'candidate-ctx.json'), read(dest)
assert old['digest'] == rc8_sha and new['digest'] == rc9_sha
old_predictions = {row['id']:row for row in read(here/'candidate-predictions.json')}
new_predictions = {row['id']:row for row in read(workspace/'candidate-predictions.json')}
assert len(old['rows']) == len(new['rows']) == len(old_predictions) == len(new_predictions) == 96
audit = []
for a,b in zip(old['rows'],new['rows']):
    assert a['id'] == b['id']
    k = a['id']
    left,right = old_predictions[k],new_predictions[k]
    same = a['context'] == b['context']
    assert same == (left['key'] == right['key'])
    if same:
        assert left['prediction'] == right['prediction'] and left['finish'] == right['finish'] == 'stop'
    audit.append(dict(id=k, rc8_request_sha256=left['key'], rc9_request_sha256=right['key']))
full = read(workspace/'metrics.json')
original = read(here/'metrics.json')
equal_context = sum(a['context']==b['context'] for a,b in zip(old['rows'],new['rows']))
if equal_context == 96:
    assert original['paired_vs_candidate'] == full['paired_vs_candidate'] and after == before
result = dict(protocol_sha256=full['protocol_sha256'],original_archive_sha256=rc8_sha,archive_sha256=rc9_sha,
              candidate_context_sha256=sha(dest.read_bytes()),n=96,same_context=equal_context,
              same_audit_rows=sum(a==b for a,b in zip(old['rows'],new['rows'])),
              same_reader_request_sha256=sum(row['rc8_request_sha256']==row['rc9_request_sha256'] for row in audit),
              reader_requests_added=after-before,
              correct={k:v['correct'] for k,v in full['arms'].items()},paired_vs_mem0=full['paired_vs_candidate']['mem0'],
              embedding_transport=new['transport'],rows=audit)
remote_file = here/'rc9-remote-result.json'
if remote_file.exists():
    remote = read(remote_file)
    assert remote['complete'] and remote['candidateSha256']==rc9_sha and remote['protocolSha256']==full['protocol_sha256']
    result['independent_remote_rerun'] = {k:remote[k] for k in ('sample','correct','paired','invalid','unique_inputs','attempts','cache_hits')}
(here/'rc9-verification.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:v for k,v in result.items() if k!='rows'}))
