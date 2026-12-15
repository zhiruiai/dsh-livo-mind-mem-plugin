export function paired(rows) {
  const candidateOnly = rows.filter((r) => r.candidate.correct && !r.mem0.correct).length;
  const referenceOnly = rows.filter((r) => !r.candidate.correct && r.mem0.correct).length;
  const bothCorrect = rows.filter((r) => r.candidate.correct && r.mem0.correct).length;
  const bothWrong = rows.length - candidateOnly - referenceOnly - bothCorrect;
  const n = candidateOnly + referenceOnly;
  let sum = 1,
    term = 1;
  for (let k = 1; k <= Math.min(candidateOnly, referenceOnly); k++) {
    term *= (n - k + 1) / k;
    sum += term;
  }
  return {
    candidateOnly,
    referenceOnly,
    bothCorrect,
    bothWrong,
    exactTwoSidedP: Math.min(1, (2 * sum) / 2 ** n),
  };
}
