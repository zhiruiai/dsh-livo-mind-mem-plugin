const clockInquiry = /几点(?:钟)?|什么时候|何时/u;
const reportedTime =
  /(?:凌晨|上午|中午|下午|晚上|早上)?[零〇一二两三四五六七八九十\d]{1,3}(?:点(?:钟|半|[零〇一二两三四五六七八九十\d]{1,3}分)?|[:：]\d{2})/u;
const relativeClock = new RegExp(
  '^(?:现在|这会儿|目前)(?:是|才|已经)?' +
    reportedTime.source +
    '[，,。；;]\\s*(?:再过|再等|过|等)?(?:半(?:个)?小时|一刻钟|[零〇一二两三四五六七八九十\\d]{1,3}(?:个小时|小时|分钟|刻钟))(?:以后|之后|后)(?:吧|左右)?[。.!！]?$',
  'u',
);

export function relativeClockReply(question: string, reply: string): boolean {
  return clockInquiry.test(question) && relativeClock.test(reply);
}

export function sameClockEvent(query: string, prompt: string): boolean {
  const event = (q: string) =>
    q
      .trim()
      .replace(/^(?:请问[，,]?)?(?:[我咱他她]们|两人|双方)?(?:打算|要|准备|会)?/u, '')
      .replace(clockInquiry, '')
      .replace(/[？?呢呀]$/gu, '')
      .trim();
  const topic = event(query);
  return topic.length >= 2 && topic === event(prompt);
}
const clean = (s: string) => s.replace(/[？?。！!，,]/gu, '').trim();

// Two unrelated hours can have the same value. Reject an explicit change
// of subject (“library closes” / “market closes”) or a new event following
// the hour. An elliptical time on its own remains a possible answer.
export function mismatchedDialogueSubject(question: string, reply: string): boolean {
  const location = /(?:放|收|寄存|保存|设)?在哪|(?:要|应)?到哪个(?:窗口|柜台|站台|地点)/u.exec(
    question,
  );
  if (location && location.index >= 2) {
    const placeSubject =
      /^([\p{Script=Han}]{2,16}?)(?:寄存在|保存在|放在|收在|位于|设在|要到|得去|在)/u.exec(
        reply,
      )?.[1];
    if (
      placeSubject &&
      !/^(?:我记得|我想|应该|大概|大约|好像|其实|就是|应该是)$/u.test(placeSubject) &&
      !question.slice(0, location.index).includes(placeSubject)
    )
      return true;
  }
  const ask = clockInquiry.exec(question),
    time = reportedTime.exec(reply);
  if (!ask || !time) return false;
  // "It's three now; half an hour later" supplies a clock anchor and an
  // offset for the same event. Any named second event still follows the
  // ordinary subject check below.
  if (relativeClockReply(question, reply)) return false;
  const subject = clean(question.slice(0, ask.index));
  const introduced = clean(
    reply
      .slice(0, time.index)
      .split(/[，,。.!！]/u)
      .at(-1) ?? '',
  ).replace(
    /(?:我(?:们)?|你(?:们)?|大约|大概|应该|大致|好像|定在|安排在|改为|改成|要到|是在|是|在|今天|明天|后天|当天)/gu,
    '',
  );
  if (
    subject.length >= 2 &&
    introduced.length >= 2 &&
    !subject.includes(introduced) &&
    !reply.includes(subject)
  )
    return true;
  const expected = clean(question.slice(ask.index + ask[0].length));
  const rest = clean(reply.slice(time.index + time[0].length))
    .replace(/^(?:钟|半|左右|前后|以后|之后|就|才|会|要)+/u, '')
    .replace(/[了啦吧啊]$/u, '');
  return (
    expected.length >= 2 &&
    rest.length >= 3 &&
    !Array.from({ length: expected.length - 1 }, (_, i) => expected.slice(i, i + 2)).some((s) =>
      rest.includes(s),
    )
  );
}
