// 只把当前页面需要的可显示字段投影到消息里，屏蔽连接细节、正文与内部存档。
import { mergeable } from '../features/core.js';
import { writingPrompt } from '../features/model.js';
import { usesReference } from './reference.js';
import { EDITOR,editorProfiles } from './editor-api.js';
import { channels,currentLabel } from './connections.js';
import { currentView, runtime } from './session.js';

export function profilesFor(ctx) {
    try {
        return ctx.ConnectionManagerRequestService.getSupportedProfiles()
            .filter(p=>typeof p.id==='string' && p.id.length<=512 && !p.id.startsWith(EDITOR))
            .map(p=>({id:p.id,name:String(p.name??p.id)}));
    } catch { return []; }
}

export function settingsView(s) {
    const {prefs:p,tags,rule}=s;
    return {
        preset:s.preset,note:tags.note,body:tags.body,
        currentName:currentLabel(s.ctx),editors:editorProfiles(s.ctx),
        channels:channels(p).map(({id,name,model})=>({id,name,model})),
        rule:rule?.waiting?{waiting:true}:rule?.chosen?{shape:rule.shape,chosen:[...rule.chosen]}:null,
        profiles:profilesFor(s.ctx),auto:p.auto,keep:p.keep,reserve:p.reserve,users:p.users,
        stripNote:p.stripNote,floorPanel:!!p.floorPanel,limits:[...p.counts],
        profile:p.profile,reference:usesReference(s),group:!!s.ctx.groupId,
        largeStyle:p.largeStyle==='detailed'?'detailed':'compact',
        small:writingPrompt(p,'small'),large:writingPrompt(p,'large'),preamble:p.preamble,recall:p.recall,
        decision:p.recall?{judge:p.judge,limit:p.limit,timeout:p.timeout,full:p.full,last:runtime.last}:null,
    };
}
function leafView(r,merged) {
    const l=r.leaf,original=l.extracted||l.presetText;
    return {key:r.key,end:r.end,eligible:!!r.eligible,held:!!r.held,detached:!!r.detached,
        stripped:!!(l.extracted||l.stripped),restore:!!original && original!==l.text,
        text:l.text||'',time:l.time||'',kind:l.kind||'',error:l.error||'',
        conflict:!!l.conflict,heart:!!l.heart,review:!!l.review,merged};
}
export function listView(s,{tab,limit,focus='',edit=false}) {
    const v=currentView(s),leaves=v.rows.filter(r=>r.leaf);
    const merged=new Set(v.covered),roots=new Set(v.roots);
    const records=tab===0?leaves:[...v.byId.values()].filter(n=>tab===1?n.level===1:n.level>=2)
        .sort((a,b)=>a.end-b.end||a.level-b.level);
    const gaps=leaves.filter(r=>r.leaf.error);
    const ready=mergeable(v.roots,s.prefs.reserve);
    const levels=[...new Set(ready.filter((n,i)=>!n.level ||
        (ready[i+1]?.level===n.level && ready[i+1].start===n.end+1)).map(n=>n.level+1))].sort((a,b)=>a-b);
    const rows=records.slice(-limit).reverse().map(n=>tab===0?leafView(n,merged.has(n)):
        {id:n.id,start:n.start,end:n.end,level:n.level,text:n.text,root:roots.has(n),held:!!n.held,children:n.children.length});
    return {tab,rows,count:records.length,missing:gaps.length,gap:gaps[0]?.key||'',levels,
        held:v.roots.some(n=>n.held),nested:!!tab && records.some(n=>!roots.has(n)),focus,edit};
}
