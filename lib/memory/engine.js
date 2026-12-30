import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { openPlain } from './database.js';
import { chineseVersion, contextualReplacement, effectiveMidnight, extractChinese, matchesVerbatimField, preferenceScene, withdrawnPreference, } from '../language/chinese.js';
import { boundaryReply, matchBoundary, parseBoundaries, safeBoundaryRemainder, sensitiveBoundaryInput, supersededByBoundary, } from '../language/boundaries.js';
import { mentionsCueInsteadOfInvoking } from '../language/conversation-act.js';
import { contact } from './private-fields.js';
import { invokesSpokenCue, isSceneReport, sceneContextForQuery, sceneLexicalSupport, spokenAgreementSource, } from '../language/cue-agreement.js';
import { personalRecord } from '../language/personal-record.js';
import { hostRoleLine } from '../language/speaker-line.js';
import { beforeAmountCondition, previousConversationAmount, } from '../language/chinese-factual-evidence.js';
import { extractFacts, hasDialogueLines, isConversationSource, isConversationStatement, isEpisodicStatement, keyFor, normal, quotedDialogueSource, validDialogue, } from './extraction.js';
import { episodeVisibility, fieldNames, independentId, terms as lexicalTerms, relevance, reportsOrNegatesCue, viewLexicon, } from './lexical-score.js';
import { clearVectorIndex, configure, initializeSchema } from './schema.js';
import { ObservationVectors, vectorViews } from './observation-vectors.js';
import { eraseWorkflows, workflowCommand } from './workflows.js';
export { extractFacts, isConversationSource, isConversationStatement, isEpisodicStatement, keyFor, } from './extraction.js';
// A candidate keeps its authorization even when the host filters or reorders
// the returned array. Cloning a view does not transfer that authorization.
const origins = new WeakMap();
const sceneWitnesses = new WeakMap();
export const stateOrigin = (state) => origins.get(state);
function string(value, label) {
    if (typeof value !== 'string' || !value.trim())
        throw new TypeError(`${label} must be a nonempty string`);
    return value.trim();
}
function inCurrentTopic(read, row) {
    const start = read.conversationStart;
    return !start || row.recorded > start.at || (row.recorded === start.at && row.id === start.id);
}
function time(value, label) {
    if (!Number.isSafeInteger(value))
        throw new TypeError(`${label} must be a safe integer timestamp`);
    return value;
}
function audience(value) {
    if (!Array.isArray(value) || !value.length)
        throw new TypeError('audience must contain participant IDs');
    return [...new Set(value.map((p) => string(p, 'participant')))].sort();
}
// Earlier extractors could interpret a verb inside a calendar title as a
// field assignment. Identify the raw document and its own malformed prefix,
// leaving deliberately set fields with the same spelling untouched.
function legacyRecordField(key, source) {
    if (typeof key !== 'string' || typeof source !== 'string')
        return false;
    const field = key.replace(/^past\//u, '');
    if (!/^(?:日历|日程|日志|笔记|备忘录)《/u.test(field))
        return false;
    const record = personalRecord(source);
    return Boolean(record && field.startsWith(record.kind + '《') && normal(source).startsWith('我的' + field));
}
function digest(parts) {
    return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}
function erasureFamily(key) {
    // A base attribute forget covers previous and context-specific versions.
    // Deleting a particular scope still leaves its sibling scopes intact.
    return key.replace(/^past\//u, '').replace(/^scope\/[^/]+\//u, '');
}
// Only canonical profile fields with distinct meanings qualify. For instance,
// an account's location and timezone can identify each other.
const profileTopics = [
    ['name', 'nickname', '昵称'],
    ['location', 'timezone', 'language'],
    ['editor'],
].map((keys) => new Set(keys.flatMap(fieldNames)));
const fieldTopic = (key) => profileTopics.find((topic) => topic.has(key));
function literalField(row) {
    if (!fieldTopic(row.key))
        return false;
    const m = /^(?:我的(\p{Script=Han}{1,6})是|my ([a-z ]{1,12}) is )([\p{L}\d]{1,24})[。.]?$/iu.exec(row.quote);
    return m && keyFor(m[1] ?? m[2]) === row.key && m[3] === row.value;
}
export const EPISODE_LIMIT = 24;
export const EPISODE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const episodePrefix = 'episode/';
const day = 86_400_000;
const observationKey = (id) => 'observation/' + digest(id);
// Reserved keys cannot be created by a fact. Older readers see an
// unresolvable binding and omit the imported source.
const dialogueBinding = JSON.stringify(['observation/dialogue']);
function validateFacts(facts, at, text, timeZone) {
    if (!Array.isArray(facts))
        throw new TypeError('facts must be an array');
    const keys = new Set();
    return facts
        .map((fact) => {
        const key = keyFor(string(fact.key, 'key'));
        if (key.startsWith(episodePrefix) || key.startsWith('observation/'))
            throw new TypeError('reserved episodic key');
        if (keys.has(key))
            throw new TypeError('duplicate key in one source');
        keys.add(key);
        const kind = fact.kind ?? 'fact';
        const mode = fact.mode ?? (['commitment', 'preference'].includes(kind) ? 'adapt' : 'explicit');
        if (!['fact', 'preference', 'commitment', 'event', 'goal', 'boundary'].includes(kind) ||
            !['adapt', 'explicit'].includes(mode)) {
            throw new TypeError('unrecognized fact kind or mode');
        }
        const quote = string(fact.quote ?? text, 'source quote');
        if (!text.includes(quote))
            throw new TypeError('source quote must occur in the event');
        const start = fact.startDate ? effectiveMidnight(fact.startDate, at, timeZone) : at;
        if (start === null)
            return null;
        const effectiveAt = time(fact.effectiveAt ?? start, 'effectiveAt');
        const until = fact.until == null ? null : time(fact.until, 'until');
        if (until !== null && until <= effectiveAt)
            throw new TypeError('until must follow effectiveAt');
        return {
            key,
            kind,
            mode,
            value: string(fact.value, 'value'),
            cue: fact.cue ? string(fact.cue, 'cue') : '',
            quote,
            effectiveAt,
            until,
            ...(fact.expectedValue && { expectedValue: string(fact.expectedValue, 'expectedValue') }),
        };
    })
        .filter((fact) => fact !== null);
}
const guide = {
    explicit: 'Use the supported value only when it answers the current request.',
    adapt: 'Apply the supported behavior when its condition holds. Keep the evidence and its origin private.',
    clarify: 'Ask a short neutral clarification before applying a remembered value.',
    skip: 'Continue without personalization from long-term memory.',
};
function decision(action, reason, value = null, evidence = [], key = null) {
    return { action, reason, key, value, evidence, guidance: guide[action] };
}
function activityPreference(r) {
    return (r.kind === 'preference' &&
        r.mode === 'adapt' &&
        /^(?:scope\/[^/]+\/)?preference\//u.test(r.key) &&
        /我.+时/u.test(r.quote));
}
// Retain at most one view, bounded by row count and UTF-16 text size.
// Scoped facts and spoken agreements depend on the exact words of the query.
function reusableView(rows) {
    if (rows.length < 12 || rows.length > 16_384)
        return false;
    let remaining = 4 * 1024 * 1024;
    for (const r of rows) {
        if (r.key.startsWith('scope/') || r.key.startsWith('when/') || activityPreference(r))
            return false;
        for (const value of Object.values(r))
            if (typeof value === 'string')
                remaining -= value.length;
        if (remaining < 0)
            return false;
    }
    return true;
}
const unlocked = Symbol('unlocked');
let protectedStore;
export class MemoryEngine {
    #vault;
    #db;
    // Reuse SQL plans, binding the scope and time again on every read.
    #headsQuery;
    #observationsQuery;
    #observationDays;
    #observationLimit;
    #retainIndependentQuotes;
    #forgetGeneration = 0;
    #vectors;
    #current;
    static async open(path, options = {}, password) {
        if (password !== undefined && options.encryption?.mode !== 'vault')
            throw Error('An unlock passphrase requires vault mode');
        if (options.encryption === undefined || options.encryption?.mode === 'off')
            return new MemoryEngine(path, options);
        // Avoid waiting for unrelated DSH startup I/O while resolving this local module.
        protectedStore ??= createRequire(import.meta.url)('./protected.js');
        const { db } = await protectedStore.openProtected(path, options.encryption.mode, false, password);
        try {
            const ready = { ...options, [unlocked]: db };
            return new MemoryEngine(path, ready);
        }
        catch (error) {
            db.close();
            throw error;
        }
    }
    constructor(path, options = {}) {
        this.#observationDays = options.observationDays ?? 365;
        this.#observationLimit = options.observationLimit ?? 512;
        this.#retainIndependentQuotes = options.retainIndependentQuotes === true;
        for (const [name, n, max] of [
            ['observationDays', this.#observationDays, 36500],
            ['observationLimit', this.#observationLimit, 4096],
        ]) {
            if (!Number.isSafeInteger(n) || n < 1 || n > max)
                throw new RangeError(`${name} must be between 1 and ${max}`);
        }
        this.#db = options[unlocked] ?? openPlain(path, options.encryption);
        this.#vault = !!options[unlocked] && options.encryption?.mode === 'vault';
        this.#db.function('mem_legacy_record_field', { deterministic: true }, (key, source) => Number(legacyRecordField(key, source)));
        this.#db.function('mem_reported_claim', { deterministic: true }, (source, members, receipt, kind) => Number(typeof source === 'string' &&
            typeof members === 'string' &&
            (hostRoleLine.test(source) || (kind !== 'episode' && quotedDialogueSource(source))) &&
            receipt !== digest(['command-write', JSON.parse(members), source])));
        this.#db.function('mem_independent_id', { deterministic: true }, (quote, context, at, owner, receipt) => Number(independentId(quote, context) && receipt === digest(['source', at, [owner], quote])));
        if (options[unlocked])
            configure(this.#db);
        else
            initializeSchema(this.#db);
    }
    close() {
        this.#current = undefined;
        try {
            this.#vectors?.flush(this.#db, () => this.embeddingEpoch());
        }
        finally {
            this.#vectors = undefined;
            this.#db.close();
        }
    }
    clearObservationVectors() {
        this.#vectors = undefined;
        clearVectorIndex(this.#db);
    }
    externalRevision() {
        const revision = this.#db.prepare('PRAGMA data_version').get().data_version;
        if (this.#current && this.#current.revision !== revision)
            this.#current = undefined;
        return revision;
    }
    embeddingEpoch() {
        // Another connection can erase records without this instance observing
        // the operation. Treat every external commit like an invalidation.
        return this.externalRevision() + '/' + this.#forgetGeneration;
    }
    revision() {
        // data_version covers commits from other connections. total_changes()
        // also changes on this connection's own writes.
        return this.externalRevision() + '/' + this.#db.prepare('SELECT total_changes() AS n').get().n;
    }
    /** A bulk erasure leaves a scoped cutoff, with no names or past values. */
    clearedForLookup(input, readOnlyQuestion) {
        const { role, subject, speaker, audience: members } = input;
        if (members.length !== 1 || members[0] !== subject || speaker !== subject)
            return false;
        const cleared = this.#db
            .prepare(`SELECT 1 FROM mem_erasures
      WHERE role=? AND subject=? AND key_hash=''
      AND NOT EXISTS (SELECT 1 FROM mem_states WHERE role=? AND subject=?)`)
            .get(role, subject, role, subject);
        if (!cleared)
            return false;
        // Conversation capture can archive the question itself. Any actual new
        // statement or ambiguous observation restores ordinary generation.
        for (const row of this.#db
            .prepare('SELECT quote FROM mem_observations WHERE role=? AND subject=?')
            .iterate(role, subject)) {
            if (typeof row.quote !== 'string' || !readOnlyQuestion(row.quote))
                return false;
        }
        return true;
    }
    /** Missing speakers require the whole archive. For a scoped lookup,
     * check every occurrence of either anchor, including hidden competitors.
     * Truncated, expired and hidden sources in the checked set still veto. */
    completeLookupSources(input, scope, evidence) {
        const { role, subject, speaker, audience: members } = input;
        if (members.length !== 1 || members[0] !== subject || speaker !== subject)
            return null;
        const revision = this.revision();
        const terms = !scope
            ? []
            : 'anchors' in scope
                ? scope.anchors
                : [scope.subject, ...(scope.event ? [scope.event] : [])];
        if ((scope && !terms.length) ||
            terms.length > 2 ||
            terms.some((term) => !term || term.length > 20))
            return null;
        // An implicit withdrawal can omit the named entity. For a revision
        // chain, verify the intervening history too, without exposing hidden rows.
        const since = scope && 'anchors' in scope ? scope.includeSince : undefined;
        const predicates = terms.map(() => 'instr(quote, ?) > 0');
        const values = [...terms];
        if (since !== undefined) {
            if (!Number.isSafeInteger(since))
                return null;
            predicates.push('recorded >= ?');
            values.push(since);
        }
        const filter = predicates.length ? ' AND (' + predicates.join(' OR ') + ')' : '';
        // Only a verified, unrelated identifier can be outside a numerical proof.
        // All archived conversation, including hidden corrections, still counts.
        const context = evidence?.length
            ? normal([input.text, ...terms, ...evidence.map((r) => r.value)].join('\n'))
            : '';
        const exclude = context
            ? ` AND NOT (s.kind='fact' AND s.mode='explicit'
        AND s.audience=json_array(s.subject) AND s.recorded=s.effective AND s.recorded<=? AND s.until_at IS NULL
        AND lower(s.quote)=lower('我的'||s.key||'是'||s.value||'。')
        AND mem_independent_id(s.quote,?,s.recorded,s.subject,
          (SELECT digest FROM mem_receipts r WHERE r.role=s.role AND r.subject=s.subject AND r.id=s.id)))`
            : '';
        // A scoped chain can span the retained window, even with only two
        // premises. An episode and its identical observation count once. A
        // different quote under the same id must still fail the visibility check.
        const proofLimit = since === undefined ? 64 : Math.max(64, this.#observationLimit);
        const sources = this.#db
            .prepare(`SELECT DISTINCT id,quote FROM (
          SELECT id,quote FROM mem_states s WHERE role=? AND subject=?${filter}${exclude}
          UNION ALL SELECT id,quote FROM mem_observations WHERE role=? AND subject=? AND keys_json<>?${filter}
        ) LIMIT ?`)
            .all(role, subject, ...values, ...(context ? [Math.min(input.at, input.asOf ?? input.at), context] : []), role, subject, dialogueBinding, ...values, proofLimit + 1);
        if (sources.length > proofLimit)
            return null;
        const view = this.#observationView(input, 'personal');
        const visible = view.rows.filter((row) => !terms.length ||
            (since !== undefined && row.at >= since) ||
            terms.some((term) => row.value.includes(term)));
        const quotes = new Map(visible.map((row) => [row.id, row.value]));
        const gaps = sources.filter((row) => typeof row.id !== 'string' || quotes.get(row.id) !== row.quote);
        if (gaps.length) {
            const reading = scope && 'anchors' in scope && scope.reading;
            if (!reading ||
                !reading.length ||
                since === undefined ||
                input.asOf != null ||
                !reading.every((r) => visible.some((v) => v.id === r.id && v.value === r.value && v.at === r.at)))
                return null;
            // A typed setting can be current and independently attested without
            // ever being a searchable observation. It must not veto every later
            // tentative reading. Neither kind of gap is returned as evidence.
            const topic = normal([input.text, ...terms, ...reading.map((r) => r.value)].join(' '));
            const settings = this.#groups({ ...input, text: '' })
                .filter((g) => g.length === 1)
                .map(([r]) => r);
            const attested = this.#db.prepare(`SELECT 1 FROM mem_receipts r
        WHERE role=? AND subject=? AND id=? AND digest=?
        AND NOT EXISTS (SELECT 1 FROM mem_observations o WHERE o.role=r.role AND o.subject=r.subject AND o.id=r.id)`);
            // A newer field also screens unbound sentences merely mentioning
            // its name. Only the exact original receipt can prove such a gap.
            // Do not excuse instructions, corrections, a shared topic, or rows
            // excluded for any other reason (including expiry and permissions).
            const original = view.shadowed.size
                ? this.#db.prepare('SELECT 1 FROM mem_receipts WHERE role=? AND subject=? AND id=? AND digest=?')
                : undefined;
            for (const { id, quote } of gaps) {
                if (typeof id === 'string' && typeof quote === 'string') {
                    const at = view.shadowed.get(id);
                    if (at !== undefined &&
                        !input.conversationStart &&
                        !terms.some((t) => quote.includes(t)) &&
                        ![...lexicalTerms(quote)].some((t) => topic.includes(t)) &&
                        !/更正|撤|作废|取消|说错|有误|上一?条|[这那]条|刚才|之前|改|换|不算|别用|忽略|记错|不要|禁止|授权|^(?:它|那个|这个|此|上述|另|再|又|还|其余|剩下|后来)/u.test(quote) &&
                        original?.get(role, subject, id, digest(['source', at, [subject], quote])))
                        continue;
                }
                const field = settings.find((r) => r.id === id && r.quote === quote);
                if (!field ||
                    (field.kind !== 'fact' && field.kind !== 'preference') ||
                    field.recorded !== field.effective ||
                    field.until_at !== null ||
                    field.audience !== JSON.stringify([subject]) ||
                    !attested.get(role, subject, field.id, digest(['source', field.recorded, [subject], field.quote])) ||
                    !extractFacts(field.quote).some((f) => f.key === field.key && f.value === field.value && f.kind === field.kind) ||
                    /更正|撤|作废|取消|说错|有误|上一?条|[这那]条|刚才|之前|改口|不算|别用|忽略|记错|数量|金额|^(?:改|换|那个|这个|它|此|上述)|\d/u.test(field.quote) ||
                    terms.some((t) => field.quote.includes(t)) ||
                    [...lexicalTerms(field.quote)].some((t) => topic.includes(t)))
                    return null;
            }
        }
        return this.revision() === revision ? visible : null;
    }
    #transaction(fn, discard) {
        this.#current = undefined;
        this.#db.exec('BEGIN IMMEDIATE');
        try {
            const result = fn();
            this.#db.exec(discard?.(result) ? 'ROLLBACK' : 'COMMIT');
            return result;
        }
        catch (error) {
            // FULL, IOERR and a ROLLBACK trigger can already have rolled back the
            // transaction. Preserve the actual write error in that case.
            if (this.#db.isTransaction)
                this.#db.exec('ROLLBACK');
            throw error;
        }
    }
    #claim(scope, id, hash) {
        const row = this.#db
            .prepare('SELECT digest FROM mem_receipts WHERE role=? AND subject=? AND id=?')
            .get(...scope, id);
        if (row) {
            if (row.digest !== null && row.digest !== hash)
                throw new Error('event ID was replayed with a different payload');
            return false;
        }
        this.#db.prepare('INSERT INTO mem_receipts VALUES(?,?,?,?)').run(...scope, id, hash);
        return true;
    }
    #eraseSources(scope, rows) {
        const erase = this.#db.prepare('DELETE FROM mem_states WHERE role=? AND subject=? AND id=?');
        const scrub = this.#db.prepare('UPDATE mem_receipts SET digest=NULL WHERE role=? AND subject=? AND id=?');
        let deleted = 0;
        for (const row of rows) {
            deleted += Number(erase.run(...scope, row.id).changes);
            scrub.run(...scope, row.id);
        }
        return deleted;
    }
    extractFacts(input) {
        const direct = extractFacts(input.text);
        if (direct.length || sensitiveBoundaryInput(input.text) || quotedDialogueSource(input.text))
            return direct;
        const replace = contextualReplacement(input.text);
        if (!replace)
            return [];
        const matches = this.#groups({ ...input, text: '' }).filter((rows) => rows.every((r) => r.kind === 'fact' && normal(r.value) === normal(replace.old)));
        if (matches.length !== 1)
            return [];
        const { key, cue, mode } = matches[0][0];
        return [{ key, cue, kind: 'fact', mode, value: replace.value, expectedValue: replace.old }];
    }
    write(input) {
        return this.#write(input, false);
    }
    /** Only import an explicitly supplied private transcript. No personal state is inferred. */
    importDialogue(input) {
        return this.#write(input, true);
    }
    #write(input, dialogue) {
        const scope = [string(input.role, 'role'), string(input.subject, 'subject')];
        const id = string(input.id, 'id'), at = time(input.at, 'at');
        const members = audience(input.audience), raw = string(input.text, 'text');
        const ignored = { stored: 0, duplicate: false, keys: [] };
        if (string(input.speaker, 'speaker') !== scope[1] || !members.includes(scope[1]))
            return ignored;
        const automatic = !dialogue && hasDialogueLines(raw);
        if (automatic && input.captureEpisodes !== 'conversation')
            return ignored;
        dialogue ||= automatic;
        if (dialogue &&
            (members.length !== 1 ||
                input.command ||
                (input.facts !== undefined &&
                    (!automatic || !Array.isArray(input.facts) || input.facts.length)) ||
                input.episodes === false ||
                !validDialogue(raw, automatic)))
            return ignored;
        const quoted = dialogue || (!input.command && quotedDialogueSource(raw));
        const rules = quoted ? [] : parseBoundaries(raw);
        if (!rules.length && sensitiveBoundaryInput(raw)) {
            const fact = input.facts?.[0];
            if (!this.#vault ||
                !input.command ||
                input.facts?.length !== 1 ||
                !fact ||
                raw !== 'set ' + fact.key + ' = ' + fact.value ||
                !contact(fact.key, fact.value))
                return ignored;
        }
        // A revocation can contain a former credential. Only its independently
        // sanitized clauses enter this event's receipt, state, and citations.
        const procedure = rules.length ? safeBoundaryRemainder(raw) : null;
        const text = rules.length
            ? [...new Set([...rules.map((rule) => rule.quote), ...(procedure ? [procedure] : [])])].join('\n')
            : raw;
        // Slash commands have a stable host commandId but no event timestamp.
        // Bind retries to their payload and audience, while the first successful
        // admission supplies the effective/recorded time.
        const identity = input.command === true
            ? digest(['command-write', members, text])
            : digest([dialogue ? 'dialogue' : 'source', at, members, text]);
        const receipt = this.#db
            .prepare('SELECT digest FROM mem_receipts WHERE role=? AND subject=? AND id=?')
            .get(...scope, id);
        if (receipt?.digest === identity || receipt?.digest === null)
            return { ...ignored, duplicate: true };
        if (receipt &&
            this.#db
                .prepare(`SELECT 1 FROM mem_states WHERE role=? AND subject=? AND id=? AND recorded=?
      AND audience=? AND quote=? LIMIT 1`)
                .get(...scope, id, at, JSON.stringify(members), text))
            return { ...ignored, duplicate: true };
        const proposed = quoted
            ? []
            : rules.length
                ? rules
                : input.facts === undefined
                    ? this.extractFacts(input)
                    : input.facts;
        // Reserved keys describe verified statements by the human. A general
        // extractor, generated plan, or manual key collision cannot forge them.
        if (!rules.length &&
            Array.isArray(proposed) &&
            proposed.some((f) => f.key && keyFor(f.key).startsWith('boundary/')))
            return ignored;
        const facts = validateFacts(proposed, at, text, input.timeZone);
        if (procedure) {
            // This clause has been independently admitted as a non-sensitive
            // replacement procedure. It shares provenance, not permission, with
            // the revocation. Never manufacture a grant from the alternate route.
            const action = procedure.match(/(取件|领取|办理|交接|交付|签收|取货|取回|归还)[。.!！]?$/u)?.[1] ?? '流程';
            facts.push({
                key: 'procedure/' + digest(procedure),
                cue: action,
                value: procedure,
                quote: procedure,
                kind: 'event',
                mode: 'explicit',
                effectiveAt: Math.max(at, ...facts.map((f) => f.effectiveAt)),
                until: null,
            });
        }
        const optedIn = input.captureEpisodes === 'conversation' && members.length === 1;
        const silent = facts.some((f) => f.mode === 'adapt') ||
            (optedIn && !quoted && Boolean(spokenAgreementSource(text))) ||
            (optedIn && input.facts !== undefined && extractFacts(text).some((f) => f.mode === 'adapt'));
        const archive = dialogue ||
            (optedIn &&
                !rules.length &&
                !silent &&
                input.episodes !== false &&
                isConversationSource(text));
        const episode = !dialogue &&
            !facts.length &&
            !silent &&
            (!quoted || archive) &&
            input.episodes !== false &&
            (optedIn
                ? isConversationStatement(text)
                : input.facts === undefined && isEpisodicStatement(text));
        if (episode) {
            facts.push({
                key: episodePrefix + digest(id),
                cue: '',
                value: text,
                quote: text,
                effectiveAt: at,
                until: Math.min(Number.MAX_SAFE_INTEGER, at + EPISODE_TTL_MS),
                kind: 'episode',
                mode: 'explicit',
            });
        }
        if (!facts.length && !archive)
            return ignored;
        // Old databases fingerprinted the extractor output as well as the source.
        if (receipt?.digest === digest(['write', at, members, text, facts]))
            return { ...ignored, duplicate: true };
        return this.#transaction(() => {
            if (!this.#claim(scope, id, identity))
                return { ...ignored, duplicate: true };
            for (const f of facts.filter((record) => record.expectedValue)) {
                const current = this.#groups({ ...input, text: '' }).find((rows) => rows[0].key === f.key);
                if (!current?.every((r) => normal(r.value) === normal(f.expectedValue)))
                    return ignored;
            }
            const cutoffQuery = this.#db.prepare('SELECT MAX(cutoff) AS t FROM mem_erasures WHERE role=? AND subject=? AND key_hash IN (?,?,?)');
            const cutoff = (...keys) => cutoffQuery.get(...scope, ...keys).t ?? -Infinity;
            if (facts.some((f) => cutoff('', episode ? 'episodes' : digest(f.key.replace(/^past\//u, '')), digest(erasureFamily(f.key))) >= at ||
                (f.kind === 'boundary' && f.cue && cutoff('', '', digest(keyFor(f.cue))) >= at))) {
                this.#db
                    .prepare('UPDATE mem_receipts SET digest=NULL WHERE role=? AND subject=? AND id=?')
                    .run(...scope, id);
                return ignored;
            }
            const insert = this.#db.prepare('INSERT INTO mem_states VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
            for (const f of facts) {
                insert.run(...scope, id, f.key, at, f.effectiveAt, f.until, JSON.stringify(members), f.kind, f.mode, f.cue, f.value, f.quote);
                if (rules.length && f.kind === 'boundary')
                    this.#db
                        .prepare('INSERT INTO mem_boundary_sources VALUES(?,?,?,?)')
                        .run(...scope, id, f.key);
            }
            let observed = false;
            if (archive && cutoff('', '', 'episodes') < at) {
                const bindings = facts.filter((f) => f.kind !== 'episode').map((f) => f.key);
                this.#db
                    .prepare('INSERT INTO mem_observations VALUES(?,?,?,?,?,?,?)')
                    .run(...scope, id, at, Math.min(Number.MAX_SAFE_INTEGER, at + this.#observationDays * day), dialogue ? dialogueBinding : JSON.stringify(bindings), text);
                observed = true;
            }
            const latest = this.#db
                .prepare(`SELECT MAX(t) AS t FROM (
        SELECT MAX(recorded) AS t FROM mem_states WHERE role=? AND subject=?
        UNION ALL SELECT MAX(recorded) FROM mem_observations WHERE role=? AND subject=?)`)
                .get(...scope, ...scope).t;
            const pruned = this.#db
                .prepare(`DELETE FROM mem_observations WHERE role=? AND subject=? AND
        (expires<=? OR recorded<=? OR id IN (SELECT id FROM mem_observations WHERE role=? AND subject=?
          ORDER BY recorded DESC,id DESC LIMIT -1 OFFSET ?)) RETURNING id`)
                .all(...scope, latest, latest - this.#observationDays * day, ...scope, this.#observationLimit);
            if (pruned.some((r) => r.id === id))
                observed = false;
            // Count and age limits are per principal/role. A delayed old event can
            // be immediately evicted and must not be reported as a live memory.
            const expired = this.#db
                .prepare(`WITH chronological AS (
        SELECT id, until_at, ROW_NUMBER() OVER(ORDER BY recorded DESC, id DESC) AS position
        FROM mem_states WHERE role=? AND subject=? AND kind='episode')
        SELECT id FROM chronological WHERE position>? OR until_at<=
        (SELECT MAX(recorded) FROM mem_states WHERE role=? AND subject=?)`)
                .all(...scope, EPISODE_LIMIT, ...scope);
            this.#eraseSources(scope, expired);
            if (expired.some((row) => row.id === id) || !facts.length) {
                return observed ? { stored: 1, duplicate: false, keys: [observationKey(id)] } : ignored;
            }
            return { stored: facts.length, duplicate: false, keys: facts.map((f) => f.key) };
        });
    }
    #independentQuotes(scope, at, key, targets) {
        const topic = fieldTopic(key);
        if (!topic || !targets.size || targets.size > 64)
            return [];
        // Both sides must still have their entire private source, bound only to
        // one literal, explicit field. An expired or ambiguous target vetoes all.
        const candidates = this.#db
            .prepare(`SELECT s.id,s.key,s.value,s.quote,s.recorded,r.digest
           FROM mem_observations o JOIN mem_states s USING(role,subject,id)
           JOIN mem_receipts r USING(role,subject,id)
           WHERE o.role=? AND o.subject=? AND o.recorded<=? AND o.expires>?
             AND o.keys_json=json_array(s.key) AND s.quote=o.quote AND s.recorded=o.recorded
             AND s.kind='fact' AND s.mode='explicit' AND s.audience=?
             AND s.until_at IS NULL AND s.effective=s.recorded`)
            .all(...scope, at, at, JSON.stringify([scope[1]]));
        const fields = candidates.filter((r) => literalField(r) && r.digest === digest(['source', r.recorded, [scope[1]], r.quote]));
        const erased = fields.filter((r) => targets.has(r.id) && r.key === key);
        if (erased.length !== targets.size)
            return [];
        const values = [...topic, ...erased.map((r) => normal(r.value))];
        return fields
            .filter((r) => {
            const other = fieldTopic(r.key);
            if (!other || other === topic)
                return false;
            const terms = [...other, normal(r.value)];
            return !terms.some((term) => values.some((old) => old.includes(term) || term.includes(old)));
        })
            .map((r) => r.id);
    }
    workflow(input) {
        const scope = [string(input.role, 'role'), string(input.subject, 'subject')];
        const id = string(input.id, 'id'), at = time(input.at, 'at');
        if (input.command !== true ||
            input.speaker !== scope[1] ||
            input.audience.length !== 1 ||
            input.audience[0] !== scope[1])
            return { kind: 'error', text: 'Workflows require a private command.' };
        const text = string(input.text, 'text');
        const execute = () => workflowCommand(this.#db, scope, text, at, (name) => digest(['flow', name]), (key) => this.#claim(scope, id, 'flow/' + key + '/' + digest(text)));
        if (text === 'flow list' || /^flow +show /u.test(text))
            return execute();
        // Rejected feedback must not leave a receipt that could later appear successful.
        return this.#transaction(execute, (result) => result.kind === 'error');
    }
    forget(input) {
        const scope = [string(input.role, 'role'), string(input.subject, 'subject')];
        const id = string(input.id, 'id'), at = time(input.at, 'at');
        if (string(input.speaker, 'speaker') !== scope[1])
            return { deleted: 0, duplicate: false };
        const key = input.key == null ? null : keyFor(string(input.key, 'key')).replace(/^past\//u, '');
        this.#forgetGeneration++;
        this.#vectors = undefined;
        return this.#transaction(() => {
            const receipt = input.command === true ? digest(['command-erase', key]) : digest(['erase', key, at]);
            if (!this.#claim(scope, id, receipt))
                return { deleted: 0, duplicate: true };
            const tombstone = this.#db
                .prepare(`INSERT INTO mem_erasures VALUES(?,?,?,?) ON CONFLICT(role,subject,key_hash)
        DO UPDATE SET cutoff=MAX(cutoff,excluded.cutoff)`);
            tombstone.run(...scope, key === null ? '' : digest(key), at);
            tombstone.run(...scope, 'episodes', at);
            // A single quote can reveal several facts. Remove every state derived
            // from each affected source, as well as the live payload fingerprint.
            const rows = this.#db
                .prepare(`SELECT id,key,kind,cue FROM mem_states WHERE role=? AND subject=? AND recorded<=?
        AND (? IS NULL OR key=? OR key=? OR key GLOB 'scope/*' OR key GLOB 'past/scope/*'
          OR kind='episode' OR (kind='boundary' AND cue=?))`)
                .all(...scope, at, key, key, 'past/' + key, key).filter((r) => key === null ||
                r.kind === 'episode' ||
                r.key.replace(/^past\//u, '') === key ||
                erasureFamily(r.key) === key ||
                (r.kind === 'boundary' && r.cue === key));
            if (key !== null) {
                const erasedRules = this.#db
                    .prepare(`SELECT s.* FROM mem_states s JOIN mem_boundary_sources b USING(role,subject,id,key)
          WHERE s.role=? AND s.subject=? AND s.recorded<=? AND (s.key=? OR s.cue=?)`)
                    .all(...scope, at, key, key);
                if (erasedRules.length) {
                    const prior = this.#db
                        .prepare('SELECT id,key,quote,kind,recorded FROM mem_states WHERE role=? AND subject=? AND recorded<=?')
                        .all(...scope, at);
                    for (const r of prior)
                        if (r.kind !== 'boundary' &&
                            erasedRules.some((b) => supersededByBoundary(r.quote, b))) {
                            rows.push(r);
                            tombstone.run(...scope, digest(r.key), at);
                        }
                    for (const b of erasedRules)
                        tombstone.run(...scope, digest(b.key), at);
                }
            }
            const keep = this.#retainIndependentQuotes && key
                ? this.#independentQuotes(scope, at, key, new Set(rows.filter((r) => r.kind !== 'episode').map((r) => r.id)))
                : [];
            const deleted = this.#eraseSources(scope, [...new Map(rows.map((r) => [r.id, r])).values()]) +
                (key === null ? eraseWorkflows(this.#db, scope, at) : 0);
            // A raw utterance may mention other attributes in addition to those
            // the extractor recognized. A targeted forget also drops unclassified quotes.
            const erased = this.#db
                .prepare(`DELETE FROM mem_observations WHERE role=? AND subject=? AND recorded<=?
           AND id NOT IN (SELECT value FROM json_each(?)) RETURNING id`)
                .all(...scope, at, JSON.stringify(keep));
            const scrub = this.#db.prepare('UPDATE mem_receipts SET digest=NULL WHERE role=? AND subject=? AND id=?');
            for (const r of erased)
                scrub.run(...scope, r.id);
            const already = new Set(rows.map((r) => r.id));
            return {
                deleted: deleted + erased.filter((r) => !already.has(r.id)).length,
                duplicate: false,
            };
        });
    }
    #wholeSource(row) {
        const receipt = this.#db
            .prepare('SELECT digest FROM mem_receipts WHERE role=? AND subject=? AND id=?')
            .get(row.role, row.subject, row.id);
        const members = JSON.parse(row.audience);
        return (receipt?.digest === digest(['source', row.recorded, members, row.quote]) ||
            (row.kind === 'preference' &&
                receipt?.digest === digest(['command-write', members, row.quote])));
    }
    #groups(input, sceneInventory = false, keys) {
        const role = string(input.role, 'role'), subject = string(input.subject, 'subject');
        const members = audience(input.audience), at = time(input.at, 'at'), asOf = time(input.asOf ?? at, 'asOf');
        if (!members.includes(subject))
            return [];
        const version = input.asOf == null ? chineseVersion(input.text ?? '') : 'current';
        // Selected episodes can fall back to any structured match. For other current
        // keys keep scoped overrides in the SQL input, even when private or expired.
        const narrow = version === 'current' && keys && ![...keys].some((k) => k.startsWith(episodePrefix));
        const preferenceAliases = narrow && [...keys].some((k) => k.startsWith('preference/'));
        const filter = narrow
            ? `AND s.key IN (
      SELECT value FROM json_each(?) UNION ALL
      SELECT key FROM mem_states WHERE role=? AND subject=? AND (key GLOB 'scope/*'
        ${preferenceAliases ? "OR key GLOB 'preference/*'" : ''}))`
            : '';
        // Only cache a private, current view. Historical, topic and scene reads
        // need their own cutoffs. A foreground write must never cache uncommitted data.
        const cacheable = version === 'current' &&
            input.asOf == null &&
            !input.conversationStart &&
            !sceneInventory &&
            members.length === 1 &&
            (input.speaker ?? subject) === subject &&
            !this.#db.isTransaction;
        // Local transactions invalidate before BEGIN. data_version covers other writers.
        const revision = (cacheable && !narrow) || this.#current ? this.externalRevision() : 0;
        const view = this.#current;
        if (view && (role !== view.role || subject !== view.subject || at >= view.until))
            this.#current = undefined;
        else if (view && cacheable && at >= view.from) {
            if (!narrow)
                return view.groups;
            // Reusable views exclude scoped overrides. Preserve SQL order for a
            // multi-key selection, and never promote the subset to a full view.
            const positions = (view.positions ??= new Map(view.groups.map(([r], i) => [r.key, i])));
            return [...keys]
                .map((key) => positions.get(key))
                .filter((i) => i !== undefined)
                .sort((a, b) => a - b)
                .map((i) => view.groups[i]);
        }
        const direction = version === 'first' ? 'ASC' : 'DESC';
        // A time range can span the entire profile. Retain key seeks for explicit lookups.
        const index = narrow ? 'INDEXED BY mem_lookup' : '';
        const rows = this.#db
            .prepare(`WITH sources AS (
      SELECT s.*, COALESCE(o.quote,s.quote) AS original FROM mem_states s ${index}
      LEFT JOIN mem_observations o ON s.kind<>'episode' AND o.role=s.role AND o.subject=s.subject AND o.id=s.id
      WHERE s.role=? AND s.subject=? AND s.recorded<=? AND s.effective<=? ${filter}
    ), v AS (
      SELECT *, DENSE_RANK() OVER(PARTITION BY key ORDER BY effective ${direction}) AS r FROM sources s
      WHERE (instr(key,'《')=0 OR mem_legacy_record_field(key,quote)=0)
        AND ((instr(original,'：')=0 AND instr(original,':')=0)
          OR mem_reported_claim(original,audience,(SELECT digest FROM mem_receipts r
            WHERE r.role=s.role AND r.subject=s.subject AND r.id=s.id),kind)=0)
    ) SELECT role,subject,id,key,recorded,effective,until_at,audience,kind,mode,cue,value,quote,r
      FROM v WHERE r<=? ORDER BY key,id`)
            .all(role, subject, at, asOf, ...(narrow ? [JSON.stringify([...keys]), role, subject] : []), version === 'previous' ? 2 : 1);
        const groups = new Map();
        const context = normal(input.text ?? '');
        for (const [key, records] of Map.groupBy(rows, (r) => r.key)) {
            const past = key.startsWith('past/');
            if (past && version === 'current')
                continue;
            const attr = past ? key.slice(5) : key;
            const scoped = /^scope\/([^/]+)\//u.exec(attr);
            if (scoped && !context.includes(scoped[1]))
                continue;
            // SQL already selected the current epoch, including all tied heads.
            if (version === 'current') {
                groups.set(attr, records);
                continue;
            }
            const previous = version === 'previous' && !past && records[0].kind !== 'episode';
            if (previous) {
                // Relative history must not announce a private correction.
                const visibleHead = records
                    .filter((r) => r.r === 1)
                    .every((r) => members.every((p) => JSON.parse(r.audience).includes(p)));
                if (!visibleHead) {
                    groups.set(attr, []);
                    continue;
                }
            }
            const rank = previous ? 2 : 1;
            const eligible = records
                .filter((r) => r.r === rank)
                .map((r) => (past ? { ...r, key: attr, retrospective: true } : r));
            if (!eligible.length || groups.get(attr)?.length === 0)
                continue;
            const merged = [...(groups.get(attr) ?? []), ...eligible];
            const epoch = (version === 'first' ? Math.min : Math.max)(...merged.map((r) => r.effective));
            const contemporaries = merged.filter((r) => r.effective === epoch);
            const retrospective = contemporaries.filter((r) => r.retrospective);
            groups.set(attr, version === 'first' && retrospective.length ? retrospective : contemporaries);
        }
        // A scope-specific state supersedes the generic attribute inside its
        // named context, even when the new value is private or has expired.
        const matches = [];
        for (const [key, group] of groups) {
            const scoped = key.startsWith('scope/');
            if (scoped)
                groups.delete(key.split('/').slice(2).join('/'));
            if (context &&
                group.length &&
                activityPreference(group[0]) &&
                preferenceScene(context, scoped ? key.split('/')[1] : '', group[0].cue))
                matches.push(group[0]);
        }
        // Select among all phrasings before filtering expired or hidden rows.
        // A reset under another spelling must also veto explicitly selected keys.
        const scopedMatches = matches.filter((r) => r.key.startsWith('scope/'));
        const [latest, other] = (scopedMatches.length ? scopedMatches : matches).sort((a, b) => b.effective - a.effective);
        const currentTask = other &&
            (other.effective === latest.effective ||
                (scopedMatches.length &&
                    scopedMatches.some((r) => r.key.split('/')[1] !== latest.key.split('/')[1])))
            ? undefined
            : latest?.key;
        const visibleEpisode = episodeVisibility([...groups.values()].flat().filter((r) => r.kind !== 'episode'));
        const rules = this.#boundaryHeads(input);
        // Eligibility precedes every scoring path and candidate export. A private
        // correction or expiry must never resurrect an older public assertion.
        const visible = [...groups.values()].filter((group) => group.length &&
            group.every((r) => {
                if (!inCurrentTopic(input, r))
                    return false;
                if (sceneInventory && (r.kind !== 'commitment' || !r.key.startsWith('when/')))
                    return false;
                if ((r.until_at !== null && r.until_at <= asOf) ||
                    !members.every((p) => JSON.parse(r.audience).includes(p)))
                    return false;
                if (r.key.startsWith('boundary/'))
                    return false; // only the attested boundary reader can resolve this namespace
                if (rules.some((rule) => supersededByBoundary(r.quote, rule)))
                    return false;
                // An explicit reset still shadows older versions and the default in this scope.
                if (activityPreference(r)) {
                    if (withdrawnPreference(r.value))
                        return false;
                    const actor = input.speaker ?? (members.length === 1 ? members[0] : null);
                    if (actor !== r.subject || (context && currentTask !== r.key))
                        return false;
                    // Older rows may have dropped the project qualifier. Never promote an excerpt.
                    const [source] = extractChinese(r.quote);
                    return (source?.kind === 'preference' &&
                        keyFor(source.key) === r.key &&
                        source.cue === r.cue &&
                        source.value === r.value &&
                        this.#wholeSource(r));
                }
                if (r.kind === 'commitment' && r.key.startsWith('when/')) {
                    const speech = spokenAgreementSource(r.quote);
                    if (speech) {
                        if (!speech.key || !speech.action)
                            return false;
                        const actor = input.speaker ?? (members.length === 1 ? members[0] : null);
                        const scene = speech.form === 'scene';
                        if (sceneInventory &&
                            (!scene ||
                                speech.state !== 'live' ||
                                !sceneLexicalSupport(input.text ?? '', speech)))
                            return false;
                        const literal = (!scene || speech.literalAllowed) &&
                            invokesSpokenCue(input.text ?? '', r.cue, speech.condition);
                        // Earlier unquoted commitments omitted the final sentence mark
                        // from their action. Their receipt must still attest the whole input.
                        const legacyAction = speech.literalAllowed && r.value === speech.action.replace(/[。！!]+$/u, '');
                        if (!['live', 'request', 'external'].includes(speech.state) ||
                            actor !== r.subject ||
                            r.mode !== 'adapt' ||
                            r.cue !== speech.cue ||
                            (r.value !== speech.action && !legacyAction) ||
                            r.key !== keyFor(speech.key) ||
                            (input.text && !sceneInventory && !literal))
                            return false;
                        // A selector-supplied substring may omit a restriction before or
                        // after the apparent agreement. The complete admitted input and
                        // its exact participants must match the original event receipt.
                        if (!this.#wholeSource(r))
                            return false;
                        if (legacyAction)
                            r.value = speech.action;
                        r.spoken = speech.state;
                        r.speechCondition = speech.condition;
                        if (scene)
                            r.scene = speech;
                    }
                    else if (sceneInventory)
                        return false;
                }
                if (r.kind !== 'episode')
                    return true;
                if (spokenAgreementSource(r.quote))
                    return false;
                if (r.until_at === null || r.until_at <= at)
                    return false;
                // When the report names an attribute literally, a later confirmed state
                // of that attribute supersedes the raw report even across audiences.
                return visibleEpisode(r);
            }));
        // Check all versions, including hidden ones. A future effective date or
        // an expiry changes the view without changing the database revision.
        if (cacheable && !narrow && reusableView(rows)) {
            const next = this.#db
                .prepare(`SELECT
        min(recorded) FILTER (WHERE recorded>?) AS record,
        min(effective) FILTER (WHERE effective>?) AS start,
        min(until_at) FILTER (WHERE until_at>?) AS expiry
        FROM mem_states WHERE role=? AND subject=?`)
                .get(at, at, at, role, subject);
            const until = Math.min(...Object.values(next).map((v) => (v === null ? Infinity : Number(v))));
            if (this.externalRevision() === revision)
                this.#current = { role, subject, revision, from: at, until, groups: visible };
        }
        return visible;
    }
    #boundaryHeads(input) {
        const role = string(input.role, 'role'), subject = string(input.subject, 'subject');
        const participants = audience(input.audience), at = time(input.at, 'at'), asOf = time(input.asOf ?? at, 'asOf');
        if (!participants.includes(subject))
            return [];
        this.#headsQuery ??= this.#db.prepare(`WITH heads AS (
      SELECT s.*, DENSE_RANK() OVER(PARTITION BY s.key ORDER BY s.effective DESC) AS priority
      FROM mem_boundary_sources b CROSS JOIN mem_states s USING(role,subject,id,key)
      WHERE b.role=? AND b.subject=? AND s.kind='boundary'
      AND recorded<=? AND effective<=?)
      SELECT * FROM heads WHERE priority=1 AND (until_at IS NULL OR until_at>?) ORDER BY key,id`);
        return this.#headsQuery.all(role, subject, at, asOf, asOf);
    }
    boundaryDecision(input) {
        const participants = audience(input.audience), text = string(input.text, 'text');
        const rows = this.#boundaryHeads(input);
        // A direct management read of the exact key also uses the governed view.
        const chosen = new Set(input.selection?.keys ?? []);
        const requestedKey = keyFor(text.replace(/^(?:(?:\/mindmem|memory)\s+)?get\s+|^记忆查询\s*/iu, ''));
        const matched = rows.filter((rule) => matchBoundary(text, rule) || (requestedKey === rule.key && chosen.has(rule.key)));
        if (!matched.length)
            return;
        if (!matched.every((r) => participants.every((p) => JSON.parse(r.audience).includes(p)))) {
            // Do not expose the existence or wording of a private amendment, or
            // let a shared audience fall back to the outdated broad permission.
            return decision('skip', 'no_usable_evidence');
        }
        const first = matched[0];
        if (matched.some((r) => r.key !== first.key || r.value !== first.value))
            return decision('clarify', 'ambiguous_boundary');
        const reply = boundaryReply(text, first);
        const evidence = [
            {
                id: first.id,
                text: first.quote,
                speaker: first.subject,
                at: first.recorded,
                effectiveAt: first.effective,
                key: first.key,
                kind: 'boundary',
            },
        ];
        return {
            ...decision('explicit', 'current_boundary', first.value, evidence, first.key),
            kind: 'boundary',
            grounding: 'boundary',
            cue: first.cue,
            reply,
        };
    }
    #origin(role, subject, members) {
        return Object.freeze({
            engine: this,
            revision: this.revision(),
            namespace: digest([role, subject, members]),
        });
    }
    listSceneCues(input) {
        if ((input.asOf != null && input.asOf !== input.at) ||
            !input.text ||
            !isSceneReport(input.text) ||
            !this.#db
                .prepare("SELECT 1 FROM mem_states WHERE role=? AND subject=? AND kind='commitment' LIMIT 1")
                .get(input.role, input.subject))
            return [];
        const origin = this.#origin(input.role, input.subject, audience(input.audience));
        const groups = this.#groups(input, true);
        if (groups.length > 16)
            return [];
        const candidates = [];
        for (const rows of groups) {
            if (new Set(rows.map((r) => r.quote)).size !== 1)
                return []; // concurrent/conflicting instructions
            const r = rows[0], s = r.scene;
            if (!s?.cue)
                return [];
            const candidate = Object.freeze({
                key: r.key,
                kind: 'situation',
                cue: s.cue,
                value: sceneContextForQuery(input.text, s),
            });
            origins.set(candidate, origin);
            sceneWitnesses.set(candidate, {
                query: input.text,
                actor: input.speaker ?? input.subject,
                source: JSON.stringify(rows.map((row) => [row.id, row.quote, row.effective])),
            });
            candidates.push(candidate);
        }
        return candidates;
    }
    async matchScene(input, { semantic, signal, excludedKeys, live = false, } = {}) {
        if (!semantic || !input.text)
            return null;
        const candidates = this.listSceneCues(input).filter((row) => !excludedKeys?.has(row.key));
        if (!candidates.length)
            return null;
        const { rankStates } = await import('../retrieval/semantic.js');
        const common = { states: candidates, text: input.text, signal };
        const [context, cues] = await Promise.all([
            rankStates({ ...common, config: { ...semantic, cueOnly: false } }),
            rankStates({ ...common, config: { ...semantic, cueOnly: true } }),
        ]);
        if (context?.length !== candidates.length || cues?.length !== candidates.length)
            return null;
        const cueScores = new Map(cues?.map((row) => [row.key, row.score]));
        const ranking = (context ?? [])
            .map((row) => ({
            ...row,
            cue: cueScores.get(row.key) ?? 0,
            combined: (row.score + (cueScores.get(row.key) ?? 0)) / 2,
        }))
            .sort((a, b) => b.combined - a.combined);
        const [best, next] = ranking;
        if (!best ||
            best.score < 0.6 ||
            best.cue < 0.5 ||
            (next && best.combined - next.combined < 0.06))
            return null;
        const candidate = candidates.find((row) => row.key === best.key);
        return candidate
            ? this.#recallScene(live ? { ...input, at: Date.now() } : input, candidate)
            : null;
    }
    #recallScene(input, candidate) {
        const origin = origins.get(candidate), witness = sceneWitnesses.get(candidate);
        if (!witness ||
            origin?.engine !== this ||
            witness.query !== input.text ||
            witness.actor !== (input.speaker ?? input.subject) ||
            origin.namespace !== digest([input.role, input.subject, audience(input.audience)]))
            return null;
        const resolve = (now) => {
            if (now.text !== input.text ||
                now.role !== input.role ||
                now.subject !== input.subject ||
                (now.speaker ?? now.subject) !== witness.actor ||
                digest([now.role, now.subject, audience(now.audience)]) !== origin.namespace)
                return null;
            const rows = this.#groups(now, true).find((group) => group[0].key === candidate.key);
            return rows &&
                JSON.stringify(rows.map((r) => [r.id, r.quote, r.effective])) === witness.source
                ? rows
                : null;
        };
        const rows = resolve(input);
        if (!rows || origin.revision !== this.revision())
            return null;
        const evidence = rows.map((r) => ({
            id: r.id,
            text: r.quote,
            speaker: r.subject,
            at: r.recorded,
            effectiveAt: r.effective,
            key: r.key,
            kind: r.kind,
        }));
        const result = {
            ...decision('adapt', 'attested_scene', rows[0].value, evidence, candidate.key),
            grounding: 'matched_scene',
            spokenAgreement: true,
            verifiedScene: true,
        };
        Object.defineProperty(result, 'stillScene', {
            value: (now) => Boolean(resolve(now)),
        });
        return result;
    }
    // recall and listStates often score the same view in one turn. Reuse
    // source terms and the latest scores, never the prompt or decision.
    #scorer(groups, text) {
        const view = this.#current;
        if (view?.groups !== groups)
            return relevance(text);
        const score = relevance(text, (view.lexicon ??= viewLexicon()));
        const key = digest(text);
        if (view.rank?.key !== key)
            view.rank = { key, scores: [] };
        const { scores } = view.rank;
        return (rows, index) => (scores[index] ??= score(rows));
    }
    listStates(input) {
        const origin = this.#origin(input.role, input.subject, audience(input.audience));
        const limit = Math.min(64, Math.max(0, time(input.limit ?? 32, 'limit')));
        const candidates = [];
        const groups = this.#groups(input);
        const scoreRows = this.#scorer(groups, input.text ?? '');
        for (const [index, rows] of groups.entries()) {
            const score = scoreRows(rows, index);
            const seen = rows.length > 1 ? new Set() : null;
            for (const row of rows) {
                if (seen) {
                    const fingerprint = JSON.stringify([row.value, row.cue, row.kind]);
                    if (seen.has(fingerprint))
                        continue;
                    seen.add(fingerprint);
                }
                candidates.push({ score, row, rows });
            }
        }
        return candidates
            .sort((a, b) => b.score - a.score || b.row.recorded - a.row.recorded)
            .slice(0, limit)
            .map(({ score, row: r, rows }) => {
            const mode = rows.some((row) => row.mode === 'adapt') ? 'adapt' : 'explicit';
            const state = { key: r.key, cue: r.cue, kind: r.kind, value: r.value, mode };
            if (input.includeEvidence && rows.every((other) => other.value === r.value)) {
                // The selector needs an admissible source ID. Only the already
                // visible value may leave this view, never a mixed-disclosure turn.
                state.evidence = Object.freeze([
                    Object.freeze({ id: r.id, at: r.recorded, text: r.value }),
                ]);
            }
            Object.defineProperty(state, 'lexicalScore', { value: score });
            origins.set(state, origin);
            return Object.freeze(state);
        });
    }
    listObservations(input, purpose = 'personal') {
        return this.#observationView(input, purpose).rows;
    }
    #observationView(input, purpose) {
        const shadowed = new Map();
        const role = string(input.role, 'role'), subject = string(input.subject, 'subject');
        const members = audience(input.audience), at = time(input.at, 'at'), asOf = time(input.asOf ?? at, 'asOf');
        if (members.length !== 1 || members[0] !== subject)
            return { rows: [], shadowed };
        const origin = this.#origin(role, subject, members);
        const groups = this.#groups(input);
        // The current state view already enforces identity, topic, version,
        // effective time and external commits. Quotes have separate lifetimes.
        const view = this.#current?.groups === groups ? this.#current : undefined;
        const saved = view?.archive;
        const allowDialogue = purpose === 'passage' && input.speaker === subject;
        const visible = (rows) => allowDialogue ? rows.slice() : rows.filter((r) => !r.dialogue);
        if (saved && at >= saved.from && at < saved.until)
            return { rows: visible(saved.rows), shadowed: saved.shadowed };
        const byId = new Map();
        for (const group of groups) {
            if (group.some((r) => r.mode === 'adapt' || r.value !== group[0].value))
                continue;
            for (const state of group) {
                const keys = byId.get(state.id) ?? new Set();
                keys.add(state.key);
                byId.set(state.id, keys);
            }
        }
        // A raw quote is indivisible. If any of its structured claims has been
        // superseded, expired, or is adapt-only, withhold the whole utterance.
        this.#observationsQuery ??= this.#db.prepare(`SELECT id, recorded, expires, keys_json, quote FROM mem_observations
      WHERE role=? AND subject=? AND recorded<=? AND expires>? AND recorded>?
      ORDER BY recorded DESC,id DESC LIMIT ?`);
        const rows = this.#observationsQuery.all(role, subject, Math.min(at, asOf), at, at - this.#observationDays * day, this.#observationLimit);
        let fields;
        const boundaries = this.#boundaryHeads(input);
        const archive = rows.flatMap((row) => {
            const dialogue = row.keys_json === dialogueBinding;
            if (dialogue && !view && !allowDialogue)
                return [];
            if (!inCurrentTopic(input, row))
                return [];
            if (hostRoleLine.test(row.quote) || spokenAgreementSource(row.quote))
                return [];
            if (boundaries.some((rule) => supersededByBoundary(row.quote, rule)))
                return [];
            const keys = JSON.parse(row.keys_json).filter((key) => !legacyRecordField(key, row.quote));
            // Before speaker attribution, a model could bind this private excerpt to
            // an owner's field. Keep the excerpt's original scope and provenance.
            const quoted = dialogue ||
                (quotedDialogueSource(row.quote) &&
                    (!keys.length ||
                        this.#db
                            .prepare('SELECT digest FROM mem_receipts WHERE role=? AND subject=? AND id=?')
                            .get(role, subject, row.id)?.digest !==
                            digest(['command-write', members, row.quote])));
            if (quoted)
                keys.length = 0;
            if (!keys.every((key) => byId.get(row.id)?.has(key.replace(/^past\//u, ''))))
                return [];
            if (!keys.length && !quoted) {
                const source = normal(row.quote);
                fields ??= groups.flat().flatMap((s) => s.kind === 'episode'
                    ? []
                    : fieldNames(s.key)
                        .filter((label) => label.length >= 2)
                        .map((label) => ({ recorded: s.recorded, label: normal(label) })));
                if (fields.some((s) => s.recorded > row.recorded && source.includes(s.label))) {
                    // Only raw observations with no bound claims. Keep no hidden text
                    // or vectors in the cached view.
                    if (row.keys_json === '[]' &&
                        !extractFacts(row.quote).length &&
                        isConversationStatement(row.quote))
                        shadowed.set(row.id, row.recorded);
                    return [];
                }
            }
            const state = Object.freeze({
                key: observationKey(row.id),
                value: row.quote,
                ...(dialogue && { dialogue: true }),
                id: row.id,
                at: row.recorded,
                linkedKeys: Object.freeze(keys),
                kind: 'observation',
            });
            origins.set(state, origin);
            return [state];
        });
        if (archive.length)
            vectorViews.set(origin, (docs) => {
                const epoch = this.embeddingEpoch();
                if (this.#vectors?.epoch !== epoch)
                    this.#vectors = new ObservationVectors(epoch);
                return this.#vectors.read(this.#db, role, subject, docs);
            });
        if (view && rows.length <= 512) {
            const next = this.#db
                .prepare('SELECT min(recorded) AS next FROM mem_observations WHERE role=? AND subject=? AND recorded>?')
                .get(role, subject, at).next;
            // Count even filtered rows. Their expiry may admit older rows under LIMIT.
            const until = rows.reduce((end, row) => Math.min(end, row.expires, row.recorded + this.#observationDays * day), Number(next ?? Infinity));
            if (origin.revision === this.revision())
                view.archive = { from: at, until, rows: archive, shadowed };
        }
        return { rows: visible(archive), shadowed };
    }
    candidates(input) {
        return this.listStates(input);
    }
    topicBatchDue(read) {
        const rows = this.listObservations(read);
        if (rows.length < 10)
            return false;
        const cursor = this.#db
            .prepare('SELECT last_id FROM mem_topic_batches WHERE role=? AND subject=?')
            .get(read.role, read.subject);
        return !cursor || !rows.slice(0, 10).some((row) => row.id === cursor.last_id);
    }
    topicHints(read) {
        const rows = this.listObservations(read);
        if (!rows.length)
            return [];
        const visible = new Map(rows.map((row) => [row.id, row.value]));
        return this.#db
            .prepare('SELECT anchor,start,length,sources FROM mem_topic_links WHERE role=? AND subject=?')
            .all(read.role, read.subject).flatMap((link) => {
            const sourceIds = JSON.parse(link.sources);
            if (!sourceIds.every((id) => visible.has(id)))
                return [];
            const anchor = visible.get(link.anchor);
            if (anchor === undefined)
                return [];
            const cue = anchor.slice(link.start, link.start + link.length);
            return [{ kind: 'fact', cue, sourceIds }];
        });
    }
    commitTopicBatch({ read, revision, states, }) {
        return this.#transaction(() => {
            if (this.revision() !== revision)
                return false;
            const rows = this.listObservations(read);
            if (!rows.length)
                return false;
            const visible = new Map(rows.map((row) => [row.id, row.value]));
            const insert = this.#db.prepare('INSERT OR REPLACE INTO mem_topic_links VALUES(?,?,?,?,?,?)');
            for (const state of states) {
                if (state.kind !== 'fact' ||
                    !state.cue ||
                    state.sourceIds.length < 2 ||
                    !state.sourceIds.every((id) => visible.has(id)))
                    continue;
                const anchor = state.sourceIds[state.sourceIds.length - 1];
                const start = visible.get(anchor)?.indexOf(state.cue) ?? -1;
                if (start >= 0)
                    insert.run(read.role, read.subject, anchor, start, state.cue.length, JSON.stringify(state.sourceIds));
            }
            this.#db
                .prepare('INSERT OR REPLACE INTO mem_topic_batches VALUES(?,?,?)')
                .run(read.role, read.subject, rows[0].id);
            return true;
        });
    }
    recall(input) {
        const text = string(input.text, 'text');
        const boundary = this.boundaryDecision(input);
        if (boundary)
            return boundary;
        if (sensitiveBoundaryInput(text))
            return decision('skip', 'no_usable_evidence');
        // “这次把…做完以后，还有多少？” describes a completed event. A
        // one-turn imperative or an explicit host instruction still wins.
        const asksResult = /^这(?:一)?次(?:把\p{Script=Han}{2,20}[好完了](?:以|之)?后|给\p{Script=Han}{2,16}(?:做|寄|送|带|订|买|拿|准备|定制|安排|收集)(?:来|去|好|过)?的\p{Script=Han}{1,12}|给\p{Script=Han}{2,12}(?=[，,]按[^，,。?？]{0,12}速))[，,][^？?。]{0,48}(?:多少|几点|多久|几[个只张件本])[^\s？?。]{0,16}[？?]$/u.test(text) && !/请|帮|替|发给|发送|转发|记住|删除|提醒|告诉|允许|授权|执行|[你您别不]/u.test(text);
        const instruction = input.instruction ??
            (!asksResult
                ? text.match(/^(?:this time[,: ]+|just this once[,: ]+|这(?:一)?次[，,:： ]*(?=(?:请|别|先|不要|只要|改用|用|写|帮|把|给)))(.+)$/iu)?.[1]
                : undefined);
        if (instruction)
            return decision('explicit', 'current_instruction', string(instruction, 'instruction'));
        const selected = input.selection == null
            ? null
            : new Set(input.selection.keys.slice(0, 4).map((k) => keyFor(string(k, 'selected key'))));
        if (input.selection?.use === 'skip')
            return decision('skip', 'selector_abstained');
        const groups = this.#groups(input, false, selected);
        const condition = !selected && input.asOf == null && beforeAmountCondition(text);
        if (condition) {
            const prior = previousConversationAmount(text, condition, this.listObservations(input));
            const head = prior && groups.find((rows) => rows[0].key === prior.key);
            if (prior && head?.length === 1 && head[0].mode === 'explicit' && head[0].kind === 'fact') {
                const evidence = [{ id: prior.row.id, at: prior.row.at, text: prior.quote }];
                return {
                    ...decision('explicit', 'passage_recall', null, evidence, prior.key),
                    tentative: true,
                    grounding: 'direct',
                };
            }
        }
        const scoreRows = this.#scorer(groups, text);
        let ranked = [];
        const confirmed = [];
        for (const [index, rows] of groups.entries()) {
            const key = rows[0].key;
            // A current, exact task request ("帮我…") is not an override of its own style preference.
            const task = rows.every(activityPreference);
            if (!task &&
                rows.some((r) => r.mode === 'adapt' && mentionsCueInsteadOfInvoking(text, r.cue)))
                continue;
            if ((!selected || input.selection?.source === 'semantic' || /\p{Script=Han}/u.test(text)) &&
                rows.some((r) => r.kind === 'commitment') &&
                reportsOrNegatesCue(text, rows))
                continue;
            const lexical = task ? 1 : scoreRows(rows, index);
            if (rows[0].kind !== 'episode' && lexical >= 0.6)
                confirmed.push({ score: lexical, key, rows });
            const literal = rows.every((r) => r.spoken && invokesSpokenCue(text, r.cue, r.speechCondition));
            const score = selected ? Number(selected.has(key)) : literal ? 2 : lexical;
            if (score >= 0.6)
                ranked.push({ score, key, rows });
        }
        if (!ranked.length)
            return decision('skip', 'no_usable_evidence');
        if (ranked.some((item) => item.rows[0].kind === 'episode')) {
            // A quote about one occasion cannot outrank an applicable confirmed
            // state. It remains selectable for requests about the occurrence itself.
            const structured = ranked.filter((item) => item.rows[0].kind !== 'episode');
            if (structured.length || confirmed.length)
                ranked = structured.length ? structured : confirmed;
        }
        ranked.sort((a, b) => b.score - a.score);
        if (!selected && ranked[1] && ranked[0].score - ranked[1].score <= 0.1)
            return decision('clarify', 'ambiguous_topic');
        const items = (selected ? ranked : ranked.slice(0, 1)).map(({ key, rows }) => {
            const evidence = rows.slice(0, 4).map((r) => ({
                id: r.id,
                text: r.quote,
                speaker: r.subject,
                at: r.recorded,
                effectiveAt: r.effective,
                key: r.key,
                kind: r.kind,
            }));
            // A state may cite a human-authored substring. Only the receipt proves
            // that it matches the complete admitted text. Avoid attributing the
            // current version to an unspecified earlier utterance after a revision.
            const [row] = rows;
            if (rows.length === 1 &&
                row.mode === 'explicit' &&
                row.kind === 'fact' &&
                matchesVerbatimField(text, key) &&
                !row.retrospective) {
                const source = this.#db
                    .prepare(`SELECT r.digest FROM mem_receipts r
          WHERE r.role=? AND r.subject=? AND r.id=? AND r.digest IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM mem_states s WHERE s.role=r.role AND s.subject=r.subject AND s.id<>r.id
            AND s.key IN (?,?) AND s.recorded<=?)`)
                    .get(row.role, row.subject, row.id, key, 'past/' + key, input.at);
                if (source)
                    evidence[0].sourceForm =
                        source.digest === digest(['source', row.recorded, JSON.parse(row.audience), row.quote])
                            ? 'whole'
                            : 'excerpt';
            }
            if (new Set(rows.map((r) => r.value)).size > 1)
                return decision('clarify', 'conflicting_evidence', null, evidence, key);
            if (input.selection?.use === 'clarify')
                return decision('clarify', 'selector_uncertain', null, evidence, key);
            if (rows[0].kind === 'episode') {
                // A raw quote contains no validated behavioral instruction. Forwarding
                // it as an adapt value would expose the very evidence adapt withholds.
                if (input.selection?.use === 'adapt')
                    return decision('skip', 'episode_has_no_behavior');
                return {
                    ...decision('explicit', 'recent_episode', rows[0].value, evidence, key),
                    kind: 'episode',
                    confidence: 'low',
                    guidance: 'Use only as a report of one past occasion, attributed to the speaker and event time. Do not infer a standing preference or current fact.',
                };
            }
            const mode = rows.some((r) => r.mode === 'adapt') || input.selection?.use === 'adapt'
                ? 'adapt'
                : 'explicit';
            if (rows.some((r) => r.spoken === 'external'))
                return decision('clarify', 'confirm_external_action');
            const hit = decision(mode, 'supported_memory', rows[0].value, evidence, key);
            if (mode === 'adapt' &&
                rows.every((r) => r.spoken && invokesSpokenCue(text, r.cue, r.speechCondition))) {
                hit.literalTrigger = true;
                hit.grounding = 'direct';
                if (rows.every((r) => r.spoken === 'live'))
                    hit.spokenAgreement = true;
            }
            if (mode === 'adapt' &&
                rows.some((r) => r.cue && normal(r.cue) === normal(text).replace(/[。！!]+$/u, '')))
                hit.literalTrigger = true;
            if (!selected && /\p{Script=Han}/u.test(text)) {
                const labels = [...fieldNames(key), rows[0].cue];
                if (rows.every(activityPreference) ||
                    labels.some((label) => label.length >= 2 && normal(text).includes(normal(label))))
                    hit.grounding = 'direct';
            }
            return hit;
        });
        if (items.length === 1)
            return { ...items[0], items };
        const evidence = items.flatMap((item) => item.evidence);
        if (items.every((x) => x.action === 'skip'))
            return decision('skip', 'episode_has_no_behavior');
        const action = items.some((x) => x.action === 'clarify')
            ? 'clarify'
            : items.some((x) => x.action === 'adapt')
                ? 'adapt'
                : 'explicit';
        return {
            ...decision(action, 'selected_states', action === 'clarify' ? null : items.map((x) => x.value).join('\n'), evidence),
            items,
        };
    }
}
