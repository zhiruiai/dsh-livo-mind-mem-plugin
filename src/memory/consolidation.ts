import { createHash } from 'node:crypto';
import { sensitiveBoundaryInput } from '../language/boundaries.js';
import { routine, separateRevision } from '../language/routines.js';

import type { MemoryEngine } from './engine.js';
import type { MemoryRead, Observation, TopicHint } from './types.js';

type ConsolidatedKind = 'fact' | 'preference' | 'goal';

interface Slot {
  kind: ConsolidatedKind;
  cue: string;
  scene?: string;
  value: string;
  provisional?: boolean;
}

interface TopicGroup {
  key: string;
  kind: ConsolidatedKind;
  cue: string;
  scene?: string;
  at: number;
  sources: { event: Observation; value: string; independent: boolean }[];
  values: Set<string>;
  provisional?: boolean;
}

export interface ConsolidatedState extends TopicHint {
  key: string;
  kind: ConsolidatedKind;
  value: string;
  mode: 'explicit';
  at: number;
}

interface ConsolidationOptions {
  engine: MemoryEngine;
  read: MemoryRead;
  propose?: (args: {
    events: { id: string; at: number; text: string }[];
    signal?: AbortSignal;
  }) => Promise<TopicHint[]>;
  hints?: TopicHint[];
  signal?: AbortSignal;
  maxEvents?: number;
  /** Query-time access to still-current states. The proposal window stays bounded. */
  includeOlderStates?: boolean;
}

const MAX_WINDOW = 256;
const maxSources = 8;
const normalize = (text: string) =>
  text.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ');
const trimValue = (text: string) =>
  text
    .trim()
    .replace(/[。.!！]+$/u, '')
    .trim();
const kinds = new Set(['fact', 'preference', 'goal']);

