import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { installAnswerCheck } from '../answer/answer-check.js';
import { closedMemoryLookup, missingProfileSubject, missingRecordedSpeaker, } from '../answer/answerability.js';
import { isChineseTurn } from '../answer/presentation.js';
import { exactCalculation } from '../answer/cross-reading.js';
import { recordedWeekdayAnswer, weekdayTripQuestion } from '../answer/weekday-schedule.js';
import { dialogueFollowup, recordedDialogueAnswer } from '../answer/recorded-dialogue.js';
import { recordedHandoffAnswer } from '../answer/recorded-handoff.js';
import { recordedPeriodAnswer } from '../answer/recorded-period.js';
import { verifyLinkedAnswer } from '../retrieval/linked-recall.js';
import { declaresRelationship } from '../language/attributed-claims.js';
import { declaresPlanInput } from '../language/derived-answer.js';
import { conditionalRecord } from '../language/conditional-record.js';
import { withdrawnEvent } from '../language/revision-chain.js';
import { speakerLine } from '../language/speaker-line.js';
import { parseBoundaries, safeBoundarySource, sensitiveBoundaryInput, } from '../language/boundaries.js';
import { isConversationSource, isConversationStatement, isEpisodicStatement, keyFor, MemoryEngine, } from '../memory/engine.js';
import { hasDialogueLines, validDialogue } from '../memory/extraction.js';
import { privatePolicy } from '../memory/private-fields.js';
import { createAdmissionQueue } from './admission.js';
import { commandHandler, hostRoot, memoryStartup, privateInputs } from './command-scope.js';
import { guardInbox } from './inbox-guard.js';
import { privateOperation } from './private-input.js';
import { control, humanText, singleForget } from './commands.js';
import { measure } from './diagnostics.js';
import { digest, identity, isPrivateSession } from './identity.js';
import { contextMessage, responseContext } from './recall-context.js';
import { forgetReceipt, installWriteAcknowledgment } from './write-ack.js';
export { responseContext } from './recall-context.js';
export const name = 'dsh-mind-mem-plugin';
export const inject = ['agents', 'sessions'];
export function apply(ctx, config = {}) {
    const dual = config.vaultPath !== undefined;
    const unlock = process.env.MINDMEM_UNLOCK_FD !== undefined;
    if (dual &&
        (typeof config.vaultPath !== 'string' ||
            !config.vaultPath.trim() ||
            (config.encryption?.mode !== 'local' && config.encryption?.mode !== 'pq')))
        throw Error('Dual storage requires vaultPath and a local or pq primary store');
    if (!dual && config.privateFields !== undefined)
        throw Error('privateFields requires vaultPath');
    if (unlock && !dual && config.encryption?.mode !== 'vault')
        throw Error('A private unlock pipe requires a vault profile');
    const { idleLockSeconds = 300 } = config;
    if ((dual || config.encryption?.mode === 'vault') &&
        (!Number.isInteger(idleLockSeconds) || idleLockSeconds < 1 || idleLockSeconds > 86400))
        throw Error('idleLockSeconds must be an integer from 1 to 86400');
    const profile = ctx.get('profileContext');
    const base = profile?.dir ?? join(process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'), 'storages');
    const path = config.dbPath ?? join(base, 'mind-mem', 'memory.sqlite');
    const policy = dual ? privatePolicy(config.privateFields) : undefined;
    if (policy) {
        if (resolve(path) === resolve(config.vaultPath))
            throw Error('Use two distinct stores');
        guardInbox(ctx, policy.sensitive);
    }
    if (config.encryption !== undefined && config.encryption?.mode !== 'off') {
        // A generation may be disposed while its opens are still in flight.
        let retired = false;
        ctx.effect?.(() => () => {
            retired = true;
        });
        const activate = (primary, safe) => {
            if (retired || ctx.fiber?.uid === null) {
                try {
                    safe?.close();
                }
                finally {
                    primary.close();
                }
                throw Error('Memory activation was disposed during unlock');
            }
            install(ctx, config, primary, policy, safe);
        };
        const ready = measure('open', async () => {
            if (!dual || !unlock)
                return activate(await MemoryEngine.open(path, config));
            // Load the shared module on the same path as a single-store start when the KDF
            // is already running. Claim the one-use handoff before yielding to the host.
            const openMain = () => measure('primary', () => MemoryEngine.open(path, config));
            const started = process.env.MINDMEM_UNLOCK_FD === 'prepared' ? openMain() : undefined;
            const [vault, primary] = await Promise.allSettled([
                MemoryEngine.open(config.vaultPath, { encryption: { mode: 'vault' } }),
                started ?? openMain(),
            ]);
            if (vault.status === 'rejected') {
                if (primary.status === 'fulfilled')
                    primary.value.close();
                throw vault.reason;
            }
            if (primary.status === 'rejected') {
                vault.value.close();
                throw primary.reason;
            }
            activate(primary.value, vault.value);
        });
        const root = hostRoot(ctx);
        memoryStartup.set(root, ready);
        return ready.finally(() => {
            if (memoryStartup.get(root) === ready)
                memoryStartup.delete(root);
        });
    }
    if (path !== ':memory:')
        mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 });
    install(ctx, config, measure('open', () => new MemoryEngine(path, config)));
}
function install(ctx, config, engine, policy, second) {
    const profile = ctx.get('profileContext');
    const background = new AbortController();
    const vault = config.encryption?.mode === 'vault';
    let safe = vault ? engine : second;
    const privateCommands = vault || !!policy || config.privateCommands === true;
    const original = config;
    if (policy) {
        const root = hostRoot(ctx);
        privateInputs.set(root, policy.sensitive);
        ctx.effect(() => () => {
            if (privateInputs.get(root) === policy.sensitive)
                privateInputs.delete(root);
        });
        // A pre-existing archive may contain data predating the privacy policy.
        // Keep it out of automatic retrieval, including the planner and embeddings.
        config = {
            ...config,
            roleId: 'dual/' +
                digest([config.roleId ?? 'assistant', ...(config.privateFields ?? []).slice().sort()]),
        };
    }
    const idleMs = (config.idleLockSeconds ?? 300) * 1000;
    let expires = 0;
    let timer;
    function lock() {
        clearTimeout(timer);
        const db = safe;
        safe = undefined;
        try {
            db?.close();
        }
        catch {
            /* Remain locked even when the driver reports an error. */
        }
    }
    function touch() {
        expires = Date.now() + idleMs;
    }
    function remaining() {
        const left = expires - Date.now();
        return left > idleMs ? 0 : left;
    }
    function checkIdle() {
        const left = remaining();
        if (left <= 0)
            lock();
        else
            timer = setTimeout(checkIdle, left).unref();
    }
    ctx.effect(() => () => {
        if (background.signal.aborted)
            return;
        background.abort();
        lock();
        if (!vault)
            engine.close();
    });
    if (config.semantic?.persistObservations === false)
        engine.clearObservationVectors();
    if (safe) {
        touch();
        checkIdle();
    }
    let clearRecent;
    ctx.inject(['commands'], (commandCtx) => commandCtx.commands.register({
        name: 'mindmem',
        definitionId: 'dsh-mind-mem-plugin/mindmem',
        description: 'Read, set or erase local memory for this workspace and identity',
        input: {
            hint: 'get <key> | set <key> = <value> | forget <key|all>' +
                (vault || policy ? ' | lock' : '') +
                (policy ? ' | vault get <key> | vault set <key> = <value> | vault forget <key>' : '') +
                (config.workflows === true && !privateCommands ? ' | flow list | flow show <name>' : ''),
        },
        recordInput: false,
        handler: commandHandler(privateCommands, ({ agent, rawInput, commandId, signal }, local) => {
            signal.throwIfAborted();
            // Also check the deadline synchronously after suspension or a busy event loop.
            if (safe && remaining() <= 0)
                lock();
            const text = rawInput.trim();
            const privateOp = policy && text !== 'lock' ? privateOperation(text, policy) : undefined;
            if (privateOp === null)
                return { kind: 'error', text: 'Private input refused. Use a single supported field.' };
            const protectedCommand = vault || !!privateOp || (!!policy && text === 'lock');
            const store = protectedCommand ? safe : engine;
            if (!store || background.signal.aborted)
                return { kind: 'error', text: 'Memory locked. Restart DSH to unlock.' };
            const masked = privateCommands && !local;
            const source = local ? { kind: 'user' } : { kind: 'user', rpcId: 'command' };
            const scope = identity(profile, protectedCommand ? original : config, agent.session, {
                source,
            });
            if (!scope)
                return { kind: 'error', text: 'This session has no user-owned memory scope.' };
            const input = {
                ...scope,
                command: true,
                id: commandId,
                text,
                at: Date.now(),
            };
            if (protectedCommand && input.text === 'lock') {
                lock();
                return { kind: 'success', text: 'Memory locked. Restart DSH to unlock.' };
            }
            if (!privateOp && config.workflows === true && /^flow(?: |$)/u.test(input.text)) {
                if (masked)
                    return { kind: 'error', text: 'Use the local headless command for workflows.' };
                if (!isPrivateSession(profile, config, { source }))
                    return { kind: 'error', text: 'Workflows require a private session.' };
                const report = store.workflow(input);
                if (protectedCommand && report.kind === 'success')
                    touch();
                return report;
            }
            const operation = privateOp ?? control('memory ' + input.text);
            if (!operation)
                return {
                    kind: 'error',
                    text: 'Usage: /mindmem get <key> | set <key> = <value> | forget <key|all>',
                };
            if (operation.kind === 'write') {
                const report = measure('write', () => store.write({
                    ...input,
                    ...(privateOp && { text: 'set ' + operation.key + ' = ' + operation.value }),
                    facts: [
                        { key: operation.key, value: operation.value, kind: 'fact', mode: 'explicit' },
                    ],
                }));
                if (report.duplicate)
                    return { kind: 'success', text: 'Write command already processed.' };
                if (!report.stored)
                    return { kind: 'error', text: 'The memory could not be saved.' };
                if (protectedCommand)
                    touch();
                return {
                    kind: 'success',
                    text: masked || privateOp ? 'Saved.' : 'Saved: ' + operation.key,
                };
            }
            if (operation.kind === 'forget') {
                const report = measure('forget', () => store.forget({ ...input, key: operation.key }));
                if (!protectedCommand)
                    clearRecent?.();
                const text = forgetReceipt(report);
                if (!text)
                    return { kind: 'error', text: 'Invalid erasure receipt.' };
                if (protectedCommand && !report.duplicate && report.deleted)
                    touch();
                return { kind: 'success', text: masked ? 'Erased.' : text };
            }
            const result = measure('select', () => store.recall({
                ...input,
                text: protectedCommand ? 'get' : input.text,
                selection: { keys: [operation.key] },
            }));
            const found = result.action === 'clarify' || result.value != null;
            if (protectedCommand && found)
                touch();
            if (masked)
                return {
                    kind: 'success',
                    text: found
                        ? 'Memory found. Read it with the local headless command.'
                        : 'No memory found.',
                };
            if (result.action === 'clarify')
                return { kind: 'success', text: 'Conflicting records for ' + operation.key };
            return { kind: 'success', text: result.value ?? 'No memory for ' + operation.key };
        }),
    }));
    if (vault || config.commandsOnly === true)
        return;
    const track = installAnswerCheck(ctx, engine);
    const confirmWrite = installWriteAcknowledgment(ctx, engine);
    const admission = createAdmissionQueue(ctx, engine, background.signal, track, confirmWrite);
    clearRecent = admission.clearRecent;
    ctx.on('agent/pre-step', async ({ agent, signal, modelSelection, messages: pending }, next) => {
        if (policy && pending?.some((m) => policy.sensitive(humanText(m))))
            return { kind: 'reject' };
        const decision = await next();
        if (decision.kind !== 'enter' || signal.aborted)
            return decision;
        if (policy && decision.messages.some((m) => policy.sensitive(humanText(m))))
            return { kind: 'reject' };
        // Local commands never enter a model turn. Keep security hooks installed eagerly.
        const { selectMemory, factsForWrite } = await import('../retrieval/selection.js');
        if (signal.aborted || background.signal.aborted)
            return decision;
        const session = agent.session;
        const staged = admission.begin(session);
        const singleHuman = decision.messages.filter((m) => m.source?.kind === 'user').length === 1;
        const suppressedKeys = new Set();
        let forgotAll = false;
        let context;
        let stillVisible;
        let allowExtract = false;
        for (const message of decision.messages) {
            const text = humanText(message);
            if (!text)
                continue;
            const scope = identity(profile, config, session, message);
            if (!scope)
                continue;
            const input = { ...scope, id: message.id, text };
            let command = control(text);
            if (command?.kind === 'forget' &&
                (!singleForget(text) || !message.content.every((b) => b.type === 'text')))
                command = undefined;
            const privateSession = isPrivateSession(profile, config, message);
            context = undefined;
            stillVisible = undefined;
            allowExtract = false;
            if (command?.kind === 'forget') {
                const acknowledge = singleHuman && message.content.length === 1;
                staged.set(message.id, {
                    kind: 'forget',
                    input: { ...input, key: command.key },
                    acknowledge,
                    signal,
                });
                // An alias could designate any canonical key in the same admission.
                forgotAll = true;
                context = acknowledge
                    ? undefined
                    : { operation: 'forget', status: 'accepted', scope: 'local memory store' };
                continue;
            }
            if (command?.kind === 'write') {
                const facts = [
                    { key: command.key, value: command.value, kind: 'fact', mode: 'explicit' },
                ];
                staged.set(message.id, { kind: 'write', input: { ...input, facts } });
                suppressedKeys.add(keyFor(command.key));
                context = { operation: 'set', status: 'accepted' };
                continue;
            }
            const privateArchive = privateSession && config.episodes !== false && config.captureEpisodes === 'conversation';
            const rpc = 'rpcId' in message.source ? message.source.rpcId : undefined;
            const speakerScope = (human) => {
                if (!isPrivateSession(profile, config, human) ||
                    ('rpcId' in human.source ? human.source.rpcId : undefined) !== rpc)
                    return false;
                const now = identity(profile, config, session, human);
                return now?.role === scope.role && now.subject === scope.subject;
            };
            const singleText = singleHuman && message.content.length === 1 && message.content[0].type === 'text';
            const imported = /^记忆导入对话\r?\n([\s\S]+)$/u.exec(text);
            if (imported || hasDialogueLines(text)) {
                // Use the same authenticated admission as explicit imports. Even
                // rejected transcripts stay outside normal extraction and recency.
                if (privateArchive && singleText && (imported || validDialogue(text, true)))
                    staged.set(message.id, {
                        kind: 'write',
                        input,
                        dialogue: imported?.[1] ?? text,
                        observationReceipt: config.speakerWriteReceipts === true ? 'speaker' : undefined,
                        speakerScope,
                        signal,
                    });
                continue;
            }
            const rules = command ? [] : parseBoundaries(text);
            if (rules.length) {
                // Stage only safe clauses. The engine verifies them again at commit.
                // Neither the selector nor the four-turn cache receives credentials.
                const safeSource = safeBoundarySource(text);
                if (safeSource === null)
                    continue;
                staged.set(message.id, {
                    kind: 'write',
                    boundary: true,
                    input: {
                        ...input,
                        text: safeSource,
                        facts: rules,
                        ...(privateArchive && { captureEpisodes: 'conversation' }),
                    },
                });
                for (const rule of rules)
                    suppressedKeys.add(rule.key);
                // A later message in this same admission must not see an old grant
                // while the withdrawal is still waiting for its durable event.
                forgotAll = true;
                context = { operation: 'set', status: 'accepted' };
                continue;
            }
            const sensitive = sensitiveBoundaryInput(text);
            const read = { ...scope, at: Date.now(), text };
            const rememberRecent = !sensitive && privateSession && (config.reasoner !== false || config.mind === true);
            const conversational = !command && privateArchive && isConversationSource(text);
            const canConfirmObservation = conversational && !sensitive && singleText;
            const attributedLine = canConfirmObservation && speakerLine(text);
            const standaloneQuote = attributedLine &&
                !/^(?:[我你您他她它]们?|对方|有人)$/u.test(attributedLine.speaker) &&
                (text.startsWith(attributedLine.speaker + '：') ||
                    text.startsWith(attributedLine.speaker + ':')) &&
                !/[“”「」『』"\n\r]/u.test(attributedLine.body);
            const singleUtterance = standaloneQuote &&
                !/[：:，,；;。.!?！？]/u.test(attributedLine.body.replace(/[。.!?！？]$/u, ''));
            if (config.speakerWriteReceipts === true && singleUtterance) {
                // Transcription stores an utterance, including a quoted question.
                // Admission and delivery both use the authenticated host scope.
                staged.set(message.id, {
                    kind: 'write',
                    input: { ...input, facts: [], captureEpisodes: 'conversation' },
                    signal,
                    rememberRecent,
                    observationReceipt: 'speaker',
                    speakerScope,
                });
                continue;
            }
            let plan = null;
            let states = [];
            let result;
            if (command) {
                result = measure('select', () => engine.recall({ ...read, selection: { keys: [command.key] } }));
            }
            else if (sensitive) {
                result = measure('select', () => engine.boundaryDecision(read) ??
                    engine.recall({ ...read, selection: { keys: [], use: 'skip' } }));
            }
            else {
                admission.refreshRevision();
                ({ plan, states, result } = await measure('select', () => selectMemory({
                    engine,
                    read,
                    llm: ctx.get('llm'),
                    ...modelSelection,
                    sessionId: session.id,
                    signal,
                    reasoner: config.reasoner !== false,
                    mind: config.mind ?? config.reasoner !== false,
                    evidenceSelector: config.evidenceSelector,
                    privateArchive: privateArchive && singleText,
                    semantic: config.semantic,
                    excludedKeys: suppressedKeys,
                    suppressHistory: forgotAll,
                    live: true,
                    recent: forgotAll || !privateSession ? [] : admission.recentFor(session),
                })));
            }
            if (signal.aborted)
                return decision;
            const facts = command || sensitive ? [] : factsForWrite(engine, { ...read, at: Date.now() }, plan);
            if (!command && rememberRecent)
                staged.set(message.id, { kind: 'observe', input, rememberRecent });
            if (facts?.length ||
                conversational ||
                (!facts && config.episodes !== false && isEpisodicStatement(text))) {
                const offline = conversational &&
                    (config.mind ?? config.reasoner !== false) &&
                    modelSelection?.provider &&
                    modelSelection?.model &&
                    ctx.get('llm');
                // A request to ask a question on a future cue is itself a declarative
                // agreement. Its action can contain the same words as a live query.
                const futureQuestion = facts?.length === 1 &&
                    facts[0].kind === 'commitment' &&
                    facts[0].mode === 'adapt' &&
                    facts[0].cue &&
                    text
                        .trim()
                        .replace(/[。！!]+$/u, '')
                        .endsWith(facts[0].value) &&
                    !/[？?\n。；;]/u.test(text.trim().replace(/[。！!]+$/u, ''));
                const acknowledge = !command &&
                    !sensitive &&
                    Boolean(facts?.length) &&
                    isChineseTurn(text) &&
                    message.content.every((b) => b.type === 'text') &&
                    (futureQuestion ||
                        !/[？?\n]|请问|能不能|可不可以|还记得|是什么|是多少|告诉我|帮我查/u.test(text));
                staged.set(message.id, {
                    kind: 'write',
                    input: { ...input, facts, ...(conversational && { captureEpisodes: 'conversation' }) },
                    rememberRecent,
                    acknowledge,
                    ...(canConfirmObservation &&
                        !facts?.length &&
                        (standaloneQuote ||
                            (isConversationStatement(text) &&
                                (declaresRelationship(text) || declaresPlanInput(text)))) && {
                        observationReceipt: singleUtterance ? 'speaker' : 'statement',
                    }),
                    signal,
                    ...(offline && { modelRoute: { ...modelSelection, llm: offline } }),
                });
                for (const f of facts ?? [])
                    suppressedKeys.add(keyFor(f.key));
            }
            if (forgotAll)
                continue;
            context = responseContext(result, plan, suppressedKeys, states, command ? '' : text);
            if ((!context || (context.action === 'missing' && !contextMessage(context, text, false))) &&
                !result.evidence.length &&
                !command &&
                !sensitive &&
                privateSession &&
                singleHuman &&
                message.content.length === 1 &&
                message.content[0].type === 'text' &&
                closedMemoryLookup(text)) {
                const missing = () => {
                    if (engine.clearedForLookup(read, closedMemoryLookup))
                        return true;
                    const visible = engine.completeLookupSources({ ...read, at: Date.now() });
                    return (missingRecordedSpeaker(text, visible) ||
                        (result.action === 'skip' &&
                            result.reason === 'no_usable_evidence' &&
                            missingProfileSubject(text, visible)));
                };
                if (missing()) {
                    const sameScope = (user) => {
                        const now = identity(profile, config, session, user);
                        return (isPrivateSession(profile, config, user) &&
                            now?.role === scope.role &&
                            now.subject === scope.subject);
                    };
                    // Store the pending check separately from the model messages. A
                    // general-purpose reader must receive its normal, unmodified input.
                    track(session, message, message, {}, missing, sameScope);
                    context = undefined;
                    continue;
                }
            }
            if ((result.spokenAgreement ||
                result.reason === 'speaker_quote' ||
                (conversational && !facts?.length)) &&
                context) {
                const item = result.items?.[0] ?? result, id = item.evidence?.[0]?.id;
                if (id)
                    stillVisible = () => {
                        const now = { ...read, at: Date.now() };
                        if (result.verifiedScene)
                            return result.stillScene?.(now) === true;
                        if (result.tentative) {
                            const observations = engine.listObservations(now);
                            return result.evidence.every((e) => observations.some((row) => row.id === e.id && row.value === e.text));
                        }
                        if (!item.key)
                            return false;
                        const current = engine.recall({ ...now, selection: { keys: [item.key] } });
                        return current.value === item.value && current.evidence?.some((e) => e.id === id);
                    };
                else if (context.action === 'missing')
                    stillVisible = () => true;
            }
            // Plain questions need not qualify as statements for the write path.
            // Only complete, visible observations may be re-read after abstention.
            if (!command &&
                privateArchive &&
                singleText &&
                !sensitive &&
                context?.tentative &&
                !facts?.length &&
                !suppressedKeys.size &&
                !forgotAll &&
                (result.reason === 'mind_evidence' || result.reason === 'passage_recall') &&
                result.evidence.length &&
                result.evidence.every((e) => e.sourceForm !== 'excerpt' &&
                    (!('excerpt' in e) || !e.excerpt || e.excerpt === e.text))) {
                const selected = result.evidence.map((e) => ({ id: e.id, value: e.text, at: e.at }));
                const proof = result.reason === 'mind_evidence' &&
                    exactCalculation(text, selected.toSorted((a, b) => a.at - b.at).map((e) => e.value));
                // Once a plan is withdrawn, even its old operands can mislead
                // the reader. Check before rendering, as well as at delivery.
                if (proof && withdrawnEvent(proof.anchor, text, engine.listObservations(read))) {
                    context = undefined;
                    continue;
                }
                if (proof)
                    context.verifiedCalculation = proof.equation;
                allowExtract = !!proof || config.extractiveRecall === true;
                if (allowExtract)
                    stillVisible = () => {
                        const current = identity(profile, config, session, message);
                        if (background.signal.aborted ||
                            !isPrivateSession(profile, config, message) ||
                            current?.subject !== scope.subject ||
                            current.role !== scope.role)
                            return false;
                        const now = { ...read, at: Date.now() };
                        // Recheck earlier mentions of the same item and every later
                        // statement, including corrections that omit its name.
                        const rows = proof
                            ? engine
                                .completeLookupSources(now, {
                                anchors: [proof.anchor],
                                includeSince: Math.min(...selected.map((e) => e.at)),
                            })
                                // A previous verbatim copy of this calculation question
                                // adds no premise. Keep bound facts and every other quote.
                                ?.filter((r) => r.id !== message.id && (r.value !== text || r.linkedKeys.length > 0))
                            : engine.listObservations(now);
                        if (!rows || (proof && rows.length !== selected.length))
                            return false;
                        return selected.every((e) => rows.some((r) => r.id === e.id && r.at === e.at && r.value === e.value));
                    };
            }
            const freshQuestion = !command &&
                !sensitive &&
                privateSession &&
                singleHuman &&
                message.content.length === 1 &&
                message.content[0].type === 'text' &&
                context?.selectedSources &&
                context.tentative &&
                (result.reason === 'linked_recall'
                    ? { kind: 'linked' }
                    : result.reason === 'procedure_recall'
                        ? { kind: 'handoff' }
                        : result.reason === 'schedule_recall'
                            ? { kind: 'period' }
                            : (weekdayTripQuestion(text) ?? dialogueFollowup(text)));
            if (freshQuestion && context) {
                const verify = () => {
                    const current = identity(profile, config, session, message);
                    if (!isPrivateSession(profile, config, message) ||
                        current?.role !== scope.role ||
                        current.subject !== scope.subject)
                        return null;
                    const at = Date.now();
                    if ('kind' in freshQuestion && freshQuestion.kind === 'linked')
                        return verifyLinkedAnswer(engine, { ...read, at }, result.evidence, message.id);
                    if ('kind' in freshQuestion && freshQuestion.kind === 'period') {
                        const archive = engine.completeLookupSources({ ...read, at });
                        return archive
                            ? recordedPeriodAnswer(text, result.evidence, archive.filter((row) => row.id !== message.id))
                            : null;
                    }
                    if ('kind' in freshQuestion && freshQuestion.kind === 'handoff') {
                        const rule = conditionalRecord(result.evidence[0].text);
                        if (!rule)
                            return null;
                        const archive = engine.completeLookupSources({ ...read, at }, rule);
                        if (!archive)
                            return null;
                        return recordedHandoffAnswer(text, result.evidence, archive.filter((row) => row.id !== message.id));
                    }
                    const sources = 'kind' in freshQuestion && freshQuestion.kind === 'speaker'
                        ? engine.completeLookupSources({ ...read, at })
                        : engine.listObservations({ ...read, at });
                    if (!sources)
                        return null;
                    const records = sources.filter((row) => row.id !== message.id);
                    return 'day' in freshQuestion
                        ? recordedWeekdayAnswer(freshQuestion, result.evidence, records, at)
                        : recordedDialogueAnswer(freshQuestion, result.evidence, records, at);
                };
                const answer = verify();
                if (answer) {
                    if ('day' in freshQuestion)
                        context.verifiedSchedule = { question: text, answer };
                    else if (freshQuestion.kind === 'linked')
                        context.verifiedLink = { question: text, answer };
                    else if (freshQuestion.kind === 'period')
                        context.verifiedSchedule = { question: text, answer, period: true };
                    else if (freshQuestion.kind === 'handoff')
                        context.verifiedHandoff = { question: text, answer };
                    else
                        context.verifiedDialogue = {
                            question: text,
                            answer,
                            ...(freshQuestion.kind === 'speaker' && { namedSpeaker: true }),
                        };
                    stillVisible = () => verify() === answer;
                }
            }
            if (command && !context)
                context = {
                    action: 'skip',
                    lookup: suppressedKeys.has(keyFor(command.key))
                        ? 'use the current user correction in this batch'
                        : 'no supported result',
                };
        }
        if (!context)
            return decision;
        if (context.verifiedBehavior?.spokenAgreement && !stillVisible?.())
            return decision;
        // Preserve the human's actual prompt as the most recent instruction.
        const index = decision.messages.findLastIndex((message) => humanText(message));
        const human = decision.messages[index];
        const userText = humanText(human);
        const management = Boolean(control(userText));
        const injection = contextMessage(context, userText, management);
        if (!injection)
            return decision;
        if (!management && isChineseTurn(userText)) {
            track(session, human, injection, context, stillVisible, undefined, allowExtract);
        }
        const messages = decision.messages.toSpliced(index, 0, injection);
        return { ...decision, messages };
    }, { prepend: true });
}
