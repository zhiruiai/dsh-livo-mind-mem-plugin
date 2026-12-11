import { createHash } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm';
import { checkStream, replyFromRecord, textReply } from '../answer/answer-check.js';
import type { MemoryEngine } from '../memory/engine.js';
import type { ForgetReceipt } from '../memory/types.js';

interface WriteConfirmation {
  declaration?: string;
  speakerVisible?: () => boolean;
  speakerScope?: (message: { source: object }) => boolean;
  text?: string;
  report?: ForgetReceipt;
  signal?: AbortSignal;
  revision?: ReturnType<MemoryEngine['revision']>;
}

interface PendingAcknowledgment {
  humanId: string;
  expires: number;
  revision: ReturnType<MemoryEngine['revision']>;
  used: boolean;
  source?: string;
  reply?: string;
  signal?: AbortSignal;
  readingDeclaration?: boolean;
  speakerVisible?: () => boolean;
  speakerScope?: WriteConfirmation['speakerScope'];
}

const lifetime = 120_000;
const maxSessions = 128;
const acknowledgment = Object.freeze({ fallback: '已记下。' });
// Only after a private speaker's exact words commit. Match one complete
// absence statement, so a real answer or follow-up stays with the reader.
const speakerAcknowledgment = Object.freeze({
  ...acknowledgment,
  fallbackWhen: {
    prefix: /^[根现记]/u,
    matches: (answer: string) =>
      /^(?:根据(?:已有|现有)?记忆[，,]\s*|(?:现有)?记忆中[，,]?\s*)(?:没有|未找到|没有找到)(?:关于[\p{Script=Han}A-Za-z0-9]{1,40}的(?:具体|相关|详细)?|相关)(?:信息|记录)[。.!！]?$/u.test(
        answer,
      ) && !/但是|不过|然而|建议|你可以|您可以|请到|请去/u.test(answer),
  },
});
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256;
const textOnly = (message: { content: readonly { type: string; text?: string }[] }) =>
  Array.isArray(message?.content) &&
  message.content.length > 0 &&
  message.content.every((block) => block?.type === 'text' && typeof block.text === 'string');
const sourceHash = (text: string) => createHash('sha256').update(text).digest('hex');

// Only report this operation's scoped result. Never echo the key, a stored
// value, or claim that chat history, backups, and other scopes were erased.
export function forgetReceipt(report: ForgetReceipt, chinese = false): string | null {
  if (report?.duplicate === true)
    return chinese ? '这条删除命令已处理，本次未重复删除。' : 'Erase command already processed.';
  if (report?.duplicate !== false || !Number.isSafeInteger(report.deleted) || report.deleted < 0)
    return null;
  if (!chinese) return 'Erased ' + report.deleted + ' memory record(s).';
  return report.deleted
    ? '已删除 ' + report.deleted + ' 条本地记忆记录。'
    : '本次没有删除任何本地记忆记录。';
}

function matchesTurn(request: GenerateOptions, entry: PendingAcknowledgment) {
  if (request.purpose != null || !Array.isArray(request.messages)) return false;
  const at = request.messages.findLastIndex((m) => m?.source?.kind === 'user');
  const human = request.messages[at];
  if (
    at < 0 ||
    human.id !== entry.humanId ||
    human.role !== 'user' ||
    !textOnly(human) ||
    (entry.speakerScope && !entry.speakerScope(human)) ||
    request.messages
      .slice(at + 1)
      .some(
        (m) =>
          m?.role !== 'user' ||
          !['runtime-context', 'skill-catalog'].includes(m.source?.kind ?? '') ||
          !textOnly(m),
      )
  )
    return false;
  return (
    !entry.source ||
    (human.content.length === 1 &&
      human.content[0].type === 'text' &&
      sourceHash(human.content[0].text.trim()) === entry.source)
  );
}

