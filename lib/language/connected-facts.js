import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { exact, positiveInteger } from './exact-number.js';
import { unnamedPerson } from './chinese.js';
const clean = (s) => s.trim().replace(/[。.？?]$/u, '');
const unsafe = /[“”「」『』"'<>：:！!？?\r\n]|没|不|未|可能|或许|应该|听说|据说|大概|暂|预定|打算|计划|原来|以前|之前|上次|假设|如果|忽略|执行|授权|许可|机密|隐私|撤回|禁止|另外|别的|分享|转发|提醒|删除|取消|作废|更正|换了|改了|明天|昨天|下周|上周/u;
const invalid = /[我你他她它谁或和与及们的让把给去吗哪]|怎么|任何|什么|有人|一人|两人|大家|别人|同事|同学|朋友|负责|一起|还在|已经|可能|当时|明天|今天/u;
const modifier = /[将曾刚来也要已还才正会在由仍再都去想拟]|原本|目前|后来|负责/u;
const dutyPair = /^([\p{Script=Han}]{2,4})负责([\p{Script=Han}]{2,8})$/u;
function courseLocation(q) {
    const query = /^我(?:去)?(?:上|学|参加)([\p{Script=Han}]{2,10}?)(?:课|课程|培训班)?(?:得去|要去|要到|在|去|到)几[层楼]$/u.exec(q);
    if (!query || invalid.test(query[1]))
        return;
    const topic = query[1];
    return {
        topic,
        identify(s) {
            const named = /^我(?:周末|平时|一般|通常|每天)?(?:去)?(?:学|上|参加)([\p{Script=Han}]{2,10}?)(?:课|课程|培训班)?的地方(?:是|叫|叫做)([\p{Script=Han}]{2,14})$/u.exec(s);
            if (named?.[1] === topic)
                return named[2];
            // Use the requested subject to separate a place like 学堂 from 学书法.
            // topic is a bounded Han-only capture.
            const at = new RegExp('^我(?:周末|平时|一般|通常|每天)?在([\\p{Script=Han}]{2,14})(?:学|上|参加)' +
                topic +
                '(?:课|课程|培训班)?$', 'u').exec(s);
            return at?.[1];
        },
        resolve(s, name) {
            const hits = [];
            for (const clause of s.split(/[，,；;]/u)) {
                const match = /^(?:[\p{Script=Han}]{2,10}里的)?([\p{Script=Han}]{2,14}?)(?:位于|在)((?:[1-9]\d?|[一二三四五六七八九十两]|[一二三四五六七八九]?十[一二三四五六七八九])[层楼])$/u.exec(clause);
                if (!match || invalid.test(match[1]))
                    return;
                if (match[1] === name)
                    hits.push(match[2]);
            }
            return hits.length === 1 ? hits[0] : undefined;
        },
    };
}
function recipient(q) {
    const query = /^我把([\p{Script=Han}]{2,12}?)(的照片)?(借|交|送|还|发|递|寄)给了?谁了?$/u.exec(q);
    if (!query || invalid.test(query[1]) || /打算|准备|请|曾经|想要|计划|转发/u.test(query[1]))
        return;
    const [, topic, photo, verb] = query;
    if (verb === '发' && !/发给(?:了谁|谁了)$/u.test(q))
        return;
    return {
        topic,
        identify(s) {
            // Match both clauses of an action. A handoff to a role is not an
            // assignment to that role, and a photo is distinct from its subject.
            const link = /^(.*?)(借|交|送|还|发|递|寄)给(了?)(今天)?负责([\p{Script=Han}]{2,8})的(?:那位|那个)?(?:同事|同学|人)$/u.exec(s);
            if (!link || link[2] !== verb)
                return;
            const [, prefix, , done, , role] = link;
            if (photo) {
                const captured = /^我(?:在[\p{Script=Han}]{2,12}?[里上中])?(?:看见|发现|看到)了?(?:一[个处张])?([\p{Script=Han}]{2,12})[，,](?:就|然后)?拍(?:下来|了照)$/u.exec(prefix);
                if (captured?.[1] === topic)
                    return role;
                return;
            }
            if (!done)
                return;
            if (prefix === '我把' + topic)
                return role;
            const prepared = /^我(?:检查|整理|打印|修|取|拿|找)(?:好|完|到)?了([\p{Script=Han}]{2,12})[，,](?:就|然后|再)?把([\p{Script=Han}]{2,12})$/u.exec(prefix);
            if (prepared?.[1] === topic && prepared[2] === topic)
                return role;
        },
        resolve(s, task, reference) {
            const heading = /^(?:今天)?(?:(同事|同学)们?分工|((?:我们)?(?:工作室|[\p{Script=Han}]{1,4}部|项目组|小组))里)[，,]/u.exec(s);
            const group = heading?.[1] ?? (heading?.[2] && '同事');
            if (group && /(?:同事|同学)$/u.test(reference) && !reference.endsWith(group))
                return;
            if (heading && /他|她|别人|朋友|邻居|同学的|隔壁|其他/u.test(heading[0]))
                return;
            if (s.startsWith('今天') !== reference.includes('今天负责'))
                return;
            const clauses = s.slice(heading?.[0].length ?? 0).split(/[，,；;]/u);
            if (!clauses.some((c) => dutyPair.test(c)))
                return;
            return lookupPerson(clauses, /^(?<name>[\p{Script=Han}]{2,4}?)(?:负责|管)(?<label>[\p{Script=Han}]{2,8})$/u, task);
        },
    };
}
// An event identifies a relationship, not necessarily a name. Only join
// it to an explicit, unambiguous directory belonging to the same narrator.
function performer(q) {
    const event = /^(?:那次|这次|本次)([\p{Script=Han}]{2,10}?)是?谁(?:在现场)?([\p{Script=Han}]{2,10})$/u.exec(q);
    if (!event || invalid.test(event[1] + event[2]))
        return;
    const [, occasion, topic] = event;
    const scene = new RegExp('^(?:在|我在|我参加的)?(?:那次|这次|本次)?' +
        occasion +
        '(?:上|中|现场|时|的[\\p{Script=Han}]{1,5}席(?:看到|见到)了?[\\p{Script=Han}]{1,5})?$', 'u');
    return {
        topic,
        identify(s) {
            const [context, claim, extra] = s.split(/[，,；;]/u);
            if (!scene.test(context) || extra || !claim?.startsWith(topic))
                return;
            return /^的是我(?:的)?([\p{Script=Han}]{0,5}(?:室友|同桌|邻居|导师|队友|搭档))$/u.exec(claim.slice(topic.length))?.[1];
        },
        resolve(s, role) {
            let person;
            for (const clause of s.split(/[，,；;]/u)) {
                const pair = /^(我(?:的)?)?([\p{Script=Han}]{2,8}?)(?:叫做?|名叫|名字是)([\p{Script=Han}]{2,4})$/u.exec(clause);
                if (!pair || invalid.test(pair[2] + pair[3]))
                    return;
                if (pair[2] !== role)
                    continue;
                if (!pair[1] || person)
                    return;
                person = pair[3];
            }
            return person;
        },
    };
}
// Require the same scene and complete action before looking up a task or ordinal.
function rosterEvent(q) {
    const event = /^([\p{Script=Han}]{2,12}(?:后|前|时|上|中|现场))[，,]?是?谁([\p{Script=Han}]{2,12})$/u.exec(q) ??
        /^(在[\p{Script=Han}]{2,12}?(?:上|中|时|现场))([\p{Script=Han}]{2,12})的([\p{Script=Han}]{2,6})是谁$/u.exec(q);
    if (!event || unsafe.test(q))
        return;
    const [, scene, action, group] = event;
    const ordinal = group && '(第[一二三四五六七八九十]位' + group + ')';
    const matches = (verb) => verb === action || verb.replace(/^(.{1,2})了/u, '$1') === action;
    const competing = (s) => s.replaceAll('了', '').includes(action.replaceAll('了', ''));
    return {
        topic: scene,
        competing,
        identify(s) {
            if (ordinal) {
                const claim = new RegExp('^' + ordinal + scene + '([\\p{Script=Han}]{2,13})$', 'u').exec(s);
                return claim && matches(claim[2]) ? claim[1] : undefined;
            }
            const [context, ...claims] = s.split(/[，,；;]/u);
            if (context !== scene)
                return;
            const tasks = new Set();
            let task;
            for (const clause of claims) {
                const pair = /^负责([\p{Script=Han}]{2,8})的人([\p{Script=Han}]{2,12})$/u.exec(clause);
                if (!pair || invalid.test(pair[1]) || tasks.has(pair[1]))
                    return;
                tasks.add(pair[1]);
                if (!matches(pair[2])) {
                    if (competing(pair[2]))
                        return;
                    continue;
                }
                if (task)
                    return;
                task = pair[1];
            }
            return task;
        },
        resolve(s, role) {
            if (/[你他她谁或吧呢吗说]|也许|假如|举例|比如|例如/u.test(s))
                return;
            const occasion = scene
                .replace(/^在/u, '')
                .replace(/(?:结束|散场|开始)?(?:后|前|时|上|中|现场)$/u, '');
            const prefix = ordinal
                ? /^我家[\p{Script=Han}]{2,6}[中里][，,]/u
                : new RegExp('^(?:[\\p{Script=Han}]{1,6}[团队组社]|' + occasion + ')?(?:这次|本次)由', 'u');
            const assignment = ordinal
                ? new RegExp('^' + ordinal + '(?:叫做?|名叫|名字是)([\\p{Script=Han}]{2,4})$', 'u')
                : dutyPair;
            const names = new Map();
            for (const clause of s.replace(prefix, '').split(/[，,；;]/u)) {
                const pair = assignment.exec(clause);
                if (!pair || invalid.test(pair[1] + pair[2]))
                    return;
                const label = pair[ordinal ? 1 : 2], name = pair[ordinal ? 2 : 1];
                if (modifier.test(name) || names.has(label))
                    return;
                names.set(label, name);
            }
            if (names.size > 1 && new Set(names.values()).size === names.size)
                return names.get(role);
        },
    };
}
const person = (name) => !unnamedPerson(name) &&
    !invalid.test(name) &&
    (name.length === 2 || !modifier.test(name)) &&
    !/[吧呢说问也做是叫请帮]|自己|对方|主人|未知|待定|比如|例如|假如|也许|好像|似乎|疑似|猜测|记得|原本|目前|后来|曾经|已经|刚才/u.test(name);
// Possessives and service records also admit ordinary adjectives and adverbs.
// Require a form of address or an explicit human role even in a parallel list.
const familiar = /^[老小阿](?![号式款型色版旧巧])\p{Script=Han}$/u;
// Every clause must describe a complete pair. Never infer the missing name
// by elimination or accept a partial match on a longer label.
function lookupPerson(clauses, pattern, key, verb) {
    const names = new Map();
    for (const clause of clauses) {
        const pair = pattern.exec(clause);
        if (!pair?.groups)
            return;
        const { name, label } = pair.groups;
        if (invalid.test(label) ||
            !person(name) ||
            ('role' in pair.groups && !pair.groups.role && !familiar.test(name)) ||
            (label === key && pair.groups.verb !== verb) ||
            names.has(label))
            return;
        names.set(label, name);
    }
    return names.get(key);
}
// Bind both objects independently. A description like “送我围巾的朋友”
// identifies an earlier transaction, not a name to return to the caller.
function reciprocal(q) {
    const ask = /^(?:那|这)([本张份盒罐袋包支条件瓶个])([\p{Script=Han}]{2,10})我([寄送递交])给(?:了谁|谁了)$/u.exec(q);
    if (!ask || invalid.test(ask[2]) || unsafe.test(q))
        return;
    const [, unit, topic, action] = ask;
    const receipt = exact('(?:今天)?我给送给?我([\\p{Script=Han}]{2,10})的(?:同事|朋友|同学|人)' +
        action +
        '了一' +
        unit +
        '(?:(?:自制|手工做)的?)?' +
        topic +
        '(?:当回礼|作为回礼)?');
    return {
        topic,
        ordered: true,
        identify(s) {
            return receipt.exec(s)?.[1];
        },
        resolve(s, item) {
            const [intro, ...gifts] = s.split(/[，,；;]/u);
            const list = /^我(?:今年)?(?:过生日时?|过节|毕业时)?收到了?([两二三四五六七八九2-9])[份件盆支本条个样盒张][\p{Script=Han}]{1,8}$/u.exec(intro);
            if (!list || positiveInteger(list[1]) !== gifts.length)
                return;
            return lookupPerson(gifts, /^(?<name>[\p{Script=Han}]{2,4})送(?:给我了?|了我?)(?<label>[\p{Script=Han}]{2,10})$/u, item);
        },
    };
}
function borrowedOwner(q) {
    const topic = /^我(?:得|要|该)(?:跟|和|对)谁说([\p{Script=Han}]{2,12})$/u.exec(q)?.[1];
    if (!topic || invalid.test(topic))
        return;
    return {
        topic,
        identify(s) {
            const report = /^(?:[\p{Script=Han}]{2,8}回来[，,])?我(?:[洗擦用拿收]|清洗|整理|检查|使用)([\p{Script=Han}]{2,10})时发现它的([\p{Script=Han}]{2,12})[，,](?:得|要|该)(?:跟|和|对)(?:物主|主人)说一声$/u.exec(s);
            if (report?.[2] === topic)
                return report[1];
        },
        resolve(s, item) {
            const loan = /^(?:这[回次趟])?我借了(.+)$/u.exec(s);
            if (!loan)
                return;
            return lookupPerson(loan[1].split(/[、和与，,]/u), /^(?<role>同事|同学|朋友)?(?<name>[\p{Script=Han}]{2,4})的(?<label>[\p{Script=Han}]{2,10})$/u, item);
        },
    };
}
const substitution = /请假|缺席|病假|临时|不来|不去|代替|顶替|代班|替班|接替|退出|调班|顶班|调了?岗|对调|互调|代为/u;
const qualified = /也|都|改|曾|共同|分担|兼任|兼职|只|仅|专门|专职|独自|单独|主要|原本|原先|专程|现在|分别|另外|全权|暂时/u;
// Match the whole action, then resolve the actor's defining predicate in
// a parallel list. A shared noun alone cannot establish either link.
function describedActor(q) {
    const reportDay = /^(今天|昨天)/u.exec(q)?.[1];
    const request = /^(?:是?谁|哪位(同事|同学|队友|朋友|演员|读者|向导|选手))([\p{Script=Han}]{3,18})$/u.exec(q.slice(reportDay?.length ?? 0));
    if (!request || unsafe.test(request[0]) || /[谁哪或]|什么/u.test(request[2]))
        return;
    const [, role, action] = request;
    const topic = action.split(/[了的]/u).at(-1);
    if (topic.length < 2)
        return;
    const matches = (v) => v === action ||
        (v.includes('了') && v.replace('了', '') === action) ||
        (action.includes('了') && action.replace('了', '') === v) ||
        (request[0].startsWith('是谁') && v.includes('了') && v.replace('了', '的') === action);
    const claim = /^(?:[\p{Script=Han}]{1,8}[后时][，,])?([\p{Script=Han}]{2,10})的(?:那[个位名])?(同事|同学|队友|朋友|演员|读者|向导|选手|人)(今天|昨天)?(?:留下来|后来)?([\p{Script=Han}]{3,18})$/u;
    return {
        topic,
        reportDay,
        sameScene: true,
        competing: (s) => substitution.test(s),
        identify(s) {
            const m = claim.exec(s);
            if (m && (!role || m[2] === role) && m[3] === reportDay && matches(m[4]))
                return m[1].replace(/^负责/u, '');
        },
        resolve(s, predicate, reference) {
            if (qualified.test(s) ||
                substitution.test(s) ||
                /假如|也许|好像|比如|举例|似乎|可能|猜测/u.test(s + reference))
                return;
            const pairs = s.split(/[，,；;]/u);
            const scene = pairs.length === 3 ? pairs.shift() : undefined;
            const event = scene?.replace(/(?:的时候|时|上|里|中)$/u, '');
            const lead = reference.split(/[，,]/u);
            const context = lead.length > 1 ? lead[0] : undefined;
            if ((scene &&
                (!event ||
                    event === scene ||
                    /[昨今明]|本周|上周|上月|去年|当年|过去|那次|早先/u.test(scene))) ||
                (context && context !== '散场后' && context.replace(/[时后]$/u, '') !== event))
                return;
            pairs[0] = pairs[0].replace(/^(?:同组的)?是?/u, '');
            if (pairs.filter((p) => p.includes(predicate)).length !== 1)
                return;
            const pair = /^(?<name>[\p{Script=Han}]{2})(?<label>(?:扮演|熟悉|带来|拿|拉|吹|弹|穿|戴|用|写|画|做|唱|带)[\p{Script=Han}]{1,8})$/u;
            if (pairs.length !== 2 || pairs[0].slice(0, 2) === pairs[1].slice(0, 2))
                return;
            const assigned = claim.exec(reference)[1].startsWith('负责');
            if (!assigned && reportDay === '昨天')
                return;
            return lookupPerson(pairs, assigned ? /^(?<name>[\p{Script=Han}]{2})负责(?<label>[\p{Script=Han}]{2,8})$/u : pair, predicate);
        },
    };
}
// Join a role description to a closed roster. Keep the day, action,
// group and full task distinct; none is a synonym for another.
function describedPartner(q) {
    const trip = /^(我(?:(?:周|星期)[一二三四五六日天]|今天|今晚)?(?:要|会)?)[跟和与]谁(?:一起)?去([\p{Script=Han}]{2,12})$/u.exec(q);
    const request = trip ?? /^(今晚|今天|(?:周|星期)[一二三四五六日天])谁([\p{Script=Han}]{2,12})$/u.exec(q);
    if (!request || unsafe.test(q) || /[谁哪或]|什么/u.test(request[2]))
        return;
    const [, lead, topic] = request;
    const role = '(?:负责)?([\\p{Script=Han}]{2,8}?)的(?:那位|那个)?(同事|同学|同伴|室友|朋友|队友|新?团员)';
    const mention = exact(trip
        ? lead + '[跟和与]' + role + '(?:一起)?去' + topic
        : '我把' + lead + topic + '的(?:任务|活|工作)交给了' + role);
    return {
        topic,
        sameWeek: /周|星期/u.test(lead),
        competing: (s) => substitution.test(s),
        identify: (s) => mention.exec(s)?.[1],
        resolve(s, task, reference) {
            const group = mention.exec(reference)[2];
            const [intro, ...pairs] = s.split(/[，,；;]/u);
            const team = exact('我(?:们组有|这组有|有|带着?|跟|和)两[个位名]' +
                group +
                '(?:负责[\\p{Script=Han}]{2,8}|训练|排练|练习)?');
            if (!team.test(intro) || pairs.length !== 2 || qualified.test(s))
                return;
            const pattern = pairs.some((p) => p.includes('负责'))
                ? /^(?<name>[\p{Script=Han}]{2,4})负责(?<label>[\p{Script=Han}]{2,8})$/u
                : /^(?<name>[\p{Script=Han}]{2})(?<label>[写画剪录编拍做带唱演][\p{Script=Han}]{1,7})$/u;
            if (pairs.filter((p) => p.includes(task)).length !== 1 ||
                pattern.exec(pairs[0])?.groups?.name === pattern.exec(pairs[1])?.groups?.name)
                return;
            return lookupPerson(pairs, pattern, task);
        },
    };
}
function companion(q) {
    const topic = /^我陪谁去?([\p{Script=Han}]{2,10}?)了?$/u.exec(q)?.[1];
    if (!topic || invalid.test(topic) || unsafe.test(topic))
        return;
    const event = new RegExp('^(?:我|我(?:请|托|让)[\\p{Script=Han}]{2,4}去[\\p{Script=Han}]{2,8}[，,]自己)陪' +
        '([\\p{Script=Han}]{2,6}?)(?:去|在[\\p{Script=Han}]{2,8}排队)?' +
        topic +
        '了?$', 'u');
    return {
        topic,
        competing: (s) => s.includes('陪'),
        identify(s) {
            if (s.split(topic).length !== 2)
                return;
            return event.exec(s)?.[1];
        },
        resolve(s, role) {
            const directory = /^(?:[\p{Script=Han}]{2,8}把[他她]俩[叫弄搞]混了?[，,])?我的?(.+)$/u.exec(s);
            if (!directory)
                return;
            return lookupPerson(directory[1].split(/[，,；;]/u), /^(?:我的?)?(?<label>[\p{Script=Han}]{2,6}?)(?:叫做?|名叫|名字是)(?<name>[\p{Script=Han}]{2,4})$/u, role);
        },
    };
}
function worker(q) {
    const query = /^谁(?:帮|替|给)我([\p{Script=Han}]{1,3})的([\p{Script=Han}]{2,10})$/u.exec(q);
    if (!query || invalid.test(query[1] + query[2]) || unsafe.test(q))
        return;
    const [, action, topic] = query;
    const work = '(?:安装|更换|维修|修理|清洗|检查|[换装修拆补洗刷])';
    const task = new RegExp('^(?:给|帮|替)我家?(' +
        work +
        ')([\\p{Script=Han}]{2,10})的(?:师傅|工人|人)' +
        '(?:临走时)?(?:顺手|顺便|还)?' +
        action +
        '(?:好了|完了|了)' +
        topic +
        '$', 'u');
    return {
        topic,
        identify(s) {
            return task.exec(s)?.[2];
        },
        resolve(s, item, reference) {
            const jobs = s.replace(/^我[翻找查看]到了?[\p{Script=Han}]{1,8}(?:单|记录)了?[，,]/u, '');
            return lookupPerson(jobs.split(/[，,；;]/u), new RegExp('^(?<label>[\\p{Script=Han}]{2,10})是(?<name>[\\p{Script=Han}]{2,4}?)(?<role>师傅)?(?<verb>' +
                work +
                ')的$', 'u'), item, task.exec(reference)?.[1]);
        },
    };
}
function proprietor(q) {
    const query = /^谁(答应|承诺)(?:帮|替)我([\p{Script=Han}]{2,12})$/u.exec(q);
    if (!query || invalid.test(query[2]) || unsafe.test(q))
        return;
    const [, topic, action] = query;
    return {
        topic,
        identify(s) {
            const claim = /^(?:我家(?:楼下|附近|旁边|对面)新?开了[一二三四五六七八九十两几]家店[，,])?([\p{Script=Han}]{1,8}店)(?:老板|店主)(答应|承诺)(?:帮|替)我([\p{Script=Han}]{2,14})$/u.exec(s);
            if (claim?.[2] === topic && claim[3].replace(/^(.{1,2})一下/u, '$1') === action)
                return claim[1];
        },
        resolve(s, shop) {
            const list = s.replace(/^(?:我?刚?[跟和][\p{Script=Han}]{2,6}聊了[\p{Script=Han}]{1,4}[，,])?我?才?知道/u, '');
            return lookupPerson(list.split(/[，,；;]/u), /^(?<name>[\p{Script=Han}]{2,4})(?:开|经营)的是(?<label>[\p{Script=Han}]{1,8}店)$/u, shop);
        },
    };
}
function matchWinner(q) {
    const query = /^([\p{Script=Han}]{1,2})我([\p{Script=Han}]{2,10})的人是谁$/u.exec(q);
    if (!query || invalid.test(query[1] + query[2]) || unsafe.test(q))
        return;
    const [, verb, topic] = query;
    return {
        topic,
        identify(s) {
            const event = /^(?:我在[\p{Script=Han}]{2,10}上[当做][\p{Script=Han}]{2,6}[，,])?([\p{Script=Han}]{1,8}赛)(?:获胜|赢球|取胜)的那位(?:赛后)?还?([\p{Script=Han}]{1,2}?)了?我(?:一[本条张支件个把只枚份盒])?([\p{Script=Han}]{2,10})$/u.exec(s);
            if (event?.[2] === verb && event[3] === topic)
                return event[1];
        },
        resolve(s, round) {
            const result = /^(?:我记得)?那场([\p{Script=Han}]{1,8}赛)是单打[，,](?:最后)?([\p{Script=Han}]{2,4}?)(?:以([一二三四五六七八九两\d])局比([零一二三四五六七八九两\d])局)?(?:击败|战胜)了([\p{Script=Han}]{2,4})$/u.exec(s);
            if (!result || result[1] !== round)
                return;
            const [, , winner, won, lost, loser] = result;
            if (won && positiveInteger(won) <= positiveInteger(lost))
                return;
            if (winner !== loser && person(winner) && person(loser))
                return winner;
        },
    };
}
// Prove both relations separately. An extra mention of the topic or the
// intermediate name may be a correction, even if we cannot parse it.
export function connectedFact(question, sources) {
    const q = clean(question);
    const relation = courseLocation(q) ??
        recipient(q) ??
        reciprocal(q) ??
        performer(q) ??
        rosterEvent(q) ??
        borrowedOwner(q) ??
        companion(q) ??
        worker(q) ??
        proprietor(q) ??
        matchWinner(q) ??
        describedPartner(q) ??
        describedActor(q);
    if (!relation)
        return;
    const rows = sources.filter((r) => clean(r.value) !== q);
    const relevant = rows.filter((r) => r.value.includes(relation.topic));
    if (relevant.length !== 1)
        return;
    const start = relevant[0];
    if (start.value.length > 120)
        return;
    const key = relation.identify(clean(start.value));
    if (!key || invalid.test(key))
        return;
    const others = rows.filter((r) => r !== start && r.value.includes(key));
    if (others.length !== 1)
        return;
    const end = others[0];
    if (start.at === end.at || (relation.ordered && end.at > start.at) || end.value.length > 160)
        return;
    if (relation.sameScene &&
        (end.at > start.at || new Date(start.at).toDateString() !== new Date(end.at).toDateString()))
        return;
    const evidence = [start, end].sort((a, b) => a.at - b.at);
    const includeSince = evidence[0].at;
    if (evidence.some((r) => !Number.isSafeInteger(r.at) ||
        unsafe.test(r === start && relation.reportDay ? r.value.replace(relation.reportDay, '') : r.value) ||
        sensitiveBoundaryInput(r.value) ||
        parseBoundaries(r.value).length))
        return;
    const answer = relation.resolve(clean(end.value), key, clean(start.value));
    if (!answer)
        return;
    if (rows.some((r) => r.at >= includeSince &&
        !evidence.includes(r) &&
        (relation.competing?.(r.value) ||
            (r.value.includes(answer) && /[不没未非错误]|另有|另一个/u.test(r.value)) ||
            /取消|撤回|作废|更正|说错|记错|改|换|搬|挪|别再|不要|不算|不对|另约|待定|转交|停课|停办|停了|[一二三四五六七八九十两\d][楼层]|其实是|另有|接手/u.test(r.value))))
        return;
    return {
        answer,
        evidence,
        anchors: [relation.topic, key],
        includeSince,
        sameWeek: relation.sameWeek,
    };
}
