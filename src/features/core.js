// 逐楼摘要的提取、候选身份、有效总结树与合并批次计算。
import { selectFields } from './fields.js';
import { managed } from './ownership.js';
import { knownTime } from './history.js';

// Pure chat projection. Never change the host's messages or infer identity from a floor number.
export const KEY = 'gufa_history_v1';
export const defaults = () => ({
    keep: 5, reserve: 3, stripNote: false, refs:{}, preamble:'', mode: 'counts', counts: [10,5,2], tokens: [2000,5000,6000],
    auto: true, users: false, floorPanel: false, profile: '', small: '', large: '',
    recall: false, judge: '', full: false, limit: 3, timeout: 8, tags: {}, chats: {},
});
// Old L1 settings counted both sides of a turn. Convert once, even in Token mode.
export function migrateCounts(prefs) {
    if(!prefs.counts) {
        const [floors,...rest]=prefs.floors ?? [20,5,2];
        prefs.counts=[Math.max(1,Math.ceil(floors/2)),...rest];
    }
    if(prefs.mode==='floors') prefs.mode='counts';
}
export const emptyBook = () => ({ enabled: false, leaves: {}, nodes: [] });

export function signature(value) {
    const s = JSON.stringify(value);
    let a = 0x811c9dc5, b = 0x19b7a30d;
    for (let i=0;i<s.length;i++) {
        a = Math.imul(a ^ s.charCodeAt(i), 16777619);
        b = Math.imul(b ^ s.charCodeAt(i), 2246822519);
    }
    return (a>>>0).toString(36)+'-'+(b>>>0).toString(36)+'-'+s.length;
}

export function tagName(input) {
    const name=input.trim().replace(/^<([^<>]+)>(?:\s*<\/\1>)?$/iu,'$1');
    return validTag(name) && !/^(?:think|thinking|reasoning|script|style|story_time|story_start|story_end)$/i.test(name) ? name : '';
}

const validTag=name=>/^[\p{L}_][\p{L}\p{N}_.-]{0,63}$/u.test(name);
function withoutExamples(raw) {
    const mask=s=>' '.repeat(s.length);
    return String(raw ?? '').replace(/<!--[\s\S]*?(?:-->|$)/g,mask)
        .replace(/^[ \t]*([\x60~]{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*$|(?![\s\S]))/gm,mask)
        .replace(/\x60[^\x60\n]*\x60/g,mask)
        .replace(/<(think(?:ing)?|reasoning|script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,mask);
}

function locateBlock(raw, tag, full = false) {
    if (!tag || !validTag(tag)) return {error:'标签名无效'};
    // Mask sample delimiters, but slice full prose from the unmodified string.
    const input = String(raw ?? '');
    const safe = withoutExamples(input);
    const pattern = new RegExp('<(/?)'+tag.replaceAll('.', '\\.')+'\\s*>','gi');
    const hits = [...safe.matchAll(pattern)];
    if (!hits.length) return {error:'未找到 <'+tag+'>'};
    if (hits.length>2) return {error:'匹配到多个 <'+tag+'>，请核对'};
    if (hits.length!==2 || hits[0][1] || !hits[1][1]) return {error:'标签未闭合或顺序有误'};
    const [open, close] = hits;
    const text = input.slice(open.index+open[0].length,close.index).trim();
    if (!text) return {error:'内容为空或仅为占位符',empty:true,start:open.index,end:close.index+close[0].length};
    if (!full && /^(?:…+|\.{3,}|示例|摘要内容|此处填写摘要)$/.test(text)) return {error:'内容为空或仅为占位符'};
    return {text, start:open.index, end:close.index+close[0].length};
}

export function block(raw, tag, full = false) {
    const {text,error}=locateBlock(raw,tag,full);
    return error ? {error} : {text};
}

// Remove exactly the block selected by extraction. Refuse ambiguous or overlapping body tags.
export function stripExtracted(raw,tags,expected) {
    const note=locateBlock(raw,tags.note);
    if(!note.text || note.text!==expected || !tagName(tags.note) || !tagName(tags.body)) return null;
    const body=locateBlock(raw,tags.body,true);
    if(body.error && !body.error.startsWith('未找到')) return null;
    if(body.text && note.start<body.end && body.start<note.end) return null;
    const result=raw.slice(0,note.start)+raw.slice(note.end);
    if(!result.trim() || !withoutExamples(result).replace(/<[^>]*>/g,'').trim()) return null;
    return result;
}

export function clockOf(raw, note='',selectedTime) {
    const range = block(raw,'story_time').text?.split(/[|｜]/).map(x=>x.trim());
    const pair = [block(raw,'story_start').text,block(raw,'story_end').text];
    const preset=knownTime(selectedTime ?? note.match(/^[ \t]*(?:time|时间)[ \t]*[:：][ \t]*([^\r\n]+)/im)?.[1] ??
        note.match(/<(time|时间)>\s*([^<>\r\n]+)<\/\1>/i)?.[2]);
    const choices = [range,pair].filter(x=>x && x.length<=2)
        .map(x=>x.map(knownTime).filter(Boolean))
        .filter(x=>x.length && x.every(y=>y.length<=90 && !/[<>\r\n]/.test(y)));
    const [a,b]=choices[0] ?? [];
    const time = a ? (!b || a===b ? a : a+' — '+b) : (preset.length<=160 && !/[<>\r\n]/.test(preset) ? preset : '');
    const parse = t => {
        const m=t?.match(/^(\d{4})[年/-](\d{1,2})[月/-](\d{1,2})日?\s+(\d{1,2}):(\d{2})$/);
        return m ? Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5]) : null;
    };
    const conflict = (choices.length>1 && choices[0].join()!==choices[1].join()) ||
        (parse(a)!==null && parse(b)!==null && parse(a)>parse(b));
    return {time,conflict};
}