// Only authenticated private observations are accepted. The engine has
// already checked the speaker, audience, erasures, and quiet-adaptation ACL.
// Keep ineligible turns in the timeline as discontinuities, not evidence.
function declarative(text: string) {
  return (
    typeof text === 'string' &&
    text.length > 2 &&
    text.length <= 450 &&
    !sensitiveBoundaryInput(text) &&
    !/^(?:could|should|can|would|who|what|where|why|how|which|when|do|does|did|may|am|is|are)\b/iu.test(
      text.trim(),
    ) &&
    !/[?？\n\r`{}<>“”「」]|能不能|可不可以|是否|是不是|[吗么呢][。！! ]*$|许可|授权|密码|隐私|规则|转发|分享给|可(?:以|不可以)发|提醒我|请你|替我|帮我|必须|不许|不要|假设|假如|如果|可能|也许|好像|据说|听说|举例|转述|(?:朋友|同事|室友|别人|他|她)(?:的|说|问|让我|告诉)|\b(?:if|suppose|perhaps|might|maybe|someone said|my friend|my colleague|please|permission|authorized|remind me|allow|allowed)\b/iu.test(
      text,
    )
  );
}

// Closed patterns cover an attributed slot and a complete literal value. A
// later change may refer to the previous value without repeating the label.
function named(text: string, purpose?: string): Slot | undefined {
  if (!declarative(text)) return;
  const s = trimValue(text);
  let m =
    /^(?:关于|说到|在)([^，,：:。]{2,28}?)(?:方面|时)?[，,:：]\s*我(?:目前|现在|一直|最近)?(?:更喜欢|喜欢|偏好|习惯)([^，,。；;]{1,75})$/u.exec(
      s,
    );
  if (m) return { cue: m[1], kind: 'preference', value: m[2] };
  const habit = routine(s, false, purpose);
  if (habit) return { ...habit, kind: 'preference' };
  m = /^我(?:目前|现在|最近|一直)?(?:的)?(?:目标是|计划完成|正在准备)([^，,。；;]{2,55})$/u.exec(s);
  if (m) return { cue: m[1], kind: 'goal', value: s };
  m = /^我(?:已经|终于|刚刚)(?:完成了?|达成了?|结束了?|放弃了?|取消了?)([^，,。；;]{2,55})$/u.exec(
    s,
  );
  if (m) return { cue: m[1], kind: 'goal', value: s };
  m =
    /^(?:我(?:们)?的)?([^，,。；;]{2,32}?)(?:原定(?:在|于)?|暂定(?:在|于)?|最终(?:定在|改在|用)|确定(?:在|用)|现(?:在|已)(?:定在|改到|改在|用)|后来(?:改在|改到|改用)|改到|换到|换成|改成|改用|定在|定为|定于)([^，,。；;]{1,70})$/u.exec(
      s,
    );
  // In “场馆给我换到了…”, the provider is the actor, not a mutable
  // attribute. Keep the observation intact for a typed lookup instead.
  if (
    m &&
    !/(?:给我|帮我|替我|为我|把我)$/u.test(m[1]) &&
    !/^(?:现在|之后|后来|以前|之前|原先|明天|下周|不是|而是)/u.test(m[1])
  ) {
    return { cue: m[1], kind: 'fact', value: m[2], provisional: /原定|暂定/u.test(s) };
  }
  m =
    /^我(?:们)?的([^，,。；;]{1,32}?)(?:目前|现在|一直)?(?:是|叫作|叫做)([^，,。；;]{1,75})$/u.exec(
      s,
    );
  if (m && !/不$|原先|以前|之前|曾经|当时/u.test(m[1]))
    return { cue: m[1], kind: 'fact', value: m[2] };
  m =
    /^for (?:my |our )?([^,.!]{2,45}),? I (?:now |still )?(?:prefer|usually choose) ([^,.!]{1,75})$/iu.exec(
      s,
    );
  if (m) return { cue: m[1], kind: 'preference', value: m[2] };
  m = /^my ([\p{L}\d -]{2,45}?) is (?:now |still )?([^,.!]{1,75})$/iu.exec(s);
  if (m) return { cue: m[1], kind: 'fact', value: m[2] };
}

function amendment(text: string) {
  if (!declarative(text)) return;
  const s = trimValue(text);
  const m =
    /^(?:后来)?(?:我(?:们)?(?:现在|以后|后来)?|现在|以后)?(?:不再去|不再用|不用|不去|不是)([^，,。；;]{1,55}?)(?:了)?[，,]\s*(?:现在|以后)?(?:改去|改用|换成|改成|改到|换到|而是|是)([^，,。；;]{1,65})$/u.exec(
      s,
    ) ??
    /^从([^，,。；;]{1,55}?)(?:换成|换到|改到|改用|改成|改去)([^，,。；;]{1,65})$/u.exec(s) ??
    /^I (?:switched|changed|moved) from (.+?) to ([^,.!]{1,75})$/iu.exec(s);
  if (m) return { old: normalize(m[1]), value: m[2] };
}

function keyFor(read: MemoryRead, kind: string, cue: string) {
  const namespace = [
    read.role,
    read.subject,
    [...new Set(read.audience)].sort(),
    kind,
    normalize(cue),
  ];
  return (
    'consolidated/' +
    kind +
    '/' +
    createHash('sha256').update(JSON.stringify(namespace)).digest('hex')
  );
}

function add(
  groups: Map<string, TopicGroup>,
  read: MemoryRead,
  slot: Slot,
  event: Observation,
  independent = true,
) {
  const key = keyFor(read, slot.kind, slot.cue);
  let group = groups.get(key);
  if (!group) {
    group = {
      key,
      cue: slot.cue,
      scene: slot.scene,
      kind: slot.kind,
      sources: [],
      values: new Set(),
      at: event.at,
    };
    groups.set(key, group);
  }
  if (event.at !== group.at) group.values.clear();
  group.values.add(slot.value);
  group.provisional = slot.provisional === true;
  group.sources.push({ event, value: slot.value, independent });
  group.at = event.at;
}

const uncertainChoice =
  /或|也行|看情况|不一定|再说|暂时|今天|明天|这周|本周|有时|偶尔|不去|不再|以后再|算了|(?:那里|那儿|那边|别处|别的|的地方|的路上|途中)$/u;
const retracted = /撤回|作废|说错|记错|刚才.*不对/u;

function current(group: TopicGroup): ConsolidatedState | undefined {
  if (!group || group.provisional || group.sources.length < 2 || group.values.size !== 1) return;
  if (group.kind === 'preference' && uncertainChoice.test(group.sources.at(-1)!.value)) return;
  // Never splice the original topic onto a disconnected tail of amendments.
  const sources = group.sources.slice(-maxSources);
  if (!sources.some((s) => s.independent)) return;
  return {
    key: group.key,
    cue: group.cue,
    kind: group.kind,
    mode: 'explicit',
    value: [...group.values][0],
    at: group.at,
    sourceIds: sources.map((s) => s.event.id),
  };
}

function groupEvents(events: Observation[], read: MemoryRead, purpose?: string) {
  const groups = new Map<string, TopicGroup>();
  for (const event of events) {
    const revoked = retracted.test(event.value);
    const change = !revoked && amendment(event.value);
    if (change) {
      const matches = [...groups.values()].filter(
        (g) => g.at < event.at && g.values.size === 1 && normalize([...g.values][0]) === change.old,
      );
      if (matches.length === 1)
        add(
          groups,
          read,
          { cue: matches[0].cue, kind: matches[0].kind, value: change.value },
          event,
          false,
        );
      else for (const group of matches) group.values.clear();
      continue;
    }
    const slot = !revoked && named(event.value, purpose);
    if (slot) {
      add(groups, read, slot, event);
    } else if (
      !/[?？]/u.test(event.value) &&
      (revoked ||
        /不再|不(?:会再|打算再|想再|再)?[去喝吃看用听选穿]|取消|已撤|已停|作废|暂停|改了|换了|变了|改去|换到|可能去|也许去|\b(?:cancelled|canceled|no longer|stopped)\b/iu.test(
          event.value,
        ))
    ) {
      for (const group of groups.values()) {
        const mentions = [group.scene ?? group.cue, ...group.values].some(
          (s) => s.length >= 2 && normalize(event.value).includes(normalize(s)),
        );
        if (
          revoked ||
          (mentions && !(group.scene && separateRevision(trimValue(event.value), group.scene)))
        )
          group.values.clear();
      }
    }
  }
  return groups;
}

function build(events: Observation[], read: MemoryRead): ConsolidatedState[] {
  return [...groupEvents(events, read).values()]
    .map(current)
    .filter((state) => state !== undefined);
}

// Decode the question before touching the archive. A version refers to a
// distinct value, so repeating a preference does not create another change.
export function preferenceHistory(read: MemoryRead & { text: string }, visible: Observation[]) {
  const times =
    read.text.match(
      /最初|最早|一开始|(?:在?(?:上一次|上次|最近一次))?改口?之前[，,]?|之前|原来|以前|现在|目前|如今/gu,
    ) ?? [];
  if (times.length > 1) return;
  const [when = ''] = times;
  const question = read.text
    .trim()
    .replace(when, '')
    .replace(/呢?[?？]?$/u, '');
  const habit = routine(question, true);
  const cue =
    habit?.cue ??
    /^(?:关于|说到|在)([^，,：:。]{2,28}?)(?:方面|时)?[，,:：]\s*我(?:更喜欢|喜欢|偏好|习惯)(?:什么|哪种)$/u.exec(
      question,
    )?.[1];
  if (!cue) return;
  const events = visible.toSorted((a, b) => a.at - b.at);
  const purpose = habit && 'purpose' in habit ? habit.purpose : undefined;
  const groups = groupEvents(events, read, purpose);
  const group = groups.get(keyFor(read, 'preference', cue));
  if (!group) return;
  const predicate = habit && cue.slice(habit.scene.length).replace(/^最?喜欢/u, '');
  const parallel =
    predicate &&
    [...groups.values()].some(
      (other) => other !== group && other.scene && other.cue.endsWith(predicate),
    );
  if (group.sources.length < 2 && !parallel) return;
  const rows = group.sources.map((s) => s.event);
  const values = group.sources.map((s) => s.value);
  if (
    group.values.size !== 1 ||
    rows.some((e, i) => i > 0 && e.at === rows[i - 1].at) ||
    values.some((v) => !/^[\p{L}\p{N} -]{1,32}$/u.test(v) || uncertainChoice.test(v)) ||
    events.some(
      (e) =>
        e.at >= rows[0].at &&
        !rows.includes(e) &&
        !(habit && separateRevision(trimValue(e.value), habit.scene)) &&
        !routine(trimValue(e.value), false, purpose) &&
        (e.value.includes(habit?.scene ?? cue) ||
          retracted.test(e.value) ||
          /换到|改去|改成|不去|不再|不对/u.test(e.value)),
    )
  )
    return 'conflict' as const;
  const index = /最初|最早|一开始/u.test(when)
    ? 0
    : /之前|原来|以前/u.test(when)
      ? values.findLastIndex((v) => v !== values.at(-1))
      : values.length - 1;
  if (index < 0) return 'conflict' as const;
  if (
    habit &&
    /(?:音乐|歌)$/u.test(habit.value) &&
    (!cue.endsWith('听') ||
      !/(?:乐|歌|曲|谣|调|摇滚|爵士|民歌|说唱|流行|古典)$/u.test(values[index]))
  )
    return 'conflict' as const;
  const start = group.sources.findLastIndex((s, i) => i <= index && s.independent);
  if (start < 0 || rows.length - start > maxSources) return 'conflict' as const;
  return { answer: values[index], evidence: rows.slice(start) };
}

const firstPerson = /(?:我|\bI\b|\bmy\b|\bour\b)/iu;
function currentStatement(text: string) {
  return (
    /^(?:目前我|现在我|如今我|我(?:现在|目前|仍然|已经确定|最近一直|终于确定)|I (?:currently|now|still)|my .{2,45} (?:currently|now|still))/iu.test(
      text,
    ) && !/[；;。.!！].*\S/u.test(trimValue(text))
  );
}

// A model can nominate a literal topic across otherwise unparsed sentences.
// It never gets to invent a label, a paraphrased value or an interpretation.
// The only eligible value is a complete present-tense, first-person statement.
function nominated(
  events: Observation[],
  read: MemoryRead,
  proposal: TopicHint,
): ConsolidatedState | undefined {
  if (
    !proposal ||
    proposal.kind !== 'fact' ||
    typeof proposal.cue !== 'string' ||
    !Array.isArray(proposal.sourceIds) ||
    proposal.sourceIds.length < 2 ||
    proposal.sourceIds.length > maxSources
  )
    return;
  const cue = proposal.cue.trim();
  if (
    !/^[\p{L}\d][\p{L}\p{N} -]{1,39}$/u.test(cue) ||
    sensitiveBoundaryInput(cue) ||
    /^(?:现在|以前|之前|目前|我们|他们|自己|这个|那个|地方|个人|事情|后来|我会|我的|现在我|我现在|目前我|today|now|currently|my|our|I am)$/iu.test(
      cue,
    )
  )
    return;
  const related = events.filter((e) => normalize(e.value).includes(normalize(cue)));
  const ids = new Set(proposal.sourceIds);
  const chosen = related.filter((e) => ids.has(e.id));
  if (
    ids.size !== proposal.sourceIds.length ||
    chosen.length !== ids.size ||
    chosen.some((e) => !declarative(e.value))
  )
    return;
  const latest = chosen[chosen.length - 1];
  // A later statement, even an unparsed correction or qualification, makes
  // the proposed interpretation unsafe. Simultaneous sources can conflict.
  if (
    related.some(
      (e) =>
        e.id !== latest.id && e.at >= latest.at && declarative(e.value) && e.value !== latest.value,
    )
  )
    return;
  if (!currentStatement(latest.value) || chosen.some((e) => !firstPerson.test(e.value))) return;
  return {
    key: keyFor(read, 'fact', cue),
    cue,
    kind: 'fact',
    mode: 'explicit',
    value: trimValue(latest.value),
    at: latest.at,
    sourceIds: chosen.map((e) => e.id),
  };
}

function snapshot(engine: MemoryEngine, read: MemoryRead) {
  return engine
    .listObservations(read)
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Side-effect-free offline update of a single authorized scope. Optional
 * propose({events,signal}) returns literal-topic suggestions, never writes. */
export async function consolidateEpisodes({
  engine,
  read,
  propose,
  hints = [],
  signal,
  maxEvents = 96,
  includeOlderStates = false,
}: ConsolidationOptions) {
  signal?.throwIfAborted();
  if (!Number.isInteger(maxEvents) || maxEvents < 2 || maxEvents > MAX_WINDOW)
    throw new RangeError('maxEvents must be between 2 and 256');
  const revision = engine.revision(),
    events = snapshot(engine, read);
  const window = events.slice(-maxEvents),
    activeIds = new Set(window.map((e) => e.id));
  // Older context can disambiguate a recent amendment. Restrict what is
  // nominated and sent to the model, while checking every still-visible rival.
  let states = build(events, read).filter(
    (s) => includeOlderStates || activeIds.has(s.sourceIds[s.sourceIds.length - 1]),
  );
  const seen = new Set(states.map((s) => s.key));
  function verify(options: TopicHint[], limit: number) {
    if (!Array.isArray(options)) return;
    for (const proposal of options.slice(0, limit)) {
      const other = nominated(events, read, proposal);
      if (other && !seen.has(other.key)) {
        states.push(other);
        seen.add(other.key);
      }
    }
  }
  verify(hints, 256);
  if (propose && events.length >= 2 && engine.revision() === revision) {
    const visible = window
      .filter((e) => declarative(e.value))
      .map(({ id, at, value }) => ({ id, at, text: value }));
    // No nomination can pass without a first-person observation and a
    // later current statement. Keep the full window when asking the model.
    const first = visible.findIndex((e) => firstPerson.test(e.text));
    if (first >= 0 && visible.some((e, i) => i > first && currentStatement(e.text))) {
      try {
        const options = await propose({ events: visible, signal });
        signal?.throwIfAborted();
        verify(options, 32);
      } catch {
        signal?.throwIfAborted();
      } // Deterministic states survive model unavailability.
    }
  }
  if (engine.revision() !== revision) states = [];
  return { revision, states };
}

/** Re-prove a serialized candidate against live sources and the entire
 * authorized subsequent history. Never trust caller-supplied evidence text. */
export function resolveConsolidatedState({
  engine,
  read,
  state,
}: {
  engine: MemoryEngine;
  read: MemoryRead;
  state: ConsolidatedState;
}) {
  if (
    !state ||
    !kinds.has(state.kind) ||
    state.mode !== 'explicit' ||
    typeof state.cue !== 'string' ||
    !Array.isArray(state.sourceIds) ||
    state.sourceIds.length < 2 ||
    state.sourceIds.length > maxSources ||
    state.key !== keyFor(read, state.kind, state.cue)
  )
    return null;
  const revision = engine.revision(),
    all = snapshot(engine, read);
  const wanted = new Set(state.sourceIds),
    sources = all.filter((e) => wanted.has(e.id));
  if (
    sources.length !== state.sourceIds.length ||
    sources.some((e, i) => e.id !== state.sourceIds[i])
  )
    return null;
  const group = groupEvents(all, read).get(state.key);
  const checked = group ? current(group) : nominated(all, read, state);
  if (
    !checked ||
    checked.value !== state.value ||
    checked.at !== state.at ||
    checked.cue !== state.cue ||
    checked.sourceIds.length !== sources.length ||
    checked.sourceIds.some((id, i) => id !== sources[i].id) ||
    engine.revision() !== revision
  )
    return null;
  // Reconstruct dependencies from the checked observations. Each elliptical
  // amendment depends on its predecessor up to the latest independent account.
  const start =
    group && group.kind !== 'goal'
      ? group.sources.slice(-maxSources).findLastIndex((s) => s.independent)
      : 0;
  if (start < 0) return null;
  const evidence = sources
    .toReversed()
    .map((e) => ({ id: e.id, text: e.value, at: e.at, kind: 'episode' }));
  return { ...checked, evidence, support: evidence.slice(0, sources.length - start) };
}
