import { safeBoundarySource } from '../language/boundaries.js';
import { consolidateEpisodes } from '../memory/consolidation.js';
import { keyFor } from '../memory/engine.js';
import { topicProposer } from '../retrieval/topic-proposer.js';
import { humanText } from './commands.js';
import { measure } from './diagnostics.js';
import { digest } from './identity.js';
export function createAdmissionQueue(ctx, engine, background, track, confirmWrite) {
    const batches = new Set();
    // Stage extraction during preparation. Apply writes only once the original
    // human input actually enters the durable log, using the host event clock.
    const pending = new WeakMap();
    let recent = new WeakMap();
    let revision = engine.externalRevision();
    function refreshRevision() {
        const current = engine.externalRevision();
        if (revision !== current) {
            revision = current;
            recent = new WeakMap();
        }
    }
    function commitOperation(session, staged, id, operation, at) {
        // This exact admission may be redelivered after a temporary SQLite
        // failure. Consume it only after its transaction has completed.
        operation.admittedAt = at;
        refreshRevision();
        const request = { ...operation.input, at };
        if (operation.kind === 'forget') {
            const external = engine.externalRevision();
            const report = measure('forget', () => engine.forget(request));
            staged.delete(id);
            recent = new WeakMap();
            const revision = engine.revision();
            if (operation.acknowledge && external === engine.externalRevision()) {
                confirmWrite(session, id, {
                    report,
                    text: request.text,
                    signal: operation.signal,
                    revision,
                });
            }
            return;
        }
        if (operation.kind === 'write') {
            const before = engine.revision(), external = engine.externalRevision();
            const report = measure('write', () => operation.dialogue
                ? engine.importDialogue({ ...request, text: operation.dialogue })
                : engine.write(request));
            staged.delete(id);
            const protectedReply = track.afterWrite(session, id, before, external);
            if (operation.acknowledge &&
                report.stored &&
                report.keys.some((key) => request.facts?.some((f) => keyFor(f.key) === key)))
                confirmWrite(session, id);
            if (operation.observationReceipt &&
                !operation.signal?.aborted &&
                report.stored &&
                !report.duplicate) {
                const visible = () => engine
                    .listObservations({ ...request, at: Date.now() }, operation.dialogue ? 'passage' : 'personal')
                    .some((row) => row.id === id && row.value === (operation.dialogue ?? request.text));
                if (visible())
                    confirmWrite(session, id, {
                        declaration: request.text,
                        signal: operation.signal,
                        speakerVisible: operation.observationReceipt === 'speaker' ? visible : undefined,
                        speakerScope: operation.speakerScope,
                    });
            }
            if (operation.boundary)
                recent.delete(session);
            // A topic commit also advances the SQLite revision. Leave its cursor
            // due for the next write instead of invalidating this turn's evidence.
            if (!protectedReply &&
                report.stored &&
                operation.modelRoute &&
                engine.topicBatchDue(request)) {
                const group = digest([request.role, request.subject]);
                if (!batches.has(group)) {
                    batches.add(group);
                    const signal = background;
                    const propose = topicProposer({ ...operation.modelRoute, sessionId: session.id, signal });
                    // Only committed history enters a batch. A fresh snapshot wins
                    // against edits or erasures made while the auxiliary model runs.
                    void consolidateEpisodes({ engine, read: request, propose, maxEvents: 20, signal })
                        .then((snapshot) => {
                        if (!signal.aborted)
                            engine.commitTopicBatch({ read: request, ...snapshot });
                    })
                        .catch(() => { })
                        .finally(() => batches.delete(group));
                }
            }
        }
        // Only live human inputs enter this cache. A fork, resumed Session or
        // plugin reload starts without inherited transcripts.
        if (operation.kind === 'observe')
            staged.delete(id);
        if (operation.rememberRecent) {
            recent.set(session, [...(recent.get(session) ?? []).slice(-3), request.text.slice(0, 500)]);
        }
    }
    ctx.on('session/event', (session, event) => {
        if (event.type !== 'user/message' || event.data.source.kind !== 'user')
            return;
        const staged = pending.get(session), id = event.data.id, operation = staged?.get(id);
        if (!staged || !operation)
            return;
        if (operation.speakerScope && !operation.speakerScope(event.data)) {
            staged.delete(id);
            return;
        }
        const admitted = humanText(event.data);
        const source = operation.boundary ? safeBoundarySource(admitted) : admitted;
        if (source !== operation.input.text ||
            (operation.kind === 'forget' && event.data.content.some((block) => block.type !== 'text')) ||
            (operation.dialogue &&
                (event.data.content.length !== 1 || event.data.content[0]?.type !== 'text')))
            return;
        if (operation.observationReceipt &&
            (event.data.content.length !== 1 || event.data.content[0]?.type !== 'text')) {
            operation.observationReceipt = undefined;
        }
        commitOperation(session, staged, id, operation, operation.admittedAt ?? event.time);
    });
    function begin(session) {
        // Recover already admitted events before serving another turn. If the
        // store still fails, surface the fault without queuing further writes.
        // Abandoned preparations have no authenticated admission timestamp.
        const previous = pending.get(session);
        if (previous)
            for (const [id, op] of previous) {
                if (op.admittedAt !== undefined)
                    commitOperation(session, previous, id, op, op.admittedAt);
            }
        const staged = new Map();
        pending.set(session, staged);
        return staged;
    }
    return {
        begin,
        refreshRevision,
        recentFor: (session) => recent.get(session) ?? [],
        clearRecent: () => {
            recent = new WeakMap();
        },
    };
}
