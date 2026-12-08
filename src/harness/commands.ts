import type { UserMessage } from '@deepseek-ai/dsh-llm';

type Control =
  | { kind: 'write'; key: string; value: string }
  | { kind: 'get'; key: string }
  | { kind: 'forget'; key?: string };

export function control(text: string): Control | undefined {
  const set = text.match(/^(?:memory set|记忆设置)\s+([^=\r\n]{1,100})\s*=\s*([^\r\n]{1,1000})$/iu);
  if (set && set[1].trim() && set[2].trim())
    return { kind: 'write', key: set[1].trim(), value: set[2].trim() };
  const get = text.match(/^(?:memory get|记忆查询)\s+([^\r\n]{1,100})$/iu);
  if (get) return { kind: 'get', key: get[1].trim() };
  const forget = text.match(/^(?:memory forget|记忆删除)\s+([^\r\n]{1,100})$/iu);
  if (forget) {
    const key = forget[1].trim();
    return { kind: 'forget', key: /^(?:all|全部)$/iu.test(key) ? undefined : key };
  }
}

// A conversational command consumes one complete message. Additional
// questions or instructions in the same input belong to the ordinary reader.
export function singleForget(text: string) {
  const tail = text.replace(/^(?:memory forget|记忆删除)\s+/iu, '');
  return !/[\r\n；;？！?。]|[.!](?:\s|$)|[,，]\s*(?:请|还|再|也|并|另|能|what|and)|(?:然后|顺便|并且|另外|同时|并告诉我)|\band\s+(?:tell|show|ask|what|where|how|also)\b/iu.test(
    tail,
  );
}

export function humanText(message: UserMessage): string {
  if (message.role !== 'user' || message.source?.kind !== 'user' || !message.id) return '';
  return message.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
}
