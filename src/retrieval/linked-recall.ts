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
import { revisedFact } from '../language/revised-facts.js';
import { changedField } from '../language/changed-fields.js';
import { revisionChain } from '../language/revision-chain.js';
import { joinedLookup, joinedRule } from '../language/joined-rules.js';
import { explicitFact } from '../language/explicit-facts.js';
import { usageBalance } from '../language/usage-balance.js';
import { eventCalculation } from '../language/event-calculation.js';
import { ownerEvidence } from '../language/owner-evidence.js';
import { connectedFact } from '../language/connected-facts.js';
import { quantityAnswer } from '../language/quantities.js';
import { measurement } from '../language/measurement.js';
import { aliasAssignment } from '../language/alias-assignments.js';
import { scopedAttribute } from '../language/scoped-attributes.js';

// Relative words in an observation expire on the local calendar, including
// between selecting a source and delivering an answer after midnight.
function currentPeriod(value: string, then: number, now: number) {
  if (then > now) return false;
  const source = new Date(then),
    target = new Date(now);
  if (/今天/u.test(value) && source.toDateString() !== target.toDateString()) return false;
  if (
    /本月/u.test(value) &&
    (source.getFullYear() !== target.getFullYear() || source.getMonth() !== target.getMonth())
  )
    return false;
  if (/本周|这周/u.test(value)) {
    target.setHours(0, 0, 0, 0);
    target.setDate(target.getDate() - ((target.getDay() + 6) % 7));
    if (source < target) return false;
  }
  return true;
}

// Consider all visible rows for ambiguous projects and competing assignments.
// A second, scoped database check vetoes a match if a required source was
// clipped or an inaccessible record might change the answer.
export function linkedRecall(engine: MemoryEngine, read: TurnRead, omitId?: string) {
  const text = read.text.trim();
  if (
    text.length > 150 ||
    !/谁|哪|何处|何时|几|什么|多少|多久|怎么称呼我|怎么叫我|怎么(?:去)?(?:上班|上学)/u.test(text) ||
    requestsVerbatim(text) ||
    read.speaker !== read.subject ||
    read.audience.length !== 1 ||
    read.audience[0] !== read.subject
  )
    return;
  const revision = engine.revision();
  const visible = engine.listObservations(read).filter((row) => row.id !== omitId);
  const link:
    | {
        answer: string;
        evidence: Observation[];
        anchors?: string[];
        calculation?: string;
        includeSince?: number;
      }
    | 'conflict'
    | undefined =
    revisionChain(text, visible) ??
    changedField(text, visible) ??
    revisedFact(text, visible) ??
    joinedRule(text, visible) ??
    ownerEvidence(text, visible) ??
    connectedFact(text, visible) ??
    explicitFact(text, visible) ??
    scopedAttribute(text, visible) ??
    aliasAssignment(text, visible) ??
    currentSetting(text, visible) ??
    thresholdRule(text, visible) ??
    procedureException(text, visible) ??
    roleAssignment(text, visible) ??
    labelRoute(text, visible) ??
    pairedBinding(text, visible) ??
    eventCalculation(text, visible) ??
    usageBalance(text, visible) ??
    quantityAnswer(text, visible) ??
    measurement(text, visible);
  if (!link || link === 'conflict') return link;
  if (
    ('calculation' in link || link.includeSince !== undefined || joinedLookup(text)) &&
    link.evidence.some((row) => !currentPeriod(row.value, row.at, read.at))
  )
    return 'unavailable' as const;
  // Arithmetic needs a complete ledger. For a scoped pair check every
  // mention of its anchors and every row from the first premise onward.
  const archive = engine.completeLookupSources(
    read,
    link.anchors ? { anchors: link.anchors, includeSince: link.includeSince } : undefined,
  );
  if (
    !archive ||
    engine.revision() !== revision ||
    !link.evidence.every((source) =>
      archive.some(
        (row) => row.id === source.id && row.at === source.at && row.value === source.value,
      ),
    ) ||
    (!('calculation' in link) && !link.evidence.some((row) => row.value.includes(link.answer)))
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
