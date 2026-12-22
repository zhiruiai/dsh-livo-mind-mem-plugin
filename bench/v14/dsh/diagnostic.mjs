// Supplement only. A single literal key can still be used incorrectly.
export function score(record,answer) {
 const text=answer.trim(), {pattern,answer:target}=record.gold;
 const exact=Boolean(text)&&new RegExp('^(?:'+pattern+')$','u').test(text);
 if (exact||record.category==='abstention') return {exact,unique:exact};
 const parts=text.split(target), other=parts.join('');
 const unique=parts.length===2&&[...text].length<=64
   &&!/[。；;.！!，,、?？:\n：\d]|不|没|无|非|未|否|别|错|另|也许|可能|猜|或|大概|约莫|应该|似乎|好像|以及|和|还是|之前|原本|曾经|过去|先前|原来|以前|[零一二两三四五六七八九十百千万]/u.test(other.replace(/[。.!！]$/u,''))
   &&!/(?:改[成到为]|换[成到为]|变[成到为]|转[成到为]|以及|改去|转去|换去|而是|但|却|与|和|及|另|还有)/u.test(parts[1]);
 return {exact,unique};
}
