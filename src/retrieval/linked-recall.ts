import type { MemoryEngine } from '../memory/engine.js';
import { preferenceHistory } from '../memory/consolidation.js';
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
import { calculateEvidence } from '../language/derived-answer.js';
import type { Recurrence } from '../language/duration-plan.js';
import { ownerEvidence } from '../language/owner-evidence.js';
import { connectedFact } from '../language/connected-facts.js';
import { needsFreshCount } from '../language/quantity-plan.js';
import { aliasAssignment } from '../language/alias-assignments.js';
import { scopedAttribute } from '../language/scoped-attributes.js';

// "Last time" is relative to the date of that statement, never the query.
// Compare local calendar fields in UTC to avoid counting 23/25-hour days.
function currentOccurrence(rule: Recurrence, evidence: Observation[], now: number) {
  const source = evidence[rule.source];
  if (!source) return false;
  const written = new Date(source.at);
  const today = new Date(now);
  const localDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const { month, day, year, days } = rule;
  let last = Date.UTC(year ?? written.getFullYear(), month - 1, day);
  if (year === undefined && last > localDay(written))
    last = Date.UTC(written.getFullYear() - 1, month - 1, day);
  return last <= localDay(written) && localDay(today) <= last + days * 86400000;
}

// Relative words in an observation expire on the local calendar, including
// between selecting a source and delivering an answer after midnight.
function currentPeriod(
  value: string,
  then: number,
  now: number,
  sameWeek = false,
  sameDay = false,
) {
  if (then > now) return false;
  const source = new Date(then),
    target = new Date(now);
  if (value.includes('今年') && source.getFullYear() !== target.getFullYear()) return false;
  if (
    (sameDay || /[昨今明][天晚夜早日]|^下次/u.test(value)) &&
    source.toDateString() !== target.toDateString()
  )
    return false;
  if (
    /本月|这个?月/u.test(value) &&
    (source.getFullYear() !== target.getFullYear() || source.getMonth() !== target.getMonth())
  )
    return false;
  if (sameWeek || /本周|这周|本星期|这个?星期|[本这]礼拜|^\s*我?周末/u.test(value)) {
    target.setHours(0, 0, 0, 0);
    target.setDate(target.getDate() - ((target.getDay() + 6) % 7));
    if (source < target) return false;
  }
  return true;
}

export const linkedQuestion = (text: string) =>
  /谁|哪|何处|何时|几|什么|多少|多久|多长的?时间|怎么称呼我|怎么叫我|怎么(?:去)?(?:上班|上学)/u.test(
    text,
  );

// Consider all visible rows for ambiguous projects and competing assignments.
// A second, scoped database check vetoes a match if a required source was
// clipped or an inaccessible record might change the answer.
export function linkedRecall(
  engine: MemoryEngine,
  read: TurnRead,
  omitId?: string,
  onMiss?: (sources: Observation[]) => void,
) {
  const text = read.text.trim();
  if (
    text.length > 150 ||
    !linkedQuestion(text) ||
    requestsVerbatim(text) ||
    read.speaker !== read.subject ||
    read.audience.length !== 1 ||
    read.audience[0] !== read.subject
  )
    return;
  const revision = engine.revision();
  const rows = engine.listObservations(read);
  const visible = omitId === undefined ? rows : rows.filter((row) => row.id !== omitId);
  const link:
    | {
        answer: string;
        evidence: Observation[];
        anchors?: string[];
        calculation?: string;
        scheduledMonth?: number;
        recurrence?: Recurrence;
        sameWeek?: boolean;
        includeSince?: number;
      }
    | 'conflict'
    | undefined =
    preferenceHistory(read, visible) ??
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
    calculateEvidence(text, visible);
  // Only a miss can hand the already authorized rows to the next local lookup.
  if (!link) onMiss?.(visible);
  if (!link || link === 'conflict') return link;
  if (
    ('calculation' in link || link.includeSince !== undefined || joinedLookup(text)) &&
    ((link.recurrence && !currentOccurrence(link.recurrence, link.evidence, read.at)) ||
      (link.scheduledMonth !== undefined &&
        new Date(read.at).getMonth() + 1 > link.scheduledMonth) ||
      link.evidence.some(
        (row) =>
          !currentPeriod(
            row.value,
            row.at,
            read.at,
            link.sameWeek,
            needsFreshCount(text, row.value),
          ),
      ))
  )
    return 'unavailable' as const;
  // Arithmetic needs a complete ledger. For a scoped pair check every
  // mention of its anchors and every row from the first premise onward.
  const archive = engine.completeLookupSources(
    read,
    link.anchors ? { anchors: link.anchors, includeSince: link.includeSince } : undefined,
    'calculation' in link || /多少|几|何时/u.test(text) ? link.evidence : undefined,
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
