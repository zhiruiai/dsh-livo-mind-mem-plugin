import type { MemoryEngine } from '../memory/engine.js';
import type { Observation } from '../memory/types.js';
import type { RecallDecision, TurnRead } from './types.js';
import { requestsVerbatim } from '../language/chinese.js';
import { procedureException } from '../language/procedure-exceptions.js';
import { roleAssignment } from '../language/role-assignments.js';
import { labelRoute } from '../language/label-routing.js';
import { currentSetting } from '../language/current-settings.js';
import { pairedBinding } from '../language/paired-bindings.js';
import { thresholdRule } from '../language/threshold-rules.js';

// Consider all visible rows for ambiguous projects and competing assignments.
// A second, scoped database check vetoes a match if a required source was
// clipped or an inaccessible record might change the answer.
export function linkedRecall(engine: MemoryEngine, read: TurnRead, omitId?: string) {
  const text = read.text.trim();
  if (
    text.length > 150 ||
    !/谁|哪|何处|何时|几|什么|多少|多久/u.test(text) ||
    requestsVerbatim(text) ||
    read.speaker !== read.subject ||
    read.audience.length !== 1 ||
    read.audience[0] !== read.subject
  )
    return;
  const revision = engine.revision();
  const visible = engine.listObservations(read).filter((row) => row.id !== omitId);
  const link =
    currentSetting(text, visible) ??
    thresholdRule(text, visible) ??
    procedureException(text, visible) ??
    roleAssignment(text, visible) ??
    labelRoute(text, visible) ??
    pairedBinding(text, visible);
  if (!link || link === 'conflict') return link;
  const archive = engine.completeLookupSources(read, { anchors: link.anchors });
  if (
    !archive ||
    engine.revision() !== revision ||
    !link.evidence.every((source) =>
      archive.some(
        (row) => row.id === source.id && row.at === source.at && row.value === source.value,
      ),
    ) ||
    !link.evidence.some((row) => row.value.includes(link.answer))
  )
    return 'unavailable' as const;
  return link;
}

export function verifyLinkedAnswer(
  engine: MemoryEngine,
  read: TurnRead,
  evidence: RecallDecision['evidence'],
  messageId: string,
): string | null {
  const link = linkedRecall(engine, read, messageId);
  if (!link || typeof link === 'string' || evidence.length !== link.evidence.length) return null;
  const unchanged = link.evidence.every((row: Observation, index) => {
    const source = evidence[index];
    return (
      !source.excerpt &&
      source.sourceForm !== 'excerpt' &&
      row.id === source.id &&
      row.at === source.at &&
      row.value === source.text
    );
  });
  return unchanged ? link.answer : null;
}
