// 按原楼层顺序合并前情，格式化公历与故事纪年。
// Assemble the same history for generation and for ST's prompt manager.
const opening='【前情提要】\n以下是已经发生的剧情，按原叙事顺序整理。人物只知各自经历或获悉的事。\n\n';
const closing='\n\n【前情结束】近况以最新正文为准。请自然续写，不要照搬这份记录的内容或文风。';

export const startOf=(n,users)=>users && !n.level?n.end:n.start;

// Use the story's calendar, never the wall clock or the message send_date.
function dateOf(value) {
    const m=value.match(/^(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})日?(?:[. ]?(?:星期|周)[一二三四五六日天])?(?:[\sT☆]+(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/u);
    if(!m || +m[1]<100) return;
    const date=new Date(Date.UTC(+m[1],m[2]-1,+m[3]));
    if(date.getUTCFullYear()===+m[1] && date.getUTCMonth()===m[2]-1 && date.getUTCDate()===+m[3]) return date;
}

const dayNames='初一 初二 初三 初四 初五 初六 初七 初八 初九 初十 十一 十二 十三 十四 十五 十六 十七 十八 十九 二十 二十一 二十二 二十三 二十四 二十五 二十六 二十七 二十八 二十九 三十'.split(' ');
function storyDay(point) {
    const date=dateOf(point);
    if(date) return {scope:'gregorian',day:+date/86400000,
        weekday:/(?:星期|周)[一二三四五六日天]/u.test(point)?'':'周'+'日一二三四五六'[date.getUTCDay()]};

    // Compare day numbers only within the exact same era, year and month.
    // Do not assume month lengths or convert a reign year to a Gregorian year.
    const parts=point.match(/^([\p{Script=Han}]{0,16}[元〇零一二三四五六七八九十百廿卅\d]{1,6}年[\s·]*[闰閏]?(?:正|冬|腊|臘|十[一二]?|[一二三四五六七八九]|0?[1-9]|1[0-2])月)[\s·]*([初一二三四五六七八九十廿卅\d]{1,3})(?=$|[日号號\s·，,、子丑寅卯辰巳午未申酉戌亥])/u);
    if(!parts) return;
    const name=parts[2].replace(/^廿/,'二十').replace(/^卅$/,'三十');
    const day=/^\d{1,2}$/.test(name)?Number(name):dayNames.indexOf(name)+1;
    if(day>=1 && day<=30) return {scope:parts[1].replace(/[\s·]/g,''),day};
}

function label(point,now) {
    if(!point) return '';
    const days=now?.scope===point.scope?now.day-point.day:NaN;
    const relative=days>=0 ? (['今天','昨天','前天'][days] || days+'天前') : '';
    const info=[relative,point.weekday].filter(Boolean).join('·');
    return info?'（'+info+'）':'';
}

export function knownTime(value) {
    const t=typeof value==='string'?value.trim():'';
    return /^(?:未知|不详|不明|无|unknown|null|n\/a|[?？-]+)$/i.test(t)?'':t;
}

function bounds(item) {
    if(item.leaf?.conflict || item.conflict) return [];
    const raw=knownTime(item.time);
    if(!raw) return [];
    const parts=raw.split(/\s+—\s+|\s+至\s+|\s*[～~]\s*|(?<=\d:\d\d)\s*[-–—]\s*/u).map(knownTime).filter(Boolean);
    if(!parts.length) return [];
    const first=parts[0];
    let last=parts.at(-1);
    // A preset may abbreviate a same-day interval as YYYY-MM-DD HH:mm-HH:mm.
    const start=first.match(/^(.+?[\sT☆])(\d{1,2}:\d\d)$/u);
    if(start && /^\d{1,2}:\d\d$/.test(last) && dateOf(first) && start[2].padStart(5,'0')<=last.padStart(5,'0'))
        last=start[1]+last;
    return [first,last];
}

function span(items) {
    let start='',end='';
    for(const item of items) {
        const [a,b]=bounds(item);
        if(!a) continue;
        start ||= a;
        end=b;
    }
    return [start,end];
}

export function timeOf(items) {
    const [a,b]=span(items);
    return a===b?a:a+' — '+b;
}

function* sources(n) {
    if(!n.level) yield n;
    else for(const child of n.parts) yield* sources(child);
}

function entry(n,now) {
    // Derive archived ranges from their active L0s, including old archives
    // with nested timestamps. Never recover fields the player deselected.
    const [a,b]=span(sources(n));
    if(!a) return n.text;
    const first=storyDay(a),last=storyDay(b);
    let stamp;
    if(n.level || (first && last && (first.scope!==last.scope || first.day!==last.day))) {
        stamp=a+label(first,now);
        if(a!==b) stamp+=' — '+b+label(last,now);
    } else {
        const end=first && last?.scope==='gregorian'?b.match(/\d{1,2}:\d\d(?::\d\d)?$/)?.[0] || b:b;
        stamp=label(last,now)+a+(a===b?'':' — '+end);
    }
    let text=n.text;
    if(!n.level) {
        // Move a matching standalone preset field into the heading only
        // in this copy. Keep every sentence and the stored L0 unchanged.
        text=text.replace(/<(time|时间)>([^<>\r\n]+)<\/\1>/i,(raw,tag,value)=>value.trim()===n.time?'':raw).trim();
        const lines=text.split(/\r?\n/);
        const at=lines.findIndex(line=>line.trim().replace(/^(?:time|时间)\s*[:：]\s*/i,'')===n.time);
        if(at!==-1) {
            lines.splice(at,1);
            text=lines.join('\n').trim();
        }
    }
    return '【'+stamp+'】'+text;
}

export function historyPlan(archives,users,positions,latest) {
    const now=latest && storyDay(bounds(latest)[1] || '');
    const plan=[];
    let prev;
    for(const n of archives) {
        const start=startOf(n,users);
        const last=plan.at(-1);
        // Only join neighbouring floors that are also neighbours in ST.
        // Retained player messages keep their own roles inside the briefing.
        // A missing turn or another extension's prompt breaks the briefing.
        const adjacent=prev && prev.end+1===n.start &&
            positions.get(n.end)-positions.get(prev.start)===n.end-prev.start;
        const text=entry(n,now);
        if(!adjacent) {
            if(last) last.text+=closing;
            plan.push({start,end:n.end,text:opening+text});
        } else if(start===last.end+1) {
            last.end=n.end;
            last.text+='\n\n'+text;
        } else plan.push({start,end:n.end,text});
        prev=n;
    }
    if(plan.length) plan.at(-1).text+=closing;
    return plan;
}
