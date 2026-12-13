import { chineseSpeakerTurn, utteranceSummary } from '../language/dialogue.js';
import { matchingParticipant, speechInterpretation } from './dialogue-perspective.js';
import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import type { Observation } from '../memory/types.js';
import type { TurnRead } from './types.js';

/** A single original can support a speaker's reported activity or attitude.
 * Require the exact speaker and a statement of the requested kind. */
export function singleSpeakerRecall(query: TurnRead, observations: Observation[]): Observation[] {
  if (observations.length !== 1) return [];
  const row = observations[0];
  const elapsed = Math.min(query.at, query.asOf ?? query.at) - row.at;
  if (
    elapsed < 0 ||
    elapsed > 30 * 60_000 ||
    sensitiveBoundaryInput(row.value) ||
    parseBoundaries(row.value).length
  )
    return [];
  const turn = chineseSpeakerTurn(row.value);
  if (!turn || turn.asks || /撤回|作废|取消|更正|说错|听说|据说|不再/u.test(turn.body)) return [];
  // In a private notebook containing one recent statement, “this passage”
  // can refer to that statement. An explicit name still has to match.
  if (query.audience?.length === 1 && query.audience[0] === query.subject) {
    const summary = utteranceSummary(query.text);
    if (summary) {
      return !summary.speaker || matchingParticipant(summary.speaker, [turn.speaker]) ? [row] : [];
    }
    const reference = speechInterpretation(query.text, [turn.speaker]);
    if (reference?.kind === 'last') return [row];
    if (reference?.kind === 'speaker' && /(?:表达|强调|说明|这句话)/u.test(query.text))
      return [row];
  }
  const question = query.text
    .trim()
    .replace(/^(?:请问|刚才|当时)/u, '')
    .replace(/[?？。]$/u, '');
  if (!question.startsWith(turn.speaker)) return [];
  const predicate = question
    .slice(turn.speaker.length)
    .replace(/^(?:的|当时|刚才|现在|这时候)+/u, '');
  const body = turn.body;
  if (
    /^(?:在|正在)?(?:做|忙|干|准备)(?:什么|啥)(?:呢)?$/u.test(predicate) &&
    /(?:我|我们|咱们)(?:今天|刚才|现在)?(?:正(?:在)?|在|忙着|打算|准备|计划|想去)[\p{Script=Han}]{2,}/u.test(
      body,
    )
  )
    return [row];
  if (
    /^(?:在|正在)?(?:寻找|找)(?:什么|啥)(?:呢)?$/u.test(predicate) &&
    /(?:我|我们)(?:正(?:在)?|在|想|要)?(?:寻找|找)[\p{Script=Han}]{2,}/u.test(body)
  )
    return [row];
  if (
    /^(?:(?:是)?什么(?:态度|看法)|(?:有何|有什么)(?:看法|意见))$/u.test(predicate) &&
    /(?:我|我们)(?:个人)?(?:觉得|认为|赞成|反对|同意|不赞成|不同意)/u.test(body)
  )
    return [row];
  return [];
}
