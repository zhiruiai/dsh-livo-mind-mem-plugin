import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import { chineseSpeakerTurn } from '../language/dialogue.js';
import { speakerLine } from '../language/speaker-line.js';
import type { Observation } from '../memory/types.js';
import { dialogueFocus } from './dialogue-focus.js';
import { rankStates } from './semantic.js';
import type { SemanticConfig } from './types.js';

const withdrawal = /撤回|收回|作废|说错|更正|口误|改为|改成|取消|不要再提|别再提|忘掉/u;
// A retrospective change of activity can itself be the requested event.
// Normalize only this construction for classification. The reader sees the original.
const stoppedActivity =
  /(?:于是|从此|后来|所以|因而|当时|决定|我就|就)不再(?=做|练|学|尝试|参加|从事|经营|演出)/gu;

// Explicitly asking what someone said requires that person's own utterance,
// even if a personal note or another speaker describes the same subject.
export function retrospectiveSpeaker(text: string): string | undefined {
  const match =
    /^(?:请问[，,]?\s*|还记得)?([\p{Script=Han}·]{2,5}?)(?:当时|当年|上次|那时|先前|以前|曾经|之前)(?:是怎么说|说|提|讲|谈|告诉)/u.exec(
      text.trim(),
    );
  if (!match || /[你我他她谁哪]|大家|对方|别人|有人|怎么|关于/u.test(match[1])) return;
  return match[1];
}

/** Resolve a question addressed to a particular speaker in a long transcript.
 * Only a topical statement by that speaker may be used as evidence. */
export async function historicalSpeakerPassage(
  text: string,
  observations: Observation[],
  semantic: SemanticConfig,
  signal?: AbortSignal,
): Promise<Observation[]> {
  const requestedSpeaker = retrospectiveSpeaker(text);
  if (observations.length <= 12 && !requestedSpeaker) return [];
  const subject = text.trim().replace(/^(?:请问|还记得|当时|之前|上次)[，,]?/u, '');
  const turns = observations.map((row) => speakerLine(row.value));
  const names = [...new Set(turns.flatMap((turn) => (turn ? [turn.speaker] : [])))];
  const named = requestedSpeaker
    ? names.filter((name) => name === requestedSpeaker)
    : names.filter(
        (name) => subject.startsWith(name) && (name.length > 1 || /^[男女]$/u.test(name)),
      );
  if (named.length !== 1 || names.some((name) => name !== named[0] && subject.includes(name)))
    return [];
  const [speaker] = named;
  if (
    !requestedSpeaker &&
    !/^(?:的|当|那|为|怎|提|说|讲|谈|回|认|选|决|何|是否|最后|后来|以前|曾经|上次)/u.test(
      subject.slice(speaker.length),
    )
  )
    return [];
  const focus = dialogueFocus(
    subject,
    [speaker],
    turns.flatMap((t) => (t?.speaker === speaker ? [t.body] : [])),
    false,
  );
  if (focus.missingEntity) return [];
  const eligible: Observation[] = [];
  for (const [index, row] of observations.entries()) {
    const turn = turns[index];
    // A later correction by the speaker may refer to an earlier statement
    // without repeating its topic. Do not search behind that correction.
    if (
      withdrawal.test(row.value) &&
      (!turn || turn.speaker === speaker || row.value.includes(speaker))
    )
      break;
    if (turn?.speaker !== speaker || turn.asks || !focus.hits(turn.body)) continue;
    if (
      !chineseSpeakerTurn(row.value.replace(stoppedActivity, '曾经'), true) ||
      sensitiveBoundaryInput(row.value) ||
      parseBoundaries(row.value).length
    )
      continue;
    eligible.push(row);
  }
  if (!eligible.length) return [];
  const ranked = await rankStates({ text, states: eligible, config: semantic, signal });
  const [first, second] = ranked ?? [];
  if (
    !first ||
    first.score < (semantic.evidenceMinScore ?? 0.5) ||
    (second && first.score - second.score < 0.04)
  )
    return [];
  const source = eligible.find((row) => row.key === first.key);
  return source ? [source] : [];
}