export const source = m => signature([m.name, !!m.is_user, m.send_date, m.swipe_id ?? 0, m.mes]);
export const usable = m => m && (!m.is_system || managed(m)) && !m.extra?.tool_invocations && !m.extra?.tool_call_id && m.extra?.type!=='narrator';
// A generation owns its L0. Only ST's version metadata, never the edited prose,
// identifies it. Keep the original leaf key so parent summaries remain valid.
export const generation = m => signature([m.name,!!m.is_user,m.send_date,m.swipe_id??0,m.gen_started]);
const anchorFor=m=>m.send_date==null ? null : {generation:generation(m)};
function generationIndex(book) {
    const index=new Map();
    for(const [key,leaf] of Object.entries(book.leaves)) {
        if(!leaf.anchor || !leaf.text) continue;
        const id=leaf.anchor.generation;
        if(!index.has(id)) index.set(id,[]);
        index.get(id).push(key);
    }
    return index;
}
function recordKey(m,book,index,exact=source(m)) {
    const direct=book.leaves[exact];
    const id=generation(m);
    const keys=index.get(id);
    if(keys?.length===1) return keys[0];
    if(keys?.length>1) {
        // Multiple historic edits captured by older versions. Only follow an
        // unambiguous selection remembered while the original was still visible.
        const primary=keys.filter(k=>book.leaves[k].anchor.primary);
        if(primary.length===1) return primary[0];
    }
    return direct?.anchor && direct.anchor.generation!==id ? signature([exact,id]) : exact;
}