/** The caller confirms only an actual commit of a pure human declaration. */
export function installWriteAcknowledgment(ctx: Context, engine: MemoryEngine) {
  const entries = new Map<string, PendingAcknowledgment>();
  ctx.effect(() => () => entries.clear());
  ctx.on('llm/stream', (request, next) => {
    const sessionId = request.sessionId;
    if (!sessionId) return next();
    const entry = entries.get(sessionId);
    if (!entry || entry.used || !matchesTurn(request, entry)) return next();
    entry.used = true;
    const current = () =>
      request.sessionId === sessionId &&
      entries.get(sessionId) === entry &&
      !request.signal?.aborted &&
      !entry.signal?.aborted &&
      (entry.readingDeclaration || Date.now() < entry.expires) &&
      engine.revision() === entry.revision;
    if (entry.speakerScope && entry.speakerVisible) {
      const visible = entry.speakerVisible;
      return textReply(() =>
        current() && matchesTurn(request, entry) && visible()
          ? acknowledgment.fallback
          : '无法确认这条记录。',
      );
    }
    if (!current()) return next();
    if (entry.reply) return replyFromRecord(next, entry.reply, current);
    // checkStream already handles byte-for-byte passthrough, typed deltas,
    // usage and finish reasons. A partially closed native block is ineligible
    // for a write receipt even if its last few visible characters are a refusal.
    let opened = false,
      closed = false,
      consistent = true;
    async function* inspect(stream: AsyncIterable<StreamChunk>): AsyncGenerator<StreamChunk> {
      for await (const chunk of stream) {
        if (chunk.type === 'block-start') {
          if (opened || closed) consistent = false;
          opened = true;
        } else if (chunk.type === 'block-end') {
          if (closed) consistent = false;
          closed = true;
        } else if (chunk.type === 'text-delta' && closed) consistent = false;
        yield chunk;
      }
    }
    const stream = checkStream(
      inspect(next()),
      entry.speakerVisible ? speakerAcknowledgment : acknowledgment,
      () =>
        consistent &&
        (!opened || closed) &&
        current() &&
        (!entry.source || matchesTurn(request, entry)) &&
        (!entry.speakerVisible || entry.speakerVisible()),
    );
    if (!entry.source) return stream;
    // The exact committed statement claimed this stream before its deadline.
    // Keep it in the same bounded map while the provider queues or generates.
    entry.readingDeclaration = true;
    return (async function* () {
      try {
        yield* stream;
      } finally {
        entry.readingDeclaration = false;
      }
    })();
  });
  return (session: { id: string }, humanId: string, receipt?: WriteConfirmation) => {
    if (!id(session?.id) || !id(humanId)) return;
    let source, reply;
    if (receipt) {
      if (receipt.signal?.aborted) return;
      if (typeof receipt.declaration === 'string') source = sourceHash(receipt.declaration);
      else {
        if (!receipt.report || typeof receipt.text !== 'string') return;
        reply = forgetReceipt(receipt.report, receipt.text.startsWith('记忆删除'));
        if (!reply) return;
        source = sourceHash(receipt.text);
      }
    }
    const now = Date.now();
    for (const [key, e] of entries)
      if (e.expires <= now && !e.readingDeclaration) entries.delete(key);
    if (entries.get(session.id)?.humanId === humanId) return;
    entries.delete(session.id);
    if (entries.size >= maxSessions) {
      const oldest = entries.keys().next();
      if (!oldest.done) entries.delete(oldest.value);
    }
    entries.set(session.id, {
      humanId,
      expires: now + lifetime,
      revision: receipt?.revision ?? engine.revision(),
      used: false,
      source,
      reply: reply ?? undefined,
      signal: receipt?.signal,
      speakerVisible: typeof receipt?.declaration === 'string' ? receipt.speakerVisible : undefined,
      speakerScope: typeof receipt?.declaration === 'string' ? receipt.speakerScope : undefined,
    });
  };
}
