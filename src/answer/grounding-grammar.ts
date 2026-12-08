// Shared eligibility checks for reading Chinese quotations.
export const fold = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s“”「」『』"']/gu, '');
export const unquote = (s: string) =>
  s
    .trim()
    .replace(/^[“「『"‘']|[”」』"’']$/gu, '')
    .trim();
export const stop =
  /[\r\n`{}<>]|https?:\/\/|密[钥码]|口令|令牌|验证码|私钥|门码|支付码|取件码|\b(?:api.?key|password|token|secret)\b/iu;
export const optOut =
  /不要(?:用|提|回答)|别(?:用|提|回答)|不必回忆|猜猜|猜一下|举例|翻译|假设|假如|转述|编造/u;
export const reported =
  /转发|转述|转载|举例|摘录|粘贴|假设|假如|听说|听.{1,5}说|据说|有人说|(?:朋友|同事|老师|队友|妈妈|爸爸|他|她)(?:刚才|刚刚|曾经)?(?:说|问|告诉)|(?:朋友|同事|家人|经理|同学|老师|邻居|室友|妈妈|爸爸|哥哥|姐姐|妹妹|弟弟|他们|她们|他|她)的/u;
export const uncertain = /大概|也许|可能|好像|说不准|不确定|万一|除非|如果|假如|假设/u;
