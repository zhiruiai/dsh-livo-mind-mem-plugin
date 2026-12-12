"""Verify and summarize a sealed paired remote run without publishing model text."""
import argparse
import hashlib
import json
import os
from pathlib import Path

from paired import compare

parser = argparse.ArgumentParser()
parser.add_argument('report', type=Path)
parser.add_argument('candidate_sha256')
parser.add_argument('--candidate-context', type=Path)
parser.add_argument('--output', type=Path)
args = parser.parse_args()
suite = os.environ.get('C3_BENCH_ROUND', '7')
assert suite in ('7','8','9','10')
here = Path(__file__).resolve().parent.parent / ('c3-holdout-v'+suite)
sha = lambda data: hashlib.sha256(data).hexdigest()


def frozen(filename, digest):
    data = (here / filename).read_bytes()
    assert sha(data) == digest, filename
    return json.loads(data)


protocol_sha = json.loads((here.parent/'c3-holdout-v4/protocol-hashes.json').read_bytes())[suite]
protocol = frozen('protocol.json', protocol_sha)
ids = frozen('manifest.json', protocol['subset_sha256'])['ids']
gold = frozen('gold.json', protocol['gold_sha256'])
allowed = {q['id']: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[:len(q['choices'])]
           for q in frozen('blind.json', protocol['inputs_sha256'])}
report_bytes = args.report.read_bytes()
report = json.loads(report_bytes)
assert report['protocolSha256'] == protocol_sha and report['manifestSha256'] == protocol['subset_sha256']
assert report['complete'] and report['mode'] == '--strict-score' and report['model'] == 'sodu-prd-medium'
assert len(args.candidate_sha256) == 64 and report['candidateSha256'] == args.candidate_sha256
assert json.loads((args.candidate_context or here/'candidate-ctx.json').read_bytes())['digest'] == args.candidate_sha256
if args.candidate_context:
    assert args.output and args.output.resolve() != (here/'remote-result.json').resolve()
assert not report['errors'] and report['sample'] == len(ids) == (32 if suite=='8' else 24)
assert len(ids) <= report['valid'] + report['invalidUnique'] == report['attempts'] + report['cacheHits'] <= 2 * len(ids)
rows = report['rows']
assert [r['id'] for r in rows] == ids
correct = {}
for arm in ('candidate', 'mem0'):
    assert all(row[arm] is None or (len(row[arm]) == 1 and row[arm] in allowed[row['id']]) for row in rows)
    assert report['invalid'][arm] == sum(row[arm] is None for row in rows)
    correct[arm] = [r[arm] == gold[r['id']] for r in rows]
    assert sum(correct[arm]) == report['correct'][arm]
paired = compare(correct['candidate'], correct['mem0'])
assert list(report['paired'][key] for key in ('candidateOnly','mem0Only','both','neither')) == [
    paired[key] for key in ('candidate_only','baseline_only','both_correct','neither_correct')]
result = {k: report[k] for k in ('mode','model','candidateSha256','protocolSha256','manifestSha256',
                                  'sample','valid','invalidUnique','invalid','correct','rows')}
result.update(complete=True, unique_inputs=report['valid']+report['invalidUnique'], errors=report['errors'],
              paired=paired, raw_report_sha256=sha(report_bytes))
if suite in ('8','9','10'):
    result.update(attempts=report['attempts'],cache_hits=report['cacheHits'])
(args.output or here/'remote-result.json').write_text(json.dumps(result, indent=2)+'\n', encoding='utf8')
print(json.dumps({k: result[k] for k in ('sample','correct','invalid','paired','unique_inputs')}))
