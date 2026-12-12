"""Run sealed retrieval in a new store and compare every RC11/RC12 reader request."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('archive', type=Path)
parser.add_argument('digest')
parser.add_argument('--retrieve-only', action='store_true')
parser.add_argument('--new-remote-report', type=Path)
args = parser.parse_args()
here = Path(__file__).resolve().parent
bench = here.parent
work = bench.parent / 'dist/c3-rc12-v10-verify'
work.mkdir(parents=True, exist_ok=True)
env = dict(os.environ, C3_BENCH_ROUND='10', C3_BENCH_WORKSPACE=str(work))
env.pop('C3_AUDIT_DIR', None)
sys.path.insert(0, str(bench/'c3-holdout-v7'))
from paired import compare


def get(path):
    return json.loads(path.read_bytes())


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def copy(name):
    (work/name).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(here/name, work/name)


def run(*cmd):
    return subprocess.run(list(map(str, cmd)), check=True, capture_output=True, env=env, encoding='utf8').stdout


old_sha = 'ef0d23eede0c2ffbeb7abc6392b50cd2da55136cfb0c1b2d37cb800aa89891e4'
assert args.digest != old_sha and re.fullmatch('[a-f0-9]{64}', args.digest)
assert digest(args.archive) == args.digest
for filename in ('blind.json','gold.json','protocol.json','reader-cache.jsonl','infer-manifest.json'):
    copy(filename)
for arm in ('closed','release','recent','mem0'):
    copy(arm+'-predictions.json')
    if arm != 'closed':
        copy(arm+'-ctx.json')
old_path, new_path = here/'candidate-ctx.json', work/'candidate-ctx.json'
print(run('node',bench/'c3-holdout-v4/retrieve.mjs','candidate',args.archive.resolve(),args.digest).strip())
old, new = get(old_path), get(new_path)
assert old['digest'] == old_sha and new['digest'] == args.digest
assert len(old['rows']) == len(new['rows']) == 96 and not new['transport']['errors']
if args.retrieve_only:
    print(new_path)
    sys.exit(0)

run('node',bench/'c3-holdout-v4/reader.mjs','candidate')
run(sys.executable,bench/'c3-holdout-v4/score.py')
scores = get(work/'metrics.json')
old_p, new_p = [get(p/'candidate-predictions.json') for p in (here, work)]
items = []
for a,b,left,right in zip(old['rows'],new['rows'],old_p,new_p,strict=True):
    assert a['id'] == b['id'] == left['id'] == right['id']
    same = left['key'] == right['key']
    assert same == (a['context'] == b['context'])
    if same:
        assert left == right
    items.append(dict(id=a['id'],same_retrieval_row=a==b,rc11_reader_sha256=left['key'],rc12_reader_sha256=right['key']))

# Score the fixed native baseline with the new candidate's own predictions. The
# full scorer verifies all three request bodies per scene and the reused writes.
for subdir in ('infer','infer-full'):
    for name in ('rows.jsonl','failed.jsonl','predictions.json'):
        if (here/subdir/name).exists():
            copy(Path(subdir)/name)
        else:
            assert not (work/subdir/name).exists()
run(sys.executable,here/'score-default.py',args.digest)
full = get(work/'default96.json')
subset = get(here/'infer-manifest.json')['ids']
rows = {r['id']:r for r in full['rows']}
native = [r for r in get(here/'infer/predictions.json') if r['id'] in subset]
assert len(native)==16 and all(rows[r['id']]['request_sha256']['infer_full']==r['key'] for r in native)
subset_correct = {a:[rows[i]['correct'][a] for i in subset] for a in ('candidate','infer_full')}

remote_script = bench/'c3-holdout-v5/remote-reader.mjs'
remote_old = json.loads(run('node',remote_script,'--request-hashes',old_path,old_sha))
remote_new = json.loads(run('node',remote_script,'--request-hashes',new_path,args.digest))
assert len(remote_old)==len(remote_new)==48
old_report = get(here/'remote-result.json')
reports = [p for p in (bench.parent/'dist/c3-remote-reader').glob('*/strict-score.json')
           if digest(p)==old_report['raw_report_sha256']]
assert len(reports)==1 and old_report['candidateSha256']==old_sha
answer_by_id = {r['id']:r for r in old_report['rows']}
for req in remote_old:
    base = reports[0].parent
    response = base/(req['hash']+'.json')
    invalid = base/'strict-invalid'/(req['hash']+'.json')
    assert response.exists() != invalid.exists()
    letter = get(response)['letter'] if response.exists() else None
    assert letter == answer_by_id[req['id']][req['arm']]
    if invalid.exists():
        assert get(invalid)['error']=='invalid-option'
if remote_old != remote_new and args.new_remote_report is None:
    sys.exit(f'Changed hosted request. Run --strict-score with {new_path} and {args.digest}, then pass --new-remote-report.')
remote = old_report
if args.new_remote_report:
    out = work/'remote-result.json'
    run(sys.executable,bench/'c3-holdout-v7/remote-score.py',args.new_remote_report,args.digest,
        '--candidate-context',new_path,'--output',out)
    remote = get(out)

result = dict(protocol_sha256=scores['protocol_sha256'], previous_sha256=old_sha, candidate_sha256=args.digest,
              scenes=len(items), identical_retrieval_rows=sum(r['same_retrieval_row'] for r in items),
              identical_local_requests=sum(r['rc11_reader_sha256']==r['rc12_reader_sha256'] for r in items),
              embedding_transport=new['transport'], correct={k:v['correct'] for k,v in scores['arms'].items()},
              primary_paired=scores['paired_vs_candidate']['mem0'],
              native_subset=dict(n=len(subset),correct={a:sum(v) for a,v in subset_correct.items()},
                                 paired=compare(subset_correct['candidate'],subset_correct['infer_full'])),
              native_full={k:full[k] for k in ('n','correct','paired_vs_candidate','extraction')},
              remote=dict(n=remote['sample'],total_arm_requests=len(remote_new),
                          identical_request_bodies=sum(a==b for a,b in zip(remote_old,remote_new,strict=True)),
                          reused_rc11_responses=args.new_remote_report is None,correct=remote['correct'],
                          report_sha256=remote['raw_report_sha256'],attempts=remote['attempts'],cache_hits=remote['cache_hits'],
                          invalid=remote['invalid'],paired=remote['paired'],requests=remote_new),
              rows=items)
(here/'verification.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:v for k,v in result.items() if k not in ('rows','remote','native_full')}))