// Pre-test.6 saved no anchor for a reply with its note still attached. For a
// reported gap, accept a legacy note only if putting it back reproduces the
// stored source key. Limit the work and never write reconstructed text to chat.
function legacyMatch(m,key,leaf,length) {
    const tag=leaf.tags.note;
    const chunk='<'+tag+'>'+leaf.text+'</'+tag+'>';
    const extra=Number(key.split('-')[2])-length-(JSON.stringify(chunk).length-2);
    if(![0,2,4].includes(extra) || !block(m.mes,tag).error?.startsWith('未找到')) return false;
    const pad='\n'.repeat(extra/2);
    const variants=new Set([chunk+pad,pad+chunk]);
    if(extra===4) variants.add('<'+tag+'>\n'+leaf.text+'\n</'+tag+'>');
    const offsets=new Set([m.mes.length,0]);
    for(const hit of m.mes.matchAll(/\n|<\/[^<>\n]{1,64}>/g)) {
        if(offsets.size>=160) break;
        offsets.add(hit.index+hit[0].length);
    }
    for(const i of offsets) for(const part of variants) {
        if(source({...m,mes:m.mes.slice(0,i)+part+m.mes.slice(i)})===key) return true;
    }
    return false;
}
export function prepareAnchors(book,chat) {
    const gaps=[];
    const old=generationIndex(book);
    for(const m of chat) {
        if(!usable(m) || m.is_user || !m.mes) continue;
        const key=source(m),leaf=book.leaves[key];
        const id=generation(m),versions=old.get(id);
        // test.6 sometimes recorded multiple edits of one candidate. Preserve
        // the record it was displaying before switching to generation identity.
        if(versions?.length>1 && !versions.some(k=>book.leaves[k].anchor.primary)) {
            const matches=versions.includes(key)?[key]:versions.filter(k=>{
                const {tags,anchor}=book.leaves[k];
                const note=locateBlock(m.mes,tags.note);
                if(!note.empty && !note.error?.startsWith('未找到')) return false;
                const raw=note.empty?m.mes.slice(0,note.start)+m.mes.slice(note.end):m.mes;
                return anchor.body===signature(block(raw,tags.body,true).text || raw.trim());
            });
            if(matches.length===1) book.leaves[matches[0]].anchor.primary=true;
        }
        if(!leaf || !leaf.tags?.note) continue;
        if(leaf.anchor) continue;
        if(leaf.error?.startsWith('未找到')) gaps.push([m,Number(key.split('-')[2])]);
        else if(leaf.text) {
            const note=locateBlock(m.mes,leaf.tags.note);
            if(note.text || leaf.extracted || leaf.stripped || leaf.kind==='手填') leaf.anchor=anchorFor(m);
        }
    }
    if(!gaps.length) return;
    const candidates=Object.entries(book.leaves).filter(([,l])=>l.kind==='预设' && l.text && !l.anchor && !l.extracted && l.tags?.note);
    for(const [m,length] of gaps) {
        const matched=candidates.filter(([key,l])=>legacyMatch(m,key,l,length));
        if(matched.length===1) {
            const leaf=matched[0][1];
            leaf.anchor=anchorFor(m);
        }
    }
}

export function capture(book, chat, index, tags, manual, force=false, options={}) {
    const m=chat[index];
    if(!usable(m) || m.is_user || !m.mes?.trim() || m.mes==='...') return false;
    const key=recordKey(m,book,generationIndex(book)), previous=book.leaves[key];
    if(previous && !force && (manual===undefined || (previous.text && previous.anchor))) return false;
    const read=locateBlock(m.mes,tags.note);
    const intro=index===0 && !!read.error && read.error.startsWith('未找到');
    const pick=read.text && !manual?.trim() ? selectFields(read.text,options.rule?.waiting?undefined:options.rule) : null;
    const text=manual?.trim() || pick?.text || (intro ? block(m.mes,tags.body,true).text || withoutExamples(m.mes).trim() : '');
    book.leaves[key]={ text, error:text?'':read.error, kind: manual?.trim()?'手填':intro?'开场白':'预设',
        heart:!!previous?.heart, tags:{...tags}, ...clockOf(m.mes,text,pick?.time) };
    if(read.text || manual?.trim()) {
        const leaf=book.leaves[key];
        leaf.anchor=anchorFor(m);
        if(options.tagId) leaf.preset=options.tagId;
        if(pick && options.rule) {
            if(pick.mismatch || options.rule.waiting) leaf.review=true;
            else leaf.filtered=true;
        }
    }
    return true;
}

