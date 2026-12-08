export interface PersonalRecord {
  kind: string;
  title: string;
  body: string;
  start: string;
  from: string;
  end: string;
  until: string;
  startSeconds?: string;
  endSeconds?: string;
}

// Interpret only labeled, user-owned records with a complete terminal
// start/end pair. An ordinary message containing a date is just prose.
const stamp = '(\\d{4}-\\d{2}-\\d{2})[ T](\\d{2}:\\d{2})(?::(\\d{2}))?';
const recordPattern = new RegExp(
  '^我的(日历|日程|日志|笔记|备忘录)《([^《》\\r\\n]{1,120})》[：:]\\s*([\\s\\S]{0,2400}?)\\s*(?:开始(?:时间)?)[：:]\\s*' +
    stamp +
    '[；;]\\s*(?:结束(?:时间)?)[：:]\\s*' +
    stamp +
    '[。.]?\\s*$',
  'u',
);
function valid(date: string, clock: string, seconds?: string): boolean {
  const parsed = new Date(date + 'T' + clock + ':' + (seconds ?? '00') + 'Z');
  return (
    Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 16) === date + 'T' + clock
  );
}
export function personalRecord(text: string): PersonalRecord | null {
  if (typeof text !== 'string' || !text.startsWith('我的') || text.length > 2800) return null;
  const m = recordPattern.exec(text);
  if (
    !m ||
    !valid(m[4], m[5], m[6]) ||
    !valid(m[7], m[8], m[9]) ||
    m[4] + 'T' + m[5] + ':' + (m[6] ?? '00') > m[7] + 'T' + m[8] + ':' + (m[9] ?? '00')
  )
    return null;
  return {
    kind: m[1],
    title: m[2],
    body: m[3].trim(),
    start: m[4],
    from: m[5],
    end: m[7],
    until: m[8],
    startSeconds: m[6],
    endSeconds: m[9],
  };
}

export function chineseDay(date: string): string {
  const [year, month, day] = date.split('-');
  return year + '年' + Number(month) + '月' + Number(day) + '日';
}

// Index the content and the interval once. This is a search representation
// only; evidence always points to the full original authorized row.
export function recordIndex(rec: PersonalRecord): string {
  const span =
    rec.start === rec.end
      ? chineseDay(rec.start)
      : chineseDay(rec.start) + ' ' + chineseDay(rec.end);
  const clock = (minutes: string, seconds?: string) =>
    minutes + (seconds && seconds !== '00' ? ':' + seconds : '');
  return (
    rec.title +
    '\n' +
    rec.body +
    '\n' +
    span +
    ' ' +
    clock(rec.from, rec.startSeconds) +
    '–' +
    clock(rec.until, rec.endSeconds)
  );
}

export function timeField(question: string): 'duration' | 'clock' | 'date' | null {
  if (/多少(?:分钟|小时|天)|多长时间|时长|多久|期限|第几天/u.test(question)) return 'duration';
  if (/几点|什么时刻|什么时候|何时|哪个时段|时间段|几分几秒|精确到秒/u.test(question))
    return 'clock';
  if (
    /哪(?:一)?天|哪(?:个)?日期|哪年|哪(?:个)?月|几月|几号|什么日期|具体日期|多少号/u.test(question)
  )
    return 'date';
  return null;
}

// An explicit calendar anchor nominates records in the named interval.
// Relative, multiple, or ambiguous anchors are left to semantic retrieval.
export function calendarAnchor(
  question: string,
): { day: boolean; matches: (rec: Pick<PersonalRecord, 'start'>) => boolean } | null {
  if (/前一天|后一天|[一两二三\d]+天[前后]|次日|前一日|后[一两二三\d]日/u.test(question))
    return null;
  const normalized = question
    .normalize('NFKC')
    .replace(/[一二两三四五六七八九十]{1,3}(?=月|日|号)/gu, (n) => {
      const digit = (c: string) => '零一二三四五六七八九'.indexOf(c === '两' ? '二' : c);
      if (n.length === 1 && n !== '十') return String(digit(n));
      if (!/^[一二三]?十[一二三四五六七八九]?$/u.test(n)) return n;
      const [tens, units] = n.split('十');
      return String((tens ? digit(tens) : 1) * 10 + (units ? digit(units) : 0));
    });
  const matches = [...normalized.matchAll(/(?:(\d{4})年)?(\d{1,2})月(?:(\d{1,2})(?:日|号))?/gu)];
  if (matches.length !== 1) return null;
  const [, year, month, day] = matches[0];
  if (+month < 1 || +month > 12 || (day && (+day < 1 || +day > 31))) return null;
  const parts = [month.padStart(2, '0'), day?.padStart(2, '0')].filter(Boolean);
  return {
    day: Boolean(day),
    matches: (rec) => {
      const a = rec.start.split('-');
      return (!year || year === a[0]) && a[1] === parts[0] && (!day || a[2] === parts[1]);
    },
  };
}

// The subject event precedes the reference, the requested activity follows it.
// A second reference or an unresolved relative date would need another join.
export function relatedDayQuestion(
  text: string,
): { anchor: string; target: string; offset: number; hours: [number, number] | null } | null {
  const markers = [
    ...text.matchAll(
      /(那天|当天|当日|同日|同一天|翌日|次日|第二天|前一天|前一日|后一天)(?:的)?(凌晨|清晨|早晨|早上|上午|中午|午间|下午|傍晚|晚上|夜里|夜间)?/gu,
    ),
  ];
  if (markers.length !== 1) return null;
  const [marker] = markers,
    left = text.slice(0, marker.index).trim(),
    right = text.slice(marker.index + marker[0].length).trim();
  if (
    left.length < 3 ||
    right.length < 4 ||
    !/[哪谁几何]|什么|多少|多长|如何|怎么|叫啥|[？?]/u.test(right)
  )
    return null;
  if (
    /假设|假如|如果|可能是|也许是|还是|或者|(?:还)?没(?:有)?(?:去|参加|做|举行|开会)|本来打算|本打算/u.test(
      left,
    ) ||
    (left.match(/[\d一二三四五六七八九十]{1,2}月/gu) ?? []).length > 1
  )
    return null;
  const windows: Record<string, [number, number]> = {
    凌晨: [0, 6],
    清晨: [4, 9],
    早晨: [5, 10],
    早上: [5, 11],
    上午: [6, 12],
    中午: [11, 14],
    午间: [11, 14],
    下午: [12, 18],
    傍晚: [16, 20],
    晚上: [18, 24],
    夜里: [19, 24],
    夜间: [19, 24],
  };
  const offset = /前/u.test(marker[1]) ? -1 : /翌|次|第二|后/u.test(marker[1]) ? 1 : 0;
  return { anchor: left, target: right, offset, hours: windows[marker[2]] ?? null };
}

export function offsetCalendarDay(date: string, offset: number): string {
  const day = new Date(date + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}
