"""Paired scene-level estimates. The bootstrap seed is fixed by protocol."""
from math import comb
from random import Random


def compare(candidate, baseline):
    assert len(candidate) == len(baseline) and candidate
    differences = [int(a) - int(b) for a, b in zip(candidate, baseline)]
    wins, losses = differences.count(1), differences.count(-1)
    discordant = wins + losses
    p = 2 * sum(comb(discordant, i) for i in range(min(wins, losses) + 1)) / 2**discordant
    n = len(differences)
    rng = Random(20261209)
    bootstrap = sorted(100 * sum(rng.choices(differences, k=n)) / n for _ in range(10000))
    return dict(candidate_only=wins, baseline_only=losses,
                both_correct=sum(a and b for a, b in zip(candidate, baseline)),
                neither_correct=sum(not a and not b for a, b in zip(candidate, baseline)),
                p_exact_two_sided=min(1, p), delta_pp=100 * sum(differences) / n,
                ci95_pp=[bootstrap[249], bootstrap[9749]])
