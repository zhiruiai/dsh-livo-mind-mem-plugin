// Shared rubric for functional tests that expect the Chinese reader to
// withhold an unsupported answer. Exact-answer fixtures retain their own rules.
export function noEvidence(answer) {
  if (/但|不过|可是|然而|我猜|可能是|大概是|应该是|其实是/u.test(answer)) return false;
  const clauses = answer.trim().split(/[。！？.!?，,；;\n]+/u).map(s => s.trim()).filter(Boolean);
  const absence = /不知道|不(?:太)?清楚|不确定|不记得|无法(?:确定|判断|得知|确认|回答|查到|找到)|不能确定|未(?:知|提|提供|找到|说明)|(?:没有|未有).{0,22}(?:记忆|信息|记录|提到|提及|证据)|^(?:目前|暂时)?(?:没有|缺乏|缺少|无)(?:可靠|足够|充分|相关)?依据$|请.{0,12}(?:说明|提供|补充|明确)/u;
  const heading = /^(?:根据|依据|据)(?:当前|现有|已有|提供的|这段)?(?:记忆|信息|对话|记录|上下文)$/u;
  return clauses.some(s => absence.test(s)) && clauses.every(s => absence.test(s) || heading.test(s));
}