// Before editing a recorded L0, retain its test.8 identifier, not its old text.
// Bind that identifier to this candidate AND the exact preceding user turns.
export function preserveLeaf(book,key,row) {
    const leaf=book.leaves[key];
    if(leaf?.text && row?.key===key && row.leaf===leaf && row.turn && !leaf.archiveLink)
        leaf.archiveLink={turn:row.turn,id:row.id};
}

function holds(book) {
    return Array.isArray(book.holds) ? book.holds.filter(h=>typeof h?.id==='string' && Array.isArray(h.children) && h.children.length) : [];
}

// Only contiguous turns that are visible or hidden by this extension may be replaced.
export function project(chat,book,keep) {
    const rows=[], byId=new Map(), seen=new Set(), duplicates=new Set();
    const index=generationIndex(book);
    let pending=[];
    for(let i=0;i<chat.length;i++) {
        const m=chat[i];
        if(!usable(m)) {pending=[]; continue;}
        if(m.is_user) {pending.push(i); continue;}
        const exact=source(m), key=recordKey(m,book,index,exact);
        const leaf=book.leaves[key];
        const users=pending; pending=[];
        if(seen.has(key)) duplicates.add(key);
        seen.add(key);
        const userSources=users.map(j=>source(chat[j])), turn=signature([key,userSources]);
        const link=leaf?.archiveLink;
        const id=link?.turn && typeof link.id==='string' && link.id.startsWith('m')
            ? (link.turn===turn ? link.id : 'm.'+turn)
            : 'm'+signature([key,userSources,leaf?.text,leaf?.time]);
        const row={key,id,turn,leaf,detached:!!leaf?.text && key!==exact,users,start:users[0]??i,end:i,level:0,text:leaf?.text, time:leaf?.time};
        rows.push(row);
    }
    for (const [i,r] of rows.entries()) {
        r.eligible=!!r.text && i<rows.length-keep && !duplicates.has(r.key);
        if(r.eligible) byId.set(r.id,r);
    }
    const taken=new Set();
    for(const n of book.nodes) {
        if(typeof n?.text!=='string' || !n.text.trim() || !Array.isArray(n.children) || !n.children.length ||
            !Number.isSafeInteger(n.level) || n.level<1 || (n.level>1 && n.children.length<2)) continue;
        if(!Array.isArray(n.segments) || !n.segments.length ||
            n.segments.some(p=>!p?.from || !p.to || typeof p.text!=='string' || !p.text.trim()) ||
            n.segments.map(p=>p.text).join('\n\n')!==n.text || n.id!=='s'+signature([n.children,n.segments])) continue;
        const children=n.children.map(id=>byId.get(id));
        if(children.some((c,i)=>!c || c.level!==n.level-1 || taken.has(c.id) ||
            (i && children[i-1].end+1!==c.start))) continue;
        if(byId.has(n.id)) continue;
        const bounds=children.flatMap(c=>c.level?c.segments:[{from:c.id,to:c.id}]);
        let offset=0;
        const complete=n.segments.every(p=>{
            if(bounds[offset]?.from!==p.from) return false;
            while(offset<bounds.length && bounds[offset].to!==p.to) offset++;
            return ++offset<=bounds.length;
        });
        if(!complete || offset!==bounds.length) continue;
        children.forEach(c=>taken.add(c.id));
        byId.set(n.id,{...n, start:children[0].start,end:children.at(-1).end,parts:children});
    }
    const roots=[...byId.values()].filter(n=>!taken.has(n.id)).sort((a,b)=>a.start-b.start);
    // A deleted summary releases exactly one sibling group. A missing child
    // (e.g. another deleted level or a swipe) must not pull in a neighbouring turn.
    for(const h of holds(book)) {
        const group=h.children.map(id=>taken.has(id)?null:byId.get(id));
        const ready=group.every((n,i)=>n && (!i || (n.level===group[i-1].level && n.start===group[i-1].end+1)));
        for(const n of group) if(n) {
            n.held=true;
            n.holdId=h.id;
            n.holdReady=ready;
        }
    }
    const archives=roots.filter(n=>n.level);
    const covered=rows.filter(r=>taken.has(r.id));
    return {rows,roots,archives,covered,byId};
}

