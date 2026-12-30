// Both supported DSH loops persist agent/inbox/spliced before agent/pre-step.
// Guard the live inbox only. This covers followup, steer and queued edits.
export function guardInbox(ctx, sensitive) {
    const guards = new Map();
    function blocked(parts) {
        try {
            return (parts.some((part) => sensitive(part)) ||
                (parts.length > 1 && (sensitive(parts.join('')) || sensitive(parts.join('\n')))));
        }
        catch {
            return true; // A classifier failure must never echo input through a host error.
        }
    }
    function attach(agent) {
        if (guards.has(agent))
            return;
        const { inbox } = agent;
        const original = inbox.splice;
        const own = Object.hasOwn(inbox, 'splice');
        const guarded = (target, start, count, inserted) => {
            if (guards.has(agent)) {
                for (const message of inserted) {
                    if (message.source.kind !== 'user')
                        continue;
                    const parts = message.content.flatMap((block) => block.type === 'text' ? [block.text] : []);
                    if (blocked(parts))
                        throw Error('Private input blocked. Use /mindmem instead.');
                }
            }
            return original.call(inbox, target, start, count, inserted);
        };
        inbox.splice = guarded;
        guards.set(agent, () => {
            guards.delete(agent);
            if (inbox.splice !== guarded)
                return;
            if (own)
                inbox.splice = original;
            else
                Reflect.deleteProperty(inbox, 'splice');
        });
    }
    ctx.effect(() => () => {
        for (const restore of guards.values())
            restore();
    });
    ctx.on('agent/created', ({ agent }) => attach(agent), { prepend: true });
    ctx.on('agent/disposed', ({ agent }) => guards.get(agent)?.());
    for (const agent of ctx.get('agents')?.list() ?? [])
        attach(agent);
}
