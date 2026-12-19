"""Run pinned upstream scorers on the saved, bounded responses. Python 3.12+."""
import contextlib
import hashlib
import io
import json
import random
import statistics
import sys
from pathlib import Path

import numpy as np

root = Path(sys.argv[1] if len(sys.argv) > 1 else "dist/int29")
systems = {"dsh": "caf0050715719380b4e6b4c32f273bd8b1d0956aa664c2a4d2c8bd1d539f7af3",
           "mem0": "3.3.1"}
upstream = {"evaluation.py": "8e3be5d57ff2ff9ec5cd05939592f468c5f3f1fd95d13e431932bdf6bf0fd6fd",
            "eval_utils.py": "c98b8d1096877a15aa755c9de44fe33c195298466a2eb6f3c0f9f6bde8c72349"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load(name, expected=None):
    data = (root / name).read_bytes()
    if expected and digest(data) != expected:
        raise ValueError(f"wrong dataset {name}")
    return json.loads(data)


def scorer(name, func):
    # Refuse to execute anything except the two reviewed, unmodified upstream files.
    data = (root / name).read_bytes()
    if digest(data) != upstream[name]:
        raise ValueError(f"wrong upstream version {name}")
    # The dormant BERTScore metric has an unconditional heavyweight dependency.
    code = data.decode().replace("from bert_score import score", "")
    namespace = {}
    exec(compile(code, name, "exec"), namespace)
    return namespace[func]


def ranked(name, arm, i):
    return load(f"{name}/{arm}/{systems[arm]}/{i}.json")


def ranking_hash(name, n, arm):
    rows = [[part["rows"] for part in ranked(name, arm, i)] for i in range(n)]
    return digest(json.dumps(rows, separators=(",", ":")).encode())


def compare(rows, metric, cluster):
    delta = [r["dsh"][metric] - r["mem0"][metric] for r in rows]
    groups = {}
    for row, value in zip(rows, delta):
        groups.setdefault(row[cluster], []).append(value)
    rng = random.Random(7231)
    # Equal size groups for the ten sampled conversations. For LongMemEval
    # preserve each question type's size by sampling questions within type.
    if cluster == "dialogue":
        assert {len(g) for g in groups.values()} == {10}
        means = [statistics.mean(g) for g in groups.values()]
        draws = [sum(rng.choices(means, k=10)) / 10 for _ in range(10000)]
    else:
        draws = [sum(sum(rng.choices(g, k=len(g))) for g in groups.values()) / len(delta)
                 for _ in range(10000)]
    draws.sort()
    return {arm: round(statistics.mean(float(r[arm][metric]) for r in rows), 6)
            for arm in systems} | {"delta": round(statistics.mean(delta), 6),
                                 "paired95": [round(draws[i], 6) for i in (249, 9749)]}


def longmem():
    cases = load("longmem.json", "d6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442")
    evaluate = scorer("eval_utils.py", "evaluate_retrieval")
    if not hasattr(np, "asfarray"):  # Removed in NumPy 2
        np.asfarray = lambda x: np.asarray(x, dtype=float)
    rows, user_rows = [], []
    for c in cases:
        if "_abs" in c["question_id"]:
            continue
        ids, gold = c["haystack_session_ids"], c["answer_session_ids"]
        history = [(i, t) for i, session in enumerate(c["haystack_sessions"]) for t in session
                   if t["role"] == "user" and t["content"].strip()]
        annotated = [j for j, (i, t) in enumerate(history)
                     if "answer" in ids[i] and t.get("has_answer")]
        # Match run_retrieval.py's session labels after excluding assistant-only targets.
        user_gold = sorted({ids[history[j][0]] for j in annotated})
        # Twelve histories reuse distractor IDs. Each relevant ID is unique.
        assert gold and all(ids.count(s) == 1 for s in gold)
        result = {"type": c["question_type"]}
        user = {"type": c["question_type"]}
        for arm in systems:
            part, = ranked("longmem", arm, len(rows))
            predictions, = part["rows"]
            assert len(predictions) <= 2 and all(t.startswith("t") for t in predictions)
            turn_ranks = [int(t[1:]) for t in predictions]
            sessions = dict.fromkeys(ids[history[j][0]] for j in turn_ranks)
            ranking = [ids.index(s) for s in sessions]
            any_hit, all_hit, ndcg = evaluate(ranking, gold, ids, k=2)
            result[arm] = {"any": any_hit, "all": all_hit, "ndcg": float(ndcg)}
            if annotated:
                user[arm] = {}
                for k in (1, 2):
                    any_hit, all_hit, ndcg = evaluate(ranking, user_gold, ids, k=k)
                    exact, _, _ = evaluate(turn_ranks, annotated, list(range(len(history))), k=k)
                    user[arm].update({f"sessionAny@{k}": any_hit, f"sessionAll@{k}": all_hit,
                                      f"sessionNdcg@{k}": float(ndcg), f"turnAny@{k}": exact})
        rows.append(result)
        if annotated:
            user_rows.append(user)
    assert len(cases) == 500 and len(rows) == 470 and len(user_rows) == 419
    return {"allAnswerSessions": {"n": len(rows), **{
                key: compare(rows, key, "type") for key in ("any", "all", "ndcg")}},
            "userTargets": {"n": len(user_rows), **{
                key: compare(user_rows, key, "type") for key in user_rows[0]["dsh"]}}}


def locomo():
    cases = load("locomo10.json", "79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4")
    evaluate = scorer("evaluation.py", "eval_question_answering")
    reader = load("reader.json")
    assert reader["systems"] == systems
    assert reader["requests"] == "344fed022f18a145b11259b7667e8794b540125dd2f2e0968f4ad5fdde090469"
    received = [json.loads(line) for line in (root / "first-answers.jsonl").read_bytes().splitlines()]
    assert len(received) == 200
    assert reader["requests"] == digest(json.dumps([r["request"] for r in received],
                                                   separators=(",", ":")).encode())
    answers = {(a["i"], a["j"], a["arm"]): a for a in received}
    assert len(answers) == 200
    items = {arm: [] for arm in systems}
    sampled, full, truncated = [], [], dict.fromkeys(systems, 0)
    for i, case in enumerate(cases):
        turns = [t["dia_id"] for k, sess in case["conversation"].items()
                 if k.startswith("session_") and k[8:].isdigit() for t in sess]
        qa = [q for q in case["qa"] if q["category"] != 5 and q["evidence"]
              and all(e in turns for e in q["evidence"])]
        selected = sorted(range(len(qa)), key=lambda j: digest(f"locomo-rc35/{i}/{j}".encode()))[:10]
        results = {arm: ranked("locomo", arm, i) for arm in systems}
        for j, q in enumerate(qa):
            row = {"type": q["category"], "dialogue": i}
            full.append(row)
            if j in selected:
                sampled.append(row)
            for arm in systems:
                part = results[arm]
                assert len(part) == 2 and all(len(p["rows"][j]) <= 1 for p in part)
                ids = [turns[int(t[1:])] for p in part for t in p["rows"][j]]
                response = ""
                if j in selected:
                    a = answers[i, j, arm]
                    assert str(q["category"]) == a["type"] and a["finish"] in ("stop", "length")
                    truncated[arm] += int(a["finish"] == "length")
                    response = a["answer"]
                # The upstream function looks at context[0] even for an empty result.
                # A nonmatching sentinel gives zero recall in that case.
                items[arm].append(dict(q, prediction=response, prediction_context=ids or ["-"]))
    assert len(full) == 1527 and len(sampled) == 100
    for arm in systems:
        with contextlib.redirect_stdout(io.StringIO()):
            scores, _, recalls = evaluate(items[arm])
        for row, score, recall in zip(full, scores, recalls, strict=True):
            row[arm] = {"f1": float(score), "recall": recall}
    types = {}
    for kind in range(1, 5):
        group = [r for r in sampled if r["type"] == kind]
        types[kind] = {"n": len(group), **{
            arm: round(statistics.mean(r[arm]["f1"] for r in group), 6)
            for arm in systems if group}}
    return {"n": len(full), "evidenceRecall": {
        arm: round(statistics.mean(r[arm]["recall"] for r in full), 6) for arm in systems},
        "qaSample": {"n": len(sampled), "f1": compare(sampled, "f1", "dialogue"),
                     "byCategory": types, "truncated": truncated, "reader": reader,
                     "answersSha256": digest((root / "first-answers.jsonl").read_bytes()),
                     "expectedGgufSha256": "b46661073c18e5b56a41fa320975f866a00def1ff08feef4718e013258896f8c"}}


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable Python assertions to verify inputs")
    result = {"upstream": upstream, "systems": systems,
              "rankingSha256": {name: {arm: ranking_hash(name, n, arm) for arm in systems}
                                for name, n in (("locomo", 10), ("longmem", 470))},
              "longmemSessionAtTwo": longmem(),
              "locomoOnePerSpeaker": locomo()}
    (root / "scorer-metrics.json").write_text(json.dumps(result, indent=2) + "\n",
                                               encoding="utf-8", newline="\n")
    print(json.dumps(result, indent=2))
