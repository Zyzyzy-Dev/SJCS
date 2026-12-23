// 生成前定位可替换的历史，按楼层注入前情、时间戳提示和可选的决策召回结果。
import { request, bounded } from './requests.js';
import { usable, block } from '../features/core.js';
import { stageHistory } from './visibility.js';
import { historyPlan } from '../features/history.js';
import { clockPrompt, recall } from '../features/model.js';
import { get, state, runtime, tasks, stack, currentView } from './session.js';

const narrator=text=>({name:'旁白',is_user:false,is_system:false,mes:text,extra:{type:'narrator'}});
export function indices(chat,core,type) {
    const positions=new Map();
    const tools=core.some(m=>m.is_system && Array.isArray(m.extra?.tool_invocations));
    const visible=chat.map((m,i)=>({m,i})).filter(({m})=>!m.is_system || (tools && Array.isArray(m.extra?.tool_invocations)));
    if(type==='swipe') visible.pop();
    for(const [j,item] of core.entries()) {
        const v=visible[item.index];
        if(!v || item.name!==v.m.name || item.send_date!==v.m.send_date || !!item.is_user!==!!v.m.is_user) continue;
        if(positions.has(v.i)) return new Map();
        positions.set(v.i,j);
    }
    return positions;
}
export function replacements(archives,pos) {
    const valid=[];
    function visit(n) {
        const start=pos.get(n.start);
        let intact=start!==undefined;
        for(let i=n.start;intact && i<=n.end;i++) intact=pos.get(i)===start+i-n.start;
        if(intact) valid.push({...n,offset:start});
        else if(n.level) n.parts.forEach(visit);
    }
    archives.forEach(visit);
    return valid.sort((a,b)=>a.offset-b.offset);
}

export async function intercept(core,contextSize,abort,type) {
    const s=state(), {prefs,ctx,tags}=s;
    if(!s.on || !core.length || ![undefined,'','normal','regenerate','swipe','continue','append','appendFinal'].includes(type)) return;
    const epoch=tasks.version, stamp=stack(ctx);
    const keep=Math.max(prefs.keep,type==='swipe'?prefs.keep+1:1);
    const view=currentView(s,keep);
    const visible=indices(ctx.chat,core,type);
    const slots=new Map([...visible].map(([floor,j])=>[floor,core[j]]));
    const staged=stageHistory(ctx.chat,core,slots);
    const offsets=new Map(staged.items.map((m,i)=>[m,i]));
    const positions=new Map([...staged.slots].map(([floor,m])=>[floor,offsets.get(m)]));
    const archives=replacements(view.roots,positions);
    const extras=[];
    // A continuation belongs to an existing reply. Do not ask for a second pair.
    if(type!=='continue') extras.push(clockPrompt(tags));
    runtime.last='';
    if(prefs.recall) {
        const rows=view.covered.filter(r=>archives.some(a=>a.level && a.start<=r.start && a.end>=r.end));
        const lastUser=ctx.chat.findLastIndex(m=>m.is_user && usable(m));
        let firstUser=lastUser;
        while(firstUser>0 && ctx.chat[firstUser-1].is_user && usable(ctx.chat[firstUser-1])) firstUser--;
        const query=lastUser<0?'':ctx.chat.slice(firstUser,lastUser+1).map(m=>m.mes).join('\n');
        const recent=view.rows.filter(r=>r.end<lastUser && !view.covered.includes(r)).slice(-2).map(r=>r.text||blockForRecent(ctx.chat[r.end],tags)).filter(Boolean);
        if(!prefs.judge) runtime.last='未选择决策连接';
        else if(!rows.length || !query || rows.some(r=>r.end>=lastUser)) runtime.last='没有合适的旧记忆或本轮发言';
        else {
            tasks.lookup?.abort();
            const current=tasks.lookup=new AbortController();
            try {
                const result=await bounded(current,prefs.timeout*1000,signal=>recall(rows,query,recent,ctx.chat,prefs,
                    (prompt,data)=>request(ctx,prefs.judge,prompt,data,1024,signal)));
                if(tasks.lookup!==current || epoch!==tasks.version || state().id!==s.id || stack(get())!==stamp) return;
                runtime.last=result.log;
                if(result.text) extras.unshift('【相关往事，仅供参考，无需复述】\n'+result.text);
            } catch(e) {
                if(current!==tasks.lookup || epoch!==tasks.version || state().id!==s.id) return;
                runtime.last='跳过召回 · '+e.message;
            } finally { if(current===tasks.lookup) tasks.lookup=null; }
        }
    }
    if(epoch!==tasks.version || state().id!==s.id || stack(get())!==stamp) return;
    // All substitutions occur on this generation's copy, leaving chat and global prompt slots alone.
    const out=staged.items.slice();
    const latest=view.rows.at(type==='swipe'?-2:-1);
    for(const {start,end,text} of historyPlan(archives,prefs.users,positions,latest).reverse())
        out.splice(positions.get(start),end-start+1,narrator(text));
    if(extras.length) out.splice(Math.max(0,out.length-1),0,narrator(extras.join('\n\n')));
    core.splice(0,core.length,...out.filter(m=>!staged.virtual.has(m)));
    runtime.refresh();
}

function blockForRecent(m,tags) {
    return block(m.mes,tags.body,true).text||'';
}
