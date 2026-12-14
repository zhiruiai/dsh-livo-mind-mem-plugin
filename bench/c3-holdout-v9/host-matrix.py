"""Run the real Windows DSH entry points on a single frozen package.

Pass an archive, its SHA-256, the two installed CLI bin.js paths, and a new
report path. Local BGE and Qwen must be running at their documented ports.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import time

parser = argparse.ArgumentParser(description=__doc__)
for arg in ('archive', 'sha', 'dsh_rc1', 'dsh_rc5', 'report'):
    parser.add_argument(arg)
parser.add_argument('--workers', type=int, choices=range(1, 5), default=4,
                    help='Maximum simultaneous host checks sharing a local reader')
parser.add_argument('--sodu', action='store_true', help='Run Chinese behavior checks with the designated sodu-prd-medium gateway')
args = parser.parse_args()
if args.sodu:
    # Hosted readers validate the explicit URL before constructing any request.
    assert os.environ.get('SODU_BASE_URL'), 'Set SODU_BASE_URL in the calling process'
    assert os.environ.get('SODU_API_KEY') and os.environ.get('SODU_MODEL') == 'sodu-prd-medium'
repo = Path(__file__).resolve().parents[2]
archive = Path(args.archive).resolve()
assert sha256(archive.read_bytes()).hexdigest() == args.sha
out = Path(args.report).resolve()
assert not out.exists()
hosts = {'0.2.2-rc.1': args.dsh_rc1, '0.2.2-rc.5': args.dsh_rc5}
for version, cli in hosts.items():
    assert subprocess.check_output(['node', cli, '--version'], text=True).strip() == version
scripts = {
    'headless': 'scripts/harness-smoke.mjs',
    'web': 'scripts/web-smoke.mjs',
    'chinese': 'scripts/chinese-dialogue-smoke.mjs',
    'followups': 'scripts/chinese-dialogue-smoke.mjs',
    'notebook': 'scripts/chinese-dialogue-smoke.mjs',
    'contacts': 'bench/perltqa-rc8/host-controls.mjs',
}


def run(task):
    version, kind = task
    cmd = ['node', scripts[kind]]
    if kind != 'headless':
        cmd.append(str(archive))
    if kind == 'contacts':
        contacts = out.with_name(out.stem + '-contacts-' + version + '.json')
        assert not contacts.exists()
        cmd += [args.sha, str(contacts)]
    if kind in ('followups','notebook'):
        cmd.append('--' + kind)
    if args.sodu and kind in ('contacts', 'chinese', 'followups', 'notebook'):
        cmd.append('--sodu')
    start = time.monotonic()
    p = subprocess.run(cmd, cwd=repo, env={**os.environ, 'DSH_CLI_JS': hosts[version],
                       'DSH_SMOKE_PACKAGE': str(archive)}, capture_output=True,
                       timeout=1500, encoding='utf-8', errors='replace')
    rows = []
    for line in p.stdout.splitlines():
        if line.startswith('{'):
            row = json.loads(line)
            if 'prompt' in row:
                rows.append(row)
    if kind in ('contacts', 'chinese', 'followups', 'notebook'):
        expected = {'contacts': 14, 'chinese': 9, 'followups': 20, 'notebook': 9}[kind]
        correct = sum(r.get('pass', r.get('ok', r.get('answerOk', False))) and
                      r.get('evidenceOk', True) for r in rows)
        if kind == 'chinese':
            # This script prints each response, then asserts its own rubric.
            correct = len(rows) if p.returncode == 0 else None
        raw = {'passed': correct, 'expected': expected, 'turns': rows}
        ok = p.returncode == 0 and correct == len(rows) == expected
    else:
        raw = {'assertions': [l for l in p.stdout.splitlines() if l.startswith('PASS')]}
        ok = p.returncode == 0
    record = dict(cli=version, test=kind, ok=ok, exitCode=p.returncode,
                  seconds=round(time.monotonic() - start, 2), **raw)
    print(version, kind, ok, raw.get('passed', ''), flush=True)
    return record


tasks = [(v, kind) for kind in scripts for v in hosts]
with ThreadPoolExecutor(max_workers=args.workers) as pool:
    result = list(pool.map(run, tasks))
with out.open('x', encoding='utf-8', newline='\n') as f:
    json.dump({'archive': archive.name, 'sha256': args.sha,
               'behaviorReader': 'sodu-prd-medium' if args.sodu else 'qwen-1.5b',
               'node': subprocess.check_output(['node', '--version'], text=True).strip(),
               'matrix': result}, f, ensure_ascii=False, indent=2)
    f.write('\n')
raise SystemExit(0 if all(r['ok'] for r in result) else 1)
