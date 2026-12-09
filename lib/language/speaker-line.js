// Labels used for configuration, document headings or host roles are not speakers.
export const hostRoleLine = /^\s*(?:系统|助手|工具|日志|用户|模型|system|assistant|tool|log|user)\s*[:：]/iu;
const reserved = /^(?:用户|系统|助手|工具|代码|问题|答案|问|答|例|例子|示例|备注|说明|记录|时间|日期|地点|姓名|职业|地址|主题|标题|消息|通知|会议纪要|偏好|资料|记忆|更正(?:一下)?|提醒|时区|计划|标签|工作区|语言|编辑器|邮箱|昵称|背景|请.*|记住.*|我的.*|从(?:明天|后天|现在)(?:起|开始|生效))$/u;
export function speakerLine(text) {
    const m = /^([\p{Script=Han}·]{1,8})[：:]\s*(\S.{0,470})$/u.exec(text.trim());
    if (!m)
        return;
    const speaker = m[1].replace(/(?:问道|说道|回答说|答道|问|说)$/u, '');
    if (!speaker || reserved.test(speaker))
        return;
    return { speaker, body: m[2], asks: /[？?]|(?:吗|么|呢)[。！!]?$/u.test(m[2]) };
}
