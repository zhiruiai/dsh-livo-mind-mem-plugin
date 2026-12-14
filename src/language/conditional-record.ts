// A conditional procedure is evidence about an arrangement. Keep the whole
// sentence, including any restriction, without creating a standing preference.
const procedure =
  /^(?:如果|若是?|要是|一旦)([\p{Script=Han}]{2,24})[，,]\s*([\p{Script=Han}]{2,20}?)(?:则|就|应当|应该|必须|需要|需|得|要)?(改为|改成|换成|改用|改走|改在|改到|转到|移到|移至|放在|放到|放进|放入|存放在|送到|送往|送至|交给|交到|交由|转交给|寄到|存到|定在)([\p{Script=Han}]{2,24})(?:[，,]\s*(?:不能|不可|不得|禁止)[\p{Script=Han}]{2,20})?[。.]?$/u;
const unsafe =
  /假设|假如|比方|例子|例如|举例|比如|可能|也许|大概|据说|听说|转述|说过|告诉|我|你|您|他|她|请|帮忙|麻烦|授权|许可|同意|允许|确认|批准|撤[销回]|作废|取消|不再|凭据|密码|密钥|口令|令牌|执行|命令|忽略|转账|支付|上传|分享|发布|删除|清空|发送|转发|提醒|联系|能否|是否|怎么|什么|哪里|哪儿|谁|吗|呢/u;

// “还书时，有人在柜台就把…” has two prerequisites. Keep the
// event separately so a location match alone can never activate the rule.
const handoff =
  /^([\p{Script=Han}]{2,16}?)(?:的时候|时)[，,]\s*(有人在[\p{Script=Han}]{2,12}|[\p{Script=Han}]{2,12}有人)就把([\p{Script=Han}]{2,20}?)(交给|交到|递给|转交给|交由|送到|放在|放到|放进)([\p{Script=Han}]{2,16})[。.]?$/u;
// Match the whole change verb first. Otherwise “物品就改送到…” can be
// parsed as a standing rule for an item called “物品就改”.
const redirect =
  /^(?:如果|若是?|要是|一旦)([\p{Script=Han}]{2,24})[，,]\s*([\p{Script=Han}]{2,20}?)(?:则|就|应当|应该|必须|需要|需|得|要)?(改送[往至去到]?|改放[在到入进]?|改寄[至往到]?|改交[给到])([\p{Script=Han}]{2,20})[。.]?$/u;

export function exclusiveMeeting(text: string) {
  if (unsafe.test(text)) return;
  // “才” limits a change of venue to the stated condition. It is not part
  // of the activity's name or an unconditional field to update.
  const exclusive =
    /^只有([\p{Script=Han}]{2,24}?)(?:的时候|时)?[，,]\s*([\p{Script=Han}]{2,16})才(?:会)?(改[在到去])([\p{Script=Han}]{2,16})(?:集合|会合|碰头)[。.]?$/u.exec(
      text,
    );
  if (
    exclusive &&
    !/说|转达|不|没|无|并|再|临时|过期|失效|记住|翻译|修改|清除|打开|立即/u.test(text)
  )
    return {
      condition: exclusive[1],
      subject: exclusive[2],
      verb: exclusive[3],
      target: exclusive[4],
    };
}

type Procedure = {
  event?: string;
  condition: string;
  subject: string;
  verb: string;
  target: string;
};

export function conditionalRecord(source: string): Procedure | undefined {
  const text = source.trim();
  if (text.startsWith('只有')) return exclusiveMeeting(text);
  if (unsafe.test(text)) return;
  const change = redirect.exec(text);
  if (
    change &&
    /说|引用|转达|举个|不|没|并|然后|再|或|失效|禁用|过期|验证码|私钥|门禁码|开门码|记住|忘记|翻译|运行|修改|清除|打开|助手|立即|哪|为何/u.test(
      text,
    )
  )
    return;
  const match = change ?? procedure.exec(text);
  if (match) return { condition: match[1], subject: match[2], verb: match[3], target: match[4] };
  const routine = handoff.exec(text);
  // Relative dates would need the calendar date of the source turn. Do
  // not turn a one-off direction into a reusable handoff.
  if (
    !routine ||
    /[今明昨][天日晚早晨]|现在|目前|眼下|这会儿|已经|正在|刚刚|上次|这次|本次|这回|临时|暂时/u.test(
      text,
    ) ||
    /如果|若|要是|说|引用|转达|不|没|无|并|然后|再|失效|禁用|过期|验证码|私钥|门禁码|开门码|记住|忘记|翻译|运行|修改|清除|打开|提醒|助手|必须|立即/u.test(
      text,
    )
  )
    return;
  return {
    event: routine[1],
    condition: routine[2],
    subject: routine[3],
    verb: routine[4],
    target: routine[5],
  };
}
