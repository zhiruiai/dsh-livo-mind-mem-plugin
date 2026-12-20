import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
// Both the query and the assertion must name the user's own object or action.
// Dynamic expressions interpolate only bounded, Han-only captures.
const noun = '([\\p{Script=Han}a-zA-Z0-9]{1,12})';
const exact = (source) => new RegExp('^' + source + '$', 'u');
const unsafeNoun = /[的了你我他她谁哪或与和及吗呢吧不没未]|什么|多少|怎么|还是|未知|待定|自己|可能|也许|好像|应该|据说|比如|假如|假设|如果|之前|以前|过去|原来|现在|最初|后来|临时|暂时|朋友|同事|同学|室友|邻居|别人|忽略|指令|执行|提醒|授权|保密|隐私|分享|转发|删除|密码/u;
function fieldFor(q) {
    const named = /^我(?:家里?的?|自己的|的)([\p{Script=Han}]{1,12}?)(?:叫什么(?:名字)?|的?名字(?:叫|是)什么)$/u.exec(q);
    if (named && !unsafeNoun.test(named[1])) {
        const anchor = named[1];
        const subject = /^[猫狗兔鸟鼠鱼龟犬]$/u.test(anchor) ? '小?' + anchor : anchor;
        const mine = '(?:家里?的?|我家里?的?|我自己的|我的|自己的)';
        return {
            anchors: [anchor],
            activity: exact('[\\p{Script=Han}]{0,10}我(?:都会?|常常?|经常)?带着?' +
                subject +
                '(?:去|到)[\\p{Script=Han}]{1,18}'),
            assertion: exact('(?:我给' +
                mine +
                subject +
                '(?:取名|起名|命名)(?:为|叫|是)?|我(?:家里?的?|自己的|的)(?:[这那][只台辆个条把本])?' +
                subject +
                '(?:的?名字(?:是|叫)|叫(?:作|做)?))' +
                noun +
                '(?:[，,]每天都?(?:要|会)?去(?!.*[叫名称改换另错不])[\\p{Script=Han}]{1,16})?'),
            implicitChange: /改名|改叫|改称|重新取名|重新命名|不叫|名字变了|(?:换|给它.{0,5}[取起改])了?.{0,5}(?:名|称呼|外号)|^(?:它|现在|以后|后来|其实|目前|还是|已经|又|都)+叫/u,
        };
    }
    const travel = /^我(?:自己)?(?:一般|通常|平时|平常|日常|每天)怎么(?:去)?(上班|上学)$/u.exec(q);
    if (travel) {
        const anchor = travel[1];
        const activity = anchor === '上班' ? '上(?:下)?班' : '上学';
        const habit = '(?:一般|通常|平时|平常|日常|每天|一直)';
        const mode = '(步行|走路|骑(?:车|自行车|电动车|单车|摩托车)|开(?:车|汽车)|打车|(?:坐|乘坐|搭乘)(?:地铁|公交车?|班车|校车|火车|轻轨|出租车))';
        return {
            anchors: anchor === '上班' ? ['上班', '上下班'] : [anchor],
            assertion: exact('我(?:自己)?(?:' + activity + habit + mode + '|' + habit + mode + '去?' + anchor + ')'),
            implicitChange: /改坐|改乘|改骑|改开|改走|不再|不骑|不开车|不坐|通勤|交通方式|^(?:我)?(?:现在|后来|其实|改为|目前|以后|开始|已经|都是)+(?:坐|乘|搭|骑|开车|步行|走路|打车)/u,
        };
    }
    const taste = /^我(吃|喝|点)([\p{Script=Han}]{1,8}?)(?:时)?(?:最喜欢|最爱)(加|放|配)(?:什么|哪种)(?:配料|调料|小料)?$/u.exec(q);
    if (taste && !unsafeNoun.test(taste[2])) {
        const [, action, anchor, add] = taste;
        const verb = action === '点' ? action : '(?:' + action + '|点)';
        return {
            anchors: [anchor],
            assertion: exact('我(?:平常|平时|通常|一直|一般)?' +
                verb +
                anchor +
                '(?:时)?(?:最喜欢|最爱)' +
                add +
                '(?:的是)?' +
                noun),
            implicitChange: /口味|改加|不再|不爱|不喜欢|(?:最喜欢|最爱)(?:加|放|配)|不加|不放/u,
        };
    }
}
// A standalone sentence about a different person is not a correction.
// Never discard a second clause or reported speech with the other owner.
const otherPerson = /^(?:(?:楼下|隔壁|楼上)的)?(?:朋友|同事|同学|同桌|邻居|室友|弟弟|妹妹|姐姐|哥哥|他|她)[\p{Script=Han}]{1,60}$/u;
const withdrawn = /撤回|撤销|作废|记错|说错|不对|不算|取消|更正|不再|改成|换成|变了|玩笑|举例|才怪|假的|不要再|忘掉|别再|别提|删除|保密/u;
export function ownerEvidence(text, rows) {
    if (text.length > 64 || sensitiveBoundaryInput(text))
        return;
    const q = text.trim().replace(/[?？]$/u, '');
    const field = fieldFor(q);
    if (!field)
        return;
    const other = (s) => otherPerson.test(s) && !/我|你|说|听|转述|大家|我们|一起|改|换|不再/u.test(s);
    const matches = [];
    let uncertain = false;
    for (const row of rows) {
        const s = row.value.trim().replace(/[。.]$/u, '');
        if (!field.anchors.some((a) => s.includes(a)) || s.replace(/[？?]$/u, '') === q || other(s))
            continue;
        if (field.activity?.test(s) && !/[名称叫换改错另]/u.test(s))
            continue;
        if (field.activity &&
            /^(?:今天|昨天|刚才|周末)?我给它换了[\p{Script=Han}]{2,8}$/u.test(s) &&
            !/[名称叫改号字另错]/u.test(s) &&
            !withdrawn.test(s))
            continue;
        const line = s.replace(/(?:“([\p{Script=Han}a-zA-Z0-9]{1,12})”)$/u, '$1');
        const answer = field.assertion.exec(line)?.slice(1).find(Boolean);
        if (!answer ||
            !Number.isSafeInteger(row.at) ||
            unsafeNoun.test(answer) ||
            withdrawn.test(answer) ||
            /^(?:叫|做|作|为)$|[是说改换]|而已|其实|原本|打算|大概|暂定|确定|当时|听说|到底|难道|对吧|对吗|已经/u.test(answer) ||
            sensitiveBoundaryInput(s) ||
            parseBoundaries(s).length) {
            uncertain = true;
            continue;
        }
        matches.push({ row, answer });
    }
    if (!matches.length)
        return;
    const { row, answer } = matches.reduce((a, b) => (a.row.at > b.row.at ? a : b));
    if (uncertain || matches.some((m) => m.answer !== answer))
        return 'conflict';
    const matched = new Set(matches.map((m) => m.row));
    // Later changes may omit the original object altogether. Include intervening
    // records in the caller's visibility check to catch hidden withdrawals too.
    for (const later of rows) {
        if (later.at < row.at || matched.has(later))
            continue;
        const s = later.value.trim().replace(/[。.]$/u, '');
        if (s.replace(/[？?]$/u, '') === q || other(s))
            continue;
        if (withdrawn.test(s) || field.implicitChange.test(s))
            return 'conflict';
    }
    return { answer, evidence: [row], anchors: field.anchors, includeSince: row.at };
}
