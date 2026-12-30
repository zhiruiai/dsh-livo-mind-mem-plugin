import { credential, sensitiveBoundaryInput } from '../language/boundaries.js';
import { normal } from './extraction.js';
// Routing runs locally, before the DSH inbox or any planner/embedding call.
const groups = [
    ['手机号', '手机号码', '电话号码', '联系电话', '电话', 'phone number', 'phone', 'mobile'],
    ['邮箱', '电子邮箱', '邮件地址', 'email address', 'email', 'e-mail'],
    ['家庭住址', '住址', '家庭地址', '收货地址', '地址', 'home address', 'address'],
    ['身份证号', '身份证号码', '身份证', 'national id'],
    ['生日', '出生日期', 'birthday', 'date of birth'],
    ['微信号', 'wechat id'],
    ['真实姓名', 'legal name'],
];
const compact = (s) => normal(s).replace(/[\s\p{Cf}]/gu, '');
const aliases = new Map(groups.flatMap(([key, ...names]) => [key, ...names].map((name) => [compact(name), key])));
export function forbidden(text, folded = compact(text)) {
    return (credential.test(text) ||
        credential.test(folded) ||
        /助记词|恢复码|password|passphrase|apikey|accesskey|bearer|secret|privatekey|token|beginopenssh/u.test(folded.replace(/[_-]/gu, '')));
}
// Only typed contact values get an exception to the ordinary sensitive-literal
// filter. A password or an arbitrary long token never gets that exception.
export function contact(key, value) {
    if (forbidden(value))
        return false;
    switch (key) {
        case '手机号':
            return (/^\+?\d[\d ()-]{5,22}\d$/u.test(value) && /^\d{7,15}$/u.test(value.replace(/\D/gu, '')));
        case '邮箱':
            return /^[^\s@,，;；]{1,64}@[a-z\d.-]{1,190}\.[a-z]{2,24}$/iu.test(value);
        case '身份证号':
            return /^(?:\d{15}|\d{17}[\dXx])$/u.test(value);
        default:
            return false;
    }
}
export function privatePolicy(fields = []) {
    if (!Array.isArray(fields) ||
        fields.length > 64 ||
        fields.some((k) => typeof k !== 'string' || !compact(k) || k.length > 64 || /[=\r\n]/u.test(k)))
        throw Error('Invalid privateFields');
    const names = new Map(aliases);
    for (const field of fields)
        if (!names.has(compact(field)))
            names.set(compact(field), field.trim());
    const field = (s) => names.get(compact(s));
    function sensitive(text) {
        const s = compact(text);
        if (/^\s*vault(?:\s|$)/iu.test(text) ||
            forbidden(text, s) ||
            sensitiveBoundaryInput(text.normalize('NFKC').replace(/\p{Cf}/gu, '')) ||
            /隐私|私密|银行卡|信用卡|护照|病历|诊断|病史|社保号|salary|薪资|工资|住在|@|(?:\d[.·]*){7}/u.test(s))
            return true;
        for (const name of names.keys())
            if (s.includes(name))
                return true;
        return false;
    }
    return { field, sensitive };
}
