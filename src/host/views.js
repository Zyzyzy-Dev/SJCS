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
function leafView(r,depth) {
    const l=r.leaf,original=l.extracted||l.presetText;
    return {depth,key:r.key,end:r.end,eligible:!!r.eligible,held:!!r.held,detached:!!r.detached,
        stripped:!!(l.extracted||l.stripped),restore:!!original && original!==l.text,
        text:l.text||'',time:l.time||'',kind:l.kind||'',error:l.error||'',
        conflict:!!l.conflict,heart:!!l.heart,review:!!l.review,merged:depth>0};
}
export function listView(s,{limit,expanded,focus='',edit=false}) {
    const v=currentView(s),merged=new Set(v.covered);
    // 前情用的 roots 不含保留正文及待补楼层。列表还要展示这些未合并的 L0。
    const leaves=v.rows.filter(r=>r.leaf && !merged.has(r));
    const records=[...v.archives,...leaves].sort((a,b)=>b.end-a.end);
    const gaps=leaves.filter(r=>r.leaf.error);
    const target=focus?records.findIndex(n=>n.key===focus && n.leaf?.error):-1;
    const shown=Math.min(records.length,Math.max(limit,target+1));
    const ready=mergeable(v.roots,s.prefs.reserve);
    const levels=[...new Set(ready.filter((n,i)=>!n.level ||
        (ready[i+1]?.level===n.level && ready[i+1].start===n.end+1)).map(n=>n.level+1))].sort((a,b)=>a-b);
    // 只对顶层分页。parts 已按归档时的来源顺序校验，折叠时不发送下层内容。
    const rows=[];
    function visit(n,depth) {
        if(!n.level) return rows.push(leafView(n,depth));
        const open=expanded.has(n.id);
        rows.push({depth,id:n.id,start:n.start,end:n.end,level:n.level,text:n.text,root:depth===0,
            held:!!n.held,children:n.parts.length,expanded:open});
        if(open) for(const child of n.parts) visit(child,depth+1);
    }
    for(let i=0;i<shown;i++) visit(records[i],0);
    return {rows,count:records.length,shown,missing:gaps.length,gap:gaps[0]?.key||'',levels,
        held:v.roots.some(n=>n.held),focus:target<0?'':focus,edit:target>=0 && edit};
}
