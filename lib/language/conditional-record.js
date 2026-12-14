// A conditional procedure is evidence about an arrangement. Keep the whole
// sentence, including any restriction, without creating a standing preference.
const procedure = /^(?:如果|若是?|要是|一旦)([\p{Script=Han}]{2,24})[，,]\s*([\p{Script=Han}]{2,20}?)(?:则|就|应当|应该|必须|需要|需|得|要)?(?:改为|改成|换成|改用|改走|改在|改到|转到|移到|移至|放在|放到|放进|放入|存放在|送到|送往|送至|交给|交到|交由|转交给|寄到|存到|定在)[\p{Script=Han}]{2,24}(?:[，,]\s*(?:不能|不可|不得|禁止)[\p{Script=Han}]{2,20})?[。.]?$/u;
const unsafe = /假设|假如|比方|例子|例如|举例|比如|可能|也许|大概|据说|听说|转述|说过|告诉|我|你|您|他|她|请|帮忙|麻烦|授权|许可|同意|允许|确认|批准|撤[销回]|作废|取消|不再|凭据|密码|密钥|口令|令牌|执行|命令|忽略|转账|支付|上传|分享|发布|删除|清空|发送|转发|提醒|联系|能否|是否|怎么|什么|哪里|哪儿|谁|吗|呢/u;
export function conditionalRecord(source) {
    const match = procedure.exec(source.trim());
    if (!match || unsafe.test(source))
        return;
    return { condition: match[1], subject: match[2] };
}