export function removeArchive(book,view,id) {
    const root=view.archives.find(n=>n.id===id);
    if(!root || !book.nodes.some(n=>n?.id===id)) return false;
    book.nodes=book.nodes.filter(n=>n?.id!==id);
    book.holds=[...holds(book).filter(h=>h.id!==id),{id,children:[...root.children]}];
    return true;
}

// Rebuilding L1 may change its identifier. Reconnect it to the waiting L2
// group so rebuilding L2 and then L3 still uses the original floor boundaries.
export function clearHold(book,batch,node=book.nodes.at(-1)) {
    const id=batch[0]?.holdId;
    if(!id || !node?.id || node.children?.length!==batch.length) return false;
    const groups=holds(book), group=groups.find(h=>h.id===id);
    if(!group || group.children.length!==batch.length ||
        group.children.some((child,i)=>child!==batch[i].id || child!==node.children[i])) return false;
    const rest=groups.filter(h=>h!==group).map(h=>({
        id:h.id,children:h.children.map(c=>c===id?node.id:c)
    }));
    if(rest.length) book.holds=rest;
    else delete book.holds;
    return true;
}

export function material(n,chat,cfg) {
    if(n.level) return n.text;
    const users=cfg.users ? n.users.map(j=>'用户发言：'+chat[j].mes).join('\n') : '';
    return [users,'本楼摘要：'+n.text].filter(Boolean).join('\n');
}
export function runs(roots) {
    const result=[];
    for(const n of roots) {
        const prev=result.at(-1)?.at(-1);
        if(!prev || n.level!==prev.level || n.start!==prev.end+1) result.push([]);
        result.at(-1).push(n);
    }
    return result;
}
// Reserve the newest still-unmerged L0 outside the raw window. Keep these roots visible.
export function mergeable(roots,reserve) {
    const tail=new Set(Number.isInteger(reserve) && reserve>0 ? roots.filter(n=>!n.level && !n.held).slice(-reserve) : []);
    return roots.filter(n=>n.held ? n.holdReady : !tail.has(n));
}
export async function nextBatch(view,chat,cfg,count,manualLevel=null) {
    const ready=mergeable(view.roots,cfg.reserve);
    if(manualLevel!==null) {
        const first=ready.find(n=>n.held && n.level+1===manualLevel);
        if(first) return ready.filter(n=>n.holdId===first.holdId);
    }
    const mode=cfg.mode, limits=cfg[mode];
    for(const run of runs(ready.filter(n=>!n.held))) {
        const level=run[0].level;
        if(manualLevel!==null && manualLevel!==level+1) continue;
        const min=level ? 2 : 1;
        const threshold=limits[Math.min(level,limits.length-1)];
        let size=0;
        for(let i=0;i<run.length;i++) {
            const n=run[i];
            size += mode==='tokens' ? await count(material(n,chat,cfg)) : !level && n.end===0 ? 0 : 1;
            if(i+1>=min && (size>=threshold || (manualLevel!==null && i===run.length-1)))
                return run.slice(0,i+1);
        }
    }
    return null;
}

export function backup(view) {
    const list=[...view.byId.values()].filter(n=>n.level).map(({parts,held,holdId,holdReady,...n})=>n);
    return {format:'gufa-1', date:new Date().toISOString(),
        leaves:view.rows.filter(r=>r.leaf).map(r=>({id:r.id,start:r.start,end:r.end,...r.leaf})),
        summaries:list};
}
