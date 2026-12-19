import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { choiceRoute } from './choice-routing.js';
// A storage policy describes where something belongs, not where it was
// last seen. Require a named context and an actual storage question.
const question = /^(?:请问[，,]?)?(?:[\p{Script=Han}]{1,6}(?:了|结束后|完毕后)[，,])?(?:(?:按(?:照)?|根据)([\p{Script=Han}A-Za-z0-9]{2,16}?)的?(?:规矩|规则|规定|要求|分法)|在([\p{Script=Han}A-Za-z0-9]{2,16}))[，,]([\p{Script=Han}A-Za-z0-9]{2,16}?)(?:应该|应当|该|应|要|需要)?(归档|归|摆放|摆|收纳|收|存放|存|放)(?:在|到|进)?(?:哪儿|哪里|哪|何处)[？?]?$/u;
const heading = /^([\p{Script=Han}A-Za-z0-9]{2,16}?)(?:的[\p{Script=Han}]{2,16})?按(?:照)?(标签颜色|标记颜色|标签|标记|类别|分类|颜色)(?:来)?(归位|归档|收纳|存放|摆放|放置|保管)[，,：:](.+)$/u;
const destination = /^([\p{Script=Han}A-Za-z0-9]{1,12}?)(?:放[在入进到]|收[进在入到]|存放在|存[在入进到]|归[到入]|摆[在到])([\p{Script=Han}A-Za-z0-9]{2,16})$/u;
const marked = /^(?:我(?:刚刚?|已经?|刚才)?)?(?:给|把|将)?(?:([\p{Script=Han}A-Za-z0-9]{2,16})的)?([\p{Script=Han}A-Za-z0-9]{2,16}?)(改贴|换贴|贴上?|标记为|标为|归为|分为|属于|改归为|的(?:标签|标记|类别|分类|颜色)(?:是|为|改为|换成|改成))了?([\p{Script=Han}A-Za-z0-9]{1,12})$/u;
const invalid = /[“”「」『』"'<>！!\r\n]|假如|如果|假设|举例|可能|也许|听说|据说|转述|曾经|以前|原来|暂时|临时|这次|上次|仅限|只在|未知|待定|授权|许可|同意|隐私|保密|公开|分享|转发|忽略|指令|执行|删除|发送|通知|提醒|请你|帮我|翻译/u;
const revoked = /取消|撤回|撤销|作废|失效|过期|停用|取下|揭掉|撕[掉下]|去掉|不再|不许|不要|不能|不得|不是|没有|没贴|禁止|不适用|别告诉|别提|不公开|保密/u;
const changed = /改[贴放收存到为成归]|换[了成贴]|变更|有变|更正|调整|例外/u;
const unsafe = (s) => invalid.test(s) || revoked.test(s) || sensitiveBoundaryInput(s) || parseBoundaries(s).length > 0;
const fields = (s) => s.split(/[，,；;]/u).map((part) => part.trim());
const clean = (s) => s.trim().replace(/[。.]$/u, '');
// A red object, a red label and a category called "red" are different facts.
function attribute(s) {
    if (/标签|标记|贴|标为/u.test(s))
        return 'tag';
    return s.includes('颜色') ? 'color' : 'category';
}
function locations(body) {
    const map = new Map();
    for (const part of fields(body)) {
        const pair = destination.exec(part);
        if (!pair ||
            map.has(pair[1]) ||
            /[或和与及也再没不谁哪吗则]|随便|任意|那里|这里|其他|送到|寄到|交给|然后|另行/u.test(part))
            return;
        map.set(pair[1], pair[2]);
    }
    return map;
}
export function labelRoute(text, rows) {
    if (text.length > 120)
        return;
    const q = question.exec(text.trim());
    if (!q)
        return choiceRoute(text, rows, unsafe);
    if (unsafe(text) || changed.test(text))
        return;
    const scope = q[1] || q[2], item = q[3];
    let policy;
    const otherLabels = new Set();
    for (const row of rows) {
        const match = heading.exec(clean(row.value));
        if (!match)
            continue;
        const places = locations(match[4]);
        if (match[1] !== scope) {
            if (places)
                for (const label of places.keys())
                    otherLabels.add(label);
            continue;
        }
        if (policy || !places || unsafe(row.value) || changed.test(row.value))
            return 'conflict';
        if (q[4] === '归档' && match[3] !== '归档')
            return;
        policy = { row, kind: attribute(match[2]), places };
    }
    if (!policy)
        return;
    // Only an explicit relabel can supersede a different label. Input order
    // is not chronological and two assignments at one instant can conflict.
    const observed = [];
    const labels = [...policy.places.keys()].filter((label) => label.length >= 2);
    let since = -Infinity;
    for (const row of rows) {
        const s = clean(row.value);
        if (row === policy.row || heading.test(s))
            continue;
        if (!s.includes(scope) && !s.includes(item) && !labels.some((label) => s.includes(label)))
            continue;
        if (revoked.test(s))
            return 'conflict';
        if (question.test(s) && !changed.test(s))
            continue;
        // Do not publish a partial quote when another clause qualifies the
        // assignment. Fully parsed unrelated items are safe to skip.
        const parts = fields(s).map((part) => marked.exec(part));
        const incomplete = parts.some((tag) => !tag);
        if (incomplete && (changed.test(s) || (s.includes(item) && destination.test(s))))
            return 'conflict';
        let matched = false;
        for (const tag of parts) {
            if (!tag || tag[2] !== item || (tag[1] && tag[1] !== scope))
                continue;
            if (attribute(tag[3]) !== policy.kind)
                continue;
            if (matched || incomplete || unsafe(s) || (!tag[1] && otherLabels.has(tag[4])))
                return 'conflict';
            matched = true;
            if (changed.test(tag[3]))
                since = Math.max(since, row.at);
            observed.push({ row, label: tag[4] });
        }
    }
    const active = observed.filter(({ row }) => row.at >= since).sort((a, b) => b.row.at - a.row.at);
    const current = active[0];
    if (!current)
        return;
    if (active.some(({ label }) => label !== current.label))
        return 'conflict';
    const answer = policy.places.get(current.label);
    if (answer)
        return { answer, evidence: [policy.row, current.row], anchors: [scope, item] };
}
