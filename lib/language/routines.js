// Parse the same scoped predicate in a question and a declaration. A venue
// for breakfast on Friday says nothing about lunch there or other weekdays.
const context = /^(?:后来|现在|目前|最近)?(?:我(?:一般|通常|现在|目前)?在?|在)?((?:[春夏秋冬]天(?:每到)?)?(?:周末|工作日|平日|(?:星期|周)[一二三四五六日天])(?:上班前|下班后|上午|下午|晚上|早上)?|午休时|出差时|排练后|放学后|(?:在|去)[\p{Script=Han}]{2,10}时)[，,]?我?(.+)$/u;
const habits = /^(?:一般|通常|往往|总是|一直|固定|习惯|最喜欢|喜欢|现在|目前|后来|以后|改为|改成|都|爱|会){0,4}/u;
const activity = /^(.*?)(吃[早午晚]饭|吃[早午晚]餐|散步|跑步|游泳|运动|健身|看书|阅读|自习|学习|办公|练琴|练球|买菜)?$/u;
const placeChange = /^的?([\p{Script=Han}]{2,12}?)(?:的?地点|的地方)(?:(?:已经|现在|后来)?(?:改成|改到|换成|换到|搬到|移到)了?|改了[，,]现在我都?去)([\p{Script=Han}]{2,20}?)了?$/u;
const location = (scene, purpose, value, preference = '') => ({
    scene,
    purpose,
    cue: scene +
        preference +
        (purpose === '看书' ? '阅读' : purpose.replace(/^吃([早午晚])饭$/u, '吃$1餐')) +
        '去处',
    value,
});
function sceneOf(s) {
    return s.replace('每到', '').replace('星期', '周').replace('周天', '周日');
}
// A negative change may still be confined to an explicitly different time.
// Only exclude a whole, single-scene change. Generic cancellations still win.
export function separateRevision(text, scene) {
    const match = context.exec(text);
    if (!match ||
        !/^不(?:再)?去[\p{Script=Han}]{2,15}了?[，,]改去[\p{Script=Han}]{2,20}$/u.test(match[2]))
        return false;
    const part = /^(周[一二三四五六日])?(早上|上午|下午|晚上)$/u;
    const a = part.exec(scene), b = part.exec(sceneOf(match[1]));
    return (!!a &&
        !!b &&
        !/周|星期|早上|上午|下午|晚上/u.test(match[2]) &&
        (a[1] !== b[1] || a[2].replace('早上', '上午') !== b[2].replace('早上', '上午')));
}
export function routine(text, question = false, purpose) {
    if (!question &&
        /哪|什么|可能|也许|没|不|暂时|朋友|同事|同学|以前|明天|今天|打算|准备|计划|偶尔|有时|和|或者|还是|但|刚才|一起|然后|又去|再去|再换|改天|有空/u.test(text))
        return;
    if (/作废|失效|取消|撤回|说错|改天|临时|待定|曾经|原来|没定/u.test(text))
        return;
    const statement = text.replace(/^(?:(?:这阵子|因为|由于|最近)[\p{Script=Han}]{2,16}(?:维修|闭馆|停业|关门)[，,])?我把/u, '我');
    const match = context.exec(statement
        .replace(/^[\p{Script=Han}]{2,14}(?:装修|闭馆|停业|维修)[，,]/u, '')
        .replace(/^(我?)每(?=周|星期)/u, '$1'));
    if (!match)
        return;
    const scene = sceneOf(match[1]);
    const change = !question && placeChange.exec(match[2]);
    if (change)
        return location(scene, change[1], change[2]);
    const action = match[2].replace(habits, '');
    const preference = /最喜欢|喜欢/u.exec(match[2].slice(0, -action.length))?.[0] ?? '';
    if (/^(?:去|听|喝|吃|用|穿|看|选)(?:了|过)|[过了]$/u.test(action))
        return;
    const go = /^(?:改去|转去|换去|去)([\p{Script=Han}]{2,32})$/u.exec(action);
    if (go) {
        // Bind the literal activity from the question. Never interpolate it
        // into a regex, or take the end of a longer activity as a new venue.
        if (question) {
            const ask = /^(哪儿|哪里|哪家|什么地方)([\p{Script=Han}]{2,12})?$/u.exec(go[1]);
            return ask ? location(scene, ask[2] ?? '', ask[1], preference) : undefined;
        }
        if (purpose && go[1].endsWith(purpose)) {
            const venue = go[1].slice(0, -purpose.length);
            if (venue.length < 2 ||
                /(?:练习|学习|参加|进行|看|做|练|打|吃|每|再|然后|去过|去过的|路过|打算|准备|之前|以后|先去)$/u.test(venue))
                return;
            return location(scene, purpose, venue, preference);
        }
        const parts = activity.exec(go[1]);
        if (!parts || parts[1].length < 2)
            return;
        return location(scene, parts[2] ?? '', parts[1], preference);
    }
    const choice = /^(听|喝|吃|用|穿|看|选)(?:的[\p{Script=Han}]{1,6}?(?:已经|现在)?(?:改成|换成)了?)?([\p{Script=Han}]{1,16})$/u.exec(action);
    if (!choice || (question && !/^(?:什么|哪种)(?:音乐|歌)?$/u.test(choice[2])))
        return;
    if (question && choice[1] !== '听' && /音乐|歌/u.test(choice[2]))
        return;
    return { scene, cue: scene + preference + choice[1], value: choice[2] };
}
