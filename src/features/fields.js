// 识别预设摘要的字段结构，预览与实际提取共用同一套规则。
// Only the structure and selected names belong in a rule. Values are transient.
const unknown=()=>({parts:[],shape:''});
const limit=64;

function named(type,parts) {
    if(parts.length<2 || parts.length>limit || parts.some(p=>!p.value)) return unknown();
    const names=parts.map(p=>p.name);
    if(new Set(names).size!==names.length) return unknown();
    return {parts,shape:type+':'+names.sort().join('|')};
}

function children(raw) {
    // All content must be covered by flat, paired siblings. No best-effort
    // recovery of broken HTML, nested elements, or text outside those tags.
    const pair=/<([\p{L}_][\p{L}\p{N}_.-]{0,63})\s*>([^<]*)<\/\1\s*>\s*/iuy;
    const parts=[];
    while(pair.lastIndex<raw.length) {
        const match=pair.exec(raw);
        if(!match || parts.length===limit) return unknown();
        parts.push({name:match[1].toLowerCase(),value:match[2].trim()});
    }
    return named('tags',parts);
}

function sections(raw) {
    const values=raw.split(/[#＃]/u,limit+1);
    if(values.length<2 || values.length>limit || values.some(v=>!v.trim())) return unknown();
    // Accept a consistently spaced separator, or a compact pattern with at
    // least two separators. A stray hashtag or floor number is ambiguous.
    const spaced=values.slice(1).every((v,i)=>/\s$/u.test(values[i]) && /^\s/u.test(v));
    const compact=values.length>=3 && values.slice(1).every((v,i)=>!/\s$/u.test(values[i]) && !/^[\s\d]/u.test(v));
    if(!spaced && !compact) return unknown();
    const parts=values.map((v,i)=>({name:'第 '+(i+1)+' 段',value:v.trim()}));
    return {parts,shape:'hash:'+parts.length};
}

// Plain dialogue can also be written as "name: words". Require a structural
// cue for this format. Additional custom field names still join the signature.
const cue=/^(?:serial|time|date|place|location|title|name|scene|event|events|plot|story|summary|echo|dialogue|dialog|status|characters?|notes?|序号|编号|时间|日期|地点|场景|人物|角色|状态|标题|对话|对白|事件|梗概|剧情|情节|摘要|总结|小结|内容|正文|回响|.*(?:剧情|摘要|总结|小结|事件|时间|地点|场景|人物|对话|对白))$/u;
function lines(raw) {
    const parts=[];
    for(const line of raw.split(/\r\n?|\n/u)) {
        const found=line.match(/^\s*([\p{L}_][\p{L}\p{N}_.-]{0,23})\s*[:：](?!\/\/)(.*)$/u);
        if(found) {
            if(parts.length===limit) return unknown();
            parts.push({name:found[1].toLowerCase(),value:found[2]});
        } else if(parts.length) parts.at(-1).value+='\n'+line;
        else return unknown();
    }
    if(!parts.some(p=>cue.test(p.name))) return unknown();
    for(const part of parts) part.value=part.value.trim();
    return named('lines',parts);
}

// The caller can pass the configured outer tag when previewing a pasted
// template. Normal incoming summaries have already been unwrapped by core.js.
export function inspectFields(text,tag) {
    if(typeof text!=='string') return unknown();
    let raw=text.trim();
    // Markdown hard breaks in copied formats must give the same preview and
    // final selection. Leave a literal backslash at the end of prose intact.
    raw=raw.replace(/\\[ \t]*(?=\r?\n)/g,'');
    if(tag) {
        const wrapper=raw.match(/^\\?<([\p{L}_][\p{L}\p{N}_.-]{0,63})\s*>([\s\S]*?)\\?<\/\1\s*>\\?$/iu);
        if(wrapper && wrapper[1].toLowerCase()===String(tag).toLowerCase()) raw=wrapper[2].trim();
    }
    if(!raw) return unknown();
    if(raw.startsWith('<')) return children(raw);
    if(/[#＃]/u.test(raw)) {
        const split=sections(raw);
        if(split.parts.length) return lines(raw).parts.length?unknown():split;
    }
    return lines(raw);
}

export function selectFields(text,rule) {
    if(rule==null) return {text,mismatch:false};
    const fallback={text,mismatch:true};
    if(!Array.isArray(rule.chosen) || !rule.chosen.length || rule.chosen.length>limit) return fallback;
    const {parts,shape}=inspectFields(text);
    if(!shape || shape!==rule.shape) return fallback;
    const selected=parts.filter(p=>rule.chosen.includes(p.name));
    if(selected.length!==rule.chosen.length || selected.some(p=>/^(?:…+|\.{3,}|示例|摘要内容|此处填写摘要)$/.test(p.value))) return fallback;
    const result={text:selected.map(p=>p.value).join('\n'),mismatch:false};
    const time=selected.find(p=>p.name==='time' || p.name==='时间')?.value;
    if(time && !/[\r\n]/.test(time)) result.time=time;
    return result;
}
