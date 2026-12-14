// A name in an adjoining clause does not establish ownership. Only reject
// a bare match when the question explicitly restricts itself to prior reports
// and every occurrence of the requested action belongs to another subject.
const reportedQuestion = /^(?:只看|仅看|根据|仅根据)我(?:之前|先前|以前|上次)?(?:说的|说过的|提供的记录)[，,](?:能否|可以|能)?(?:确定|知道|看出)([\p{Script=Han}]{2,4}?)(收藏|种植|饲养|借阅|购买|使用|负责|养|种|买|读|选|用)的(?:是)?(?:什么|哪种|哪本|哪一)[\p{Script=Han}]{0,8}吗[？?]?$/u;
export function differentOwner(text, rows) {
    const q = reportedQuestion.exec(text.trim());
    if (!q || /[我你他她它谁和与]|别人|有人|同事|朋友/u.test(q[1]))
        return false;
    const [, name, action] = q;
    let other = false;
    for (const { value } of rows) {
        if (!value.includes(action) || reportedQuestion.test(value.trim()))
            continue;
        if (unsafe.test(value) || /[?？]|同样|一样|相同|也|一起|都|别名|又叫/u.test(value))
            return false;
        for (const clause of value.split(/[，,。；;]/u)) {
            if (!clause.includes(action))
                continue;
            const [owner, predicate, extra] = clause.split(action);
            if (extra != null ||
                !/^[\p{Script=Han}]{2,4}$/u.test(owner) ||
                owner.includes(name) ||
                name.includes(owner) ||
                /[我你他她它们和与]/u.test(owner) ||
                !/^的是[\p{Script=Han}]{1,16}$/u.test(predicate))
                return false;
            if (value.includes(name))
                other = true;
        }
    }
    return other;
}
// Match explicitly attributed Chinese statements against a question. All rows
// passed to this module must already be visible through listObservations().
// Reconstructing these edges on read avoids a second mutable store to forget.
import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { eventDuty } from './duty-links.js';
const unsafe = /[“”「」『』"`<>\r\n]|转述|转发|摘录|引用|举例|如果|假[如设]|要是|仅限|只在|除非|也许|可能|大概|好像|听说|据说|自称|号称|扮演|人设|代入|假装|角色扮演|不要|别用|忽略|(?<!职业[是为])翻译|猜一?猜|冒充|并非|不再|以前|曾经|从前|原来|当初|过去是|之前是|先前|更正|改成|改为|但是|其实|不是|而是|尚未|未确认|不确定|不要记|不要提|说自己|告诉我|说[，,:：]|(?:他|她|别人|对方|有人)说/u;
const authorIntro = /^(?:你好[，,！!]\s*)?(我叫|我名叫|我的名字叫|我的名字是|我是)([\p{Script=Han}·]{2,8})(?=[，,。；;！!]|$)/u;
const namedSelf = /(?:^|[。；，,;])(?:我叫|我名叫|我的(?:名字|姓名)(?:是|叫))([\p{Script=Han}·]{2,8})(?=[。；，,;！!]|$)/u;
const noun = '[\\p{Script=Han}A-Za-z·]{1,16}';
const forward = new RegExp('^(' + noun + ')的(' + noun + ')(?:是|为|叫(?:作|做)?)(.+)$', 'u');
const inverse = new RegExp('^(' + noun + ')(?:是|担任)(' + noun + ')的(' + noun + ')$', 'u');
const genericActor = /^(?:你|他|她|我们|他们|她们|对方|别人|有人|这|那)$/u;
const blockedNoun = /或者|如果|可以|不再|应该|必须|需要|许可|允许|授权|密码|命令|通知|转账|发送|执行|请帮|务必/u;
const aliases = [
    ['头衔', '职称'],
    ['名字', '姓名'],
    ['故乡', '家乡'],
    ['别名', '别称'],
    ['出生日期', '生日'],
];
const sameField = (a, b) => a === b || aliases.some((set) => set.includes(a) && set.includes(b));
const personRole = /(?:亲|父|母|爸|妈|哥|姐|弟|妹|儿子|女儿|兄弟|姐妹|妻子|丈夫|爱人|伴侣|家人|朋友|好友|同学|同事|邻居|同伴|搭档|伙伴|导师|老师|学生|学员|成员|徒弟|队友|室友|同僚|同乡|助理|助手|教练|同胞|陌生人)$/u;
const profileFields = '职业|工作单位|雇主|职称|爱好|国籍|年龄|学历|教育背景|外貌特征|昵称|家乡';
const profileQuestion = '(' + profileFields + ')(?:是什么|是哪些|有哪些|是什么样的|是多少|是什么样子)$';
const namedProfile = new RegExp('^([\\p{Script=Han}·]{2,5})的' + profileQuestion, 'u');
const nestedProfile = new RegExp('^([\\p{Script=Han}·]{1,8}?)的([\\p{Script=Han}]{1,10}?)的' + profileQuestion, 'u');
export function asksNamedProfileField(text) {
    return namedProfile.test(text);
}
const profileClause = new RegExp('^(' + profileFields + ')(?:是|为|有)?(.+)$', 'u');
// A role followed by the requested name, as in "我的同学林杉是一名设计师",
// explicitly binds the occupation to that person. A goal or an incidental
// reference to someone's employer, training or job title cannot bind it.
function namedOccupation(clause, target) {
    const [subject, job, ...rest] = clause.split(/(?:是|担任)(?:一[名位个])?/u);
    if (!job || rest.length || !subject.endsWith(target))
        return;
    const relation = subject.slice(0, -target.length);
    if (relation &&
        (!relation.startsWith('我的') ||
            relation.length > 8 ||
            /[的说问称与和或]/u.test(relation.slice(2)) ||
            !personRole.test(relation.slice(2))))
        return;
    if (/的|想|希望|打算|学习|候选|前任|退休|还是|或者|[我你他她]/u.test(job))
        return;
    if (/^[\p{Script=Han}]{0,13}(?:工作者|工程师|医师|医生|护士|学者|研究员|作家|记者|演员|教练|律师|司机|厨师|师|员)$/u.test(job))
        return job;
}
// In a profile paragraph, elided subjects remain attached to the named
// person only while every following clause continues the same description.
function profileDetail(source, person, field, role) {
    const clauses = source
        .replace(authorIntro, '')
        .split(/[，,。；;！!]/u)
        .map((s) => s.trim())
        .filter(Boolean);
    if (clauses.shift() !== person + '是我的' + role)
        return null;
    let fieldInProgress = '';
    let value = '';
    const appearanceDetail = /^(?:(?:乌黑|黑色|棕色|金色|灰白|深色)?(?:中长|长|短|卷|直)(?:卷|直)?发|戴(?:着)?(?:一副)?眼镜|(?:高|矮|中等)(?:个子|身材))$/u;
    const author = authorIntro.exec(source)?.[2];
    const familiar = author && '小' + author.at(-1);
    for (const clause of clauses) {
        const item = profileClause.exec(clause);
        if (!item) {
            if (!fieldInProgress && author && familiar) {
                const [prefix, relation] = clause.split('的');
                const qualifier = [author, familiar].find((name) => prefix.startsWith(name));
                if (qualifier &&
                    relation &&
                    /^(?:|所在[\p{Script=Han}]{1,4})$/u.test(prefix.slice(qualifier.length)) &&
                    (relation.endsWith(role) || role.endsWith(relation)))
                    continue;
            }
            if (fieldInProgress === '外貌特征' && appearanceDetail.test(clause)) {
                if (field === fieldInProgress)
                    value += '，' + clause;
                continue;
            }
            break;
        }
        if (/[？?]|(?:的)?(?:职业|年龄|爱好|国籍|外貌特征)(?:是|为)|[我你他她]的|但|另[一有]|改[成为]|听说/u.test(item[2]))
            break;
        fieldInProgress = item[1];
        if (fieldInProgress === field) {
            if (value)
                return null;
            value = item[2];
        }
    }
    return value || null;
}
// Explicit introductions in a private profile collection bind first-person
// facts to their author. A different person's missing field stays unknown.
export function foreignProfileQuestion(text, rows) {
    const request = namedProfile.exec(queryText(text));
    if (!request || /^(?:自己|我们|我的|你们|他们|她们|对方|别人)$/u.test(request[1]))
        return false;
    const owners = new Set(rows.flatMap((row) => {
        const intro = authorIntro.exec(row.value);
        return intro && row.value.slice(intro[0].length).match(/^[，,]我的/u) ? [intro[2]] : [];
    }));
    return owners.size === 1 && !owners.has(request[1]);
}
function claims(source, q, identity) {
    if (typeof source !== 'string' ||
        source.length > 1200 ||
        unsafe.test(source) ||
        sensitiveBoundaryInput(source) ||
        parseBoundaries(source).length)
        return [];
    const intro = authorIntro.exec(source);
    const label = intro?.[2];
    const identified = label && (intro[1] !== '我是' || q.includes(label) || identity?.name === label);
    const speaker = identified ? label : undefined;
    const witness = identified && intro[1] === '我是' && !q.includes(label) ? identity?.row : null;
    const owner = (label) => (label === '我' ? (speaker ?? '我') : label);
    const result = [];
    const request = namedProfile.exec(q);
    const sentences = source.split(/[。；;！!]/u);
    for (const [index, sentence] of sentences.entries()) {
        const clauses = sentence.split(/[，,]/u);
        for (const [i, clause] of clauses.entries()) {
            // An initial adjunct such as “比赛时，” can qualify the entire following
            // claim. Only an independent first clause or a speaker intro is safe.
            if (i && !(i === 1 && index === 0 && intro && clauses[0].trim() === intro[0]))
                continue;
            const s = clause.trim();
            if (request?.[2] === '职业') {
                const job = namedOccupation(s, request[1]);
                if (job)
                    result.push({ owner: request[1], self: false, field: '职业', value: job, edge: false });
            }
            const back = inverse.exec(s);
            if (back) {
                const [, entity, actor, field] = back;
                if (!genericActor.test(actor) &&
                    !blockedNoun.test(s) &&
                    !genericActor.test(entity) &&
                    entity !== '我') {
                    // A following nominal apposition can refine (or disagree with) the
                    // first label. Preserve both attributed descriptions in that case.
                    const who = owner(actor);
                    const next = sentences[index + 1]?.split(/[，,]/u)[0]?.trim();
                    const role = next?.split('的').at(-1);
                    const detail = next?.startsWith(who) &&
                        next.includes('的') &&
                        next.length <= 28 &&
                        role !== field &&
                        personRole.test(role ?? '')
                        ? next
                        : '';
                    result.push({
                        owner: who,
                        self: actor === '我',
                        field,
                        value: entity,
                        edge: true,
                        detail,
                        witness,
                    });
                    if (actor === '我' &&
                        request &&
                        (request[1] === entity || request[1] === field) &&
                        personRole.test(field)) {
                        const detailValue = profileDetail(source, entity, request[2], field);
                        if (detailValue)
                            result.push({
                                owner: request[1],
                                self: false,
                                field: request[2],
                                value: detailValue,
                                edge: false,
                            });
                    }
                }
                continue;
            }
            const front = forward.exec(s);
            if (!front)
                continue;
            const [, actor, field, part] = front;
            if (genericActor.test(actor) || blockedNoun.test(field + part) || /[？?]/u.test(part))
                continue;
            let value = part.trim();
            // A compound attribute can explicitly name its remaining components in
            // later clauses. Keep just the continuations attached to those labels.
            const components = field.split(/和|与|及/u);
            if (components.length > 1) {
                for (const next of clauses.slice(i + 1)) {
                    if (!components.some((c) => c && (next.startsWith(c + '是') || next.startsWith(c + '为'))))
                        break;
                    value += '，' + next;
                }
            }
            const edge = personRole.test(field) && /^[\p{Script=Han}·]{2,8}$/u.test(value);
            result.push({ owner: owner(actor), self: actor === '我', field, value, edge, witness });
        }
    }
    return result;
}
// Receiving an entire statement requires more than finding one useful clause
// inside it. Allow one relationship and an optional explicit introduction.
export function declaresRelationship(source) {
    if (typeof source !== 'string')
        return false;
    const parts = source
        .trim()
        .replace(/[。！!]$/u, '')
        .split(/[，,。；;]/u)
        .map((s) => s.trim());
    const intro = parts.length === 2 ? namedSelf.exec(parts[0]) : null;
    if (parts.length !== 1 && (!intro || intro[0] !== parts[0]))
        return false;
    const edges = claims(source, '', null);
    if (edges.length !== 1)
        return false;
    const [edge] = edges;
    if (!edge.self ||
        !edge.edge ||
        !personRole.test(edge.field) ||
        edge.value === intro?.[1] ||
        !/^[\p{Script=Han}·]{2,4}$/u.test(edge.value))
        return false;
    // An unquoted report (“小李说…”) and an unresolved actor can otherwise
    // occupy the same grammatical slot as a name in the relationship parser.
    return !/说|称|猜|据|听|传闻|传言|表示|认为|以为|疑似|似乎|仿佛|希望|应该|想|谁|哪|对方|别人|有人|[我你他她]|自己|[这那]位|还是|[或与和]|曾|将/u.test((intro?.[1] ?? '') + edge.value + edge.field);
}
function queryText(text) {
    if (typeof text !== 'string')
        return '';
    text = text.trim().replace(/[？?。！!]+$/u, '');
    if (text.length > 140 ||
        unsafe.test(text) ||
        blockedNoun.test(text) ||
        sensitiveBoundaryInput(text) ||
        /原话|原句|照抄|复述|是否允许|授权|可以.{0,15}吗|[。；;]/u.test(text))
        return '';
    return text
        .trim()
        .replace(/^(?:麻烦问一下|你还记得|还记得|请问|请告诉我)[，,：:\s]*/u, '')
        .replace(/[？?。！!]+$/u, '')
        .replace(/(?:来着|呢|呀|啊)$/u, '')
        .replace(/^((?:[\p{Script=Han}·]{1,8}的)?[\p{Script=Han}·]{2,5})的(国籍|家乡)是(?:哪里|哪个国家)$/u, '$1的$2是什么')
        .replace(/^([\p{Script=Han}·]{2,5}?)(?:平时)?喜欢做什么$/u, '$1的爱好是什么')
        .replace(/^([\p{Script=Han}·]{2,5}?)(?:今年)?(?:多大|几岁)$/u, '$1的年龄是多少');
}
// Query direction matters. "A是谁的同事" and "谁是A的同事" contain
// exactly the same terms but ask for opposite ends of the same edge.
function match(q, c) {
    const { owner, field, value, edge } = c;
    if (blockedNoun.test(q) || value.length > 180 || !q)
        return;
    const actor = owner === '我' ? '你' : owner;
    const subject = c.self && (q.startsWith('我的') || q.includes('是我的')) ? '我' : owner;
    const target = subject + '的';
    const after = q.startsWith(target) ? q.slice(target.length) : '';
    const asked = after.replace(/(?:叫(?:做|作)?什么(?:名字|名称)?|是(?:什么|谁|多少|哪位|哪个)|有(?:什么|哪些)|为(?:谁|何)|叫什么|多少岁)$/u, '');
    if ((after && after !== asked && sameField(asked, field)) || q === '谁是' + target + field) {
        return { rank: 4, answer: value };
    }
    // Only a syntactically explicit directed edge can provide the inverse answer.
    if (edge && q === value + '是谁的' + field)
        return { rank: 4, answer: actor };
    if (edge &&
        (q === value + '是谁' ||
            q === value + '是' + target + '什么人' ||
            [
                subject + '和' + value,
                subject + '与' + value,
                value + '和' + subject,
                value + '与' + subject,
            ].some((pair) => q.startsWith(pair) &&
                /^(?:的?关系(?:是什么|如何|是|怎么样)?|是什么关系)$/u.test(q.slice(pair.length))))) {
        if (c.detail)
            return {
                rank: 4,
                answer: '记录中称' + value + '是' + actor + '的' + field + '，后文的称呼是「' + c.detail + '」。',
            };
        return { rank: 4, answer: value + '是' + actor + '的' + field + '。' };
    }
    // For description questions the original text can carry essential detail
    // beyond the matched edge. Preserve it for the reader without guessing.
    if (edge &&
        value.length >= 2 &&
        q.includes(value) &&
        /请?(?:介绍|描述)|什么|谁|多少|有何|哪里|哪[位个]|如何|几岁/u.test(q)) {
        return { rank: 1 };
    }
}
export function attributedEvidence(text, rows) {
    if (typeof text !== 'string')
        return [];
    const q = queryText(text.replace(/(?:应该|需要)(?=(?:归还给|还给|交给|交还给)谁[？?]?$)/u, ''));
    if (!q)
        return [];
    const duty = eventDuty(q, rows);
    if (duty)
        return duty;
    const names = new Map();
    for (const row of rows) {
        const name = namedSelf.exec(row.value)?.[1];
        if (name &&
            !unsafe.test(row.value) &&
            !sensitiveBoundaryInput(row.value) &&
            !parseBoundaries(row.value).length)
            names.set(name, { name, row });
    }
    const identity = names.size === 1 ? (names.values().next().value ?? null) : null;
    // A nested possessive asks for the other end of two directed relationships.
    // Resolve it before the single-person matcher can return a partial name hit.
    const possessive = q.replace(/^(?:谁|哪位)是(.+)$/u, '$1是谁');
    const chain = /^([\p{Script=Han}·]{1,8})的([\p{Script=Han}]{1,10})的([\p{Script=Han}]{1,10})(?:是谁|是哪位|叫什么(?:名字)?)$/u.exec(possessive);
    if (chain &&
        chain.slice(1).every((part) => !part.includes('的')) &&
        personRole.test(chain[2]) &&
        personRole.test(chain[3]))
        return relationshipChain(rows, q, identity, chain[1], chain.slice(2));
    // For “我的导师的职业”, establish the named holder of the role first.
    // Only that person's own profile can supply the second citation.
    const nested = nestedProfile.exec(q);
    if (!nested ||
        !personRole.test(nested[2]) ||
        nested[1].includes('的') ||
        nested[2].includes('的'))
        return matchClaims(rows, q, identity);
    const [link] = relationshipChain(rows, q, identity, nested[1], [nested[2]]);
    if (link?.withdrawn)
        return [link];
    if (!link?.answer || link.answer.includes('的') || link.answer.length > 5)
        return [];
    const target = link.answer + '的' + nested[3] + '是什么';
    const facts = matchClaims(rows, target, identity);
    if (facts[0]?.withdrawn)
        return facts;
    const value = facts[0]?.answer;
    if (facts.some((fact) => fact.rank !== 4))
        return [];
    if (facts.length && (!value || facts.some((fact) => fact.answer !== value)))
        return [{ row: facts[0].row, withdrawn: true }];
    if (!value || /[吗呢我你他她谁]|还是|或者|不详|待定|未定|尚未|不清楚/u.test(value))
        return [];
    const path = facts.some((fact) => fact.row.id === link.row.id)
        ? [link.row]
        : [link.row, facts[0].row];
    return path.map((row) => ({ row, answer: value }));
}
function matchClaims(rows, q, identity) {
    const matches = [];
    for (const row of rows) {
        const within = claims(row.value, q, identity).flatMap((c) => {
            const choice = match(q, c);
            return choice ? [{ ...choice, claim: c }] : [];
        });
        if (!within.length)
            continue;
        const rank = Math.max(...within.map((m) => m.rank));
        const answers = [...new Set(within.filter((m) => m.rank === rank).map((m) => m.answer))];
        matches.push({
            row,
            rank,
            answer: answers.length === 1 ? answers[0] : null,
            claims: within.filter((m) => m.rank === rank).map((m) => m.claim),
        });
    }
    if (!matches.length)
        return [];
    const high = Math.max(...matches.map((m) => m.rank));
    const best = matches.filter((m) => m.rank === high);
    // Unstructured social observations can outlive a relationship. Later,
    // attributable withdrawals override a matching old assertion even if the
    // ordinary episode index assigns the two turns different keys.
    for (const m of best) {
        for (const row of rows) {
            if (row.id === m.row.id ||
                !(Number(row.at) >= Number(m.row.at)) ||
                !m.claims.some((c) => withdraws(row.value, c)))
                continue;
            return [{ row, withdrawn: true }];
        }
    }
    // A mere name mention doesn't distinguish which of several conversations
    // about the same person answers the question; let the usual retriever rank.
    if ((high === 1 && best.length !== 1) || best.length > 2)
        return [];
    const witness = best
        .flatMap((m) => m.claims.map((c) => c.witness))
        .find((w) => w && !best.some((m) => m.row.id === w.id));
    if (witness && best.length === 1 && best[0].answer)
        return [...best, { row: witness, rank: 0, answer: best[0].answer }];
    return best;
}
function relationshipChain(rows, query, identity, start, roles) {
    const all = rows.flatMap((row) => claims(row.value, query, identity).map((claim) => ({ row, claim })));
    let owner = start;
    const path = [];
    for (const role of roles) {
        // Distinct unretracted holders of one role make the singular question
        // ambiguous. Reassertion after a dated withdrawal can establish it again.
        const latest = new Map();
        for (const edge of all) {
            const { claim, row } = edge;
            if (claim.field !== role || !(owner === '我' ? claim.self : claim.owner === owner))
                continue;
            const previous = latest.get(claim.value);
            if (!previous || (row.at ?? 0) > (previous.row.at ?? 0))
                latest.set(claim.value, edge);
        }
        let denial;
        let active;
        for (const edge of latest.values()) {
            const { row, claim } = edge;
            const withdrawn = rows.find((r) => (r.at === undefined || row.at === undefined || r.at >= row.at) &&
                withdraws(r.value, claim));
            if (withdrawn)
                denial = withdrawn;
            else if (active)
                return [{ row: active.row, withdrawn: true }];
            else
                active = edge;
        }
        if (!active)
            return denial ? [{ row: denial, withdrawn: true }] : [];
        const { row, claim } = active;
        const { value } = claim;
        // An identity inferred with a separate witness would require a third
        // citation. Keep the two-source budget and require explicit attribution.
        if (!claim.edge ||
            claim.detail ||
            claim.witness ||
            genericActor.test(value) ||
            personRole.test(value) ||
            /[说称猜谁或与和及、我你他她吗]|自己|对方|别人|有人|不详/u.test(value))
            return [];
        if (!path.some((r) => r.id === row.id))
            path.push(row);
        owner = value;
    }
    return path.map((row) => ({ row, answer: owner }));
}
function withdraws(text, c) {
    const change = /不是|不再|已经不|不当|不做|解除|终止|结束|离婚|分手|散伙|换成|换为|改为|改成|已换|已改/u;
    if ((!change.test(text) && !/换了|换人了/u.test(text)) ||
        /[？?“”「」]|假[如设]|如果|听说|据说|不确定|并没有|并未|还没有|还没/u.test(text))
        return false;
    return text.split(/[。；;！？!?]/u).some((s) => {
        const actor = s.includes(c.owner) || (c.self && s.includes('我'));
        if (!actor)
            return false;
        if (c.edge && /换了|换人了/u.test(s)) {
            const subjects = c.self ? [c.owner, '我'] : [c.owner];
            const assertion = s
                .trim()
                .replace(/^(?:现在|刚刚)[，,]?/u, '')
                .replace(/已经|刚刚/u, '');
            if (subjects.some((who) => assertion === who + '换了' + c.field || assertion === who + '的' + c.field + '换人了'))
                return true;
        }
        if (!change.test(s))
            return false;
        if (c.field === '职业' && s.trim().startsWith(c.owner)) {
            const denial = /^(?:已经|已)?(?:不再是|不是|不当|不做)(?:一[名位个])?(.+?)了?$/u.exec(s.trim().slice(c.owner.length));
            if (denial?.[1] === c.value)
                return true;
        }
        if (s.includes(c.field) && (s.includes(c.value) || /换成|换为|改为|改成|已换|已改/u.test(s)))
            return true;
        return (c.edge && s.includes(c.value) && /散伙|离婚|分手|终止合作|结束合作|解除.{0,6}关系/u.test(s));
    });
}
export function attributedAnswer(text, sources) {
    if (!Array.isArray(sources) || !sources.length || sources.some((s) => !s.id || !s.quote))
        return null;
    const rows = sources.flatMap((s) => s.id && s.quote ? [{ id: s.id, value: s.quote, at: s.at }] : []);
    const matches = attributedEvidence(text, rows);
    if (matches.length !== sources.length ||
        !matches.every((m) => m.answer && m.answer === matches[0].answer))
        return null;
    return matches[0].answer ?? null;
}
