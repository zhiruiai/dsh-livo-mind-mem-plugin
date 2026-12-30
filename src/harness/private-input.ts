import { sensitiveBoundaryInput } from '../language/boundaries.js';
import { contact, forbidden, type privatePolicy } from '../memory/private-fields.js';
import { control } from './commands.js';

// undefined = ordinary route, null = refuse the whole turn. Never split a
// mixed message or let an unsupported private request fall back to the model.
export function privateOperation(text: string, policy: ReturnType<typeof privatePolicy>) {
  const raw = text.replace(/^(?:vault|私密)\s+/iu, '');
  if (raw === text && !policy.sensitive(text)) return;
  if (forbidden(text) || /[\r\n]/u.test(text)) return null;
  const op = control('memory ' + raw) ?? control(raw);
  if (op && op.kind !== 'write')
    return op.key ? { ...op, key: policy.field(op.key) ?? op.key } : op;
  if (op) return validate(op.key, op.value);

  const s = raw
    .trim()
    .replace(/[。.!！?？]+$/u, '')
    .trim();
  const question = s.match(
    /^(?:我的(.+?)(?:是什么|是多少|是啥|是哪里|在哪里|在哪|呢)?|what(?:'s| is) my (.+))$/iu,
  );
  const key = question && policy.field(question[1] ?? question[2]);
  if (key) return { kind: 'get' as const, key };
  const declaration = s.match(
    /^(?:(?:请)?记住[，, ]*)?(?:我的|my )(.+?)(?:是|[:：=]| is )\s*(.+)$/iu,
  );
  if (
    !declaration ||
    !policy.field(declaration[1]) ||
    /[?？]/u.test(raw) ||
    /[。；;，,]|(?:吗|呢)$|不确定|也许|可能|是不是|什么|多少|哪里/u.test(declaration[2])
  )
    return null;
  return validate(declaration[1], declaration[2]);

  function validate(label: string, value: string) {
    const key = policy.field(label) ?? label;
    if (
      value.length > 1000 ||
      (!contact(key, value) &&
        (key === '手机号' || key === '邮箱' || key === '身份证号' || sensitiveBoundaryInput(value)))
    )
      return null;
    return { kind: 'write' as const, key, value };
  }
}
