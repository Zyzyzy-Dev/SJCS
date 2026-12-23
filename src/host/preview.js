// 对接酒馆聊天补全预览，更新临时历史和令牌计数。
import { state, get, currentView, runtime } from './session.js';
import { replacements } from './generation.js';
import { historyPlan } from '../features/history.js';
import { stageHistory } from './visibility.js';

// ST skips extension interceptors during the prompt manager's dry run. Work
// only with its temporary history objects, never with the stored chat itself.
export function previewSlots(chat,items) {
    const visible=[],slots=[];
    for(const [floor,m] of chat.entries()) {
        if(m.is_system || m.extra?.[Symbol.for('ignore')]) continue;
        visible.push({floor,role:m.extra?.type==='narrator'?'system':m.is_user?'user':'assistant',text:m.mes});
    }
    for(const m of items) {
        if(m.tool_calls || m.role==='tool') return new Map();
        if(/^chatHistory-\d+$/.test(m.identifier)) slots.push(m);
    }
    const first=Number(slots[0]?.identifier.slice(12));
    if(!first || slots.some((m,i)=>m.identifier!=='chatHistory-'+(first+i))) return new Map();
    // A cropped history can start above 1. Never put omitted turns back.
    if(first>1) {
        if(first-1+slots.length!==visible.length) return new Map();
        visible.splice(0,first-1);
    }
    // In-chat prompt injections also receive chatHistory identifiers. Align
    // in both directions and leave ambiguous messages and injections intact.
    const left=[],right=[];
    for(const step of [1,-1]) {
        let j=step===1?0:slots.length-1;
        for(let i=step===1?0:visible.length-1;i>=0 && i<visible.length;i+=step) {
            while(slots[j] && slots[j].role!==visible[i].role) j+=step;
            if(!slots[j]) return new Map();
            (step===1?left:right)[i]=j;
            j+=step;
        }
    }
    const result=new Map();
    for(const [i,v] of visible.entries()) {
        if(left[i]===right[i]) result.set(v.floor,slots[left[i]]);
        else {
            const matches=slots.slice(left[i],right[i]+1).filter(m=>m.role===v.role && m.content===v.text);
            if(matches.length===1) result.set(v.floor,matches[0]);
        }
    }
    return new Set(result.values()).size===result.size?result:new Map();
}

export async function updatePreview(event,api) {
    if(event?.dryRun!==true || !Array.isArray(event.chat)) return;
    const s=state();
    if(!s.on || s.ctx.mainApi!=='openai') return;
    const manager=api.promptManager, all=manager?.messages;
    const history=all?.getItemByIdentifier?.('chatHistory'), items=history?.getCollection?.();
    if(!items?.length || !api.Message?.createAsync || !manager.populateTokenCounts) return;
    const staged=stageHistory(s.ctx.chat,items,previewSlots(s.ctx.chat,items),{preview:true});
    const {slots}=staged;
    const positions=new Map([...slots.keys()].map(i=>[i,i]));
    const view=currentView(s);
    const offsets=new Map(staged.items.map((item,i)=>[item,i]));
    const actual=new Map([...slots].map(([floor,item])=>[floor,offsets.get(item)]));
    const plan=historyPlan(replacements(view.roots,positions),s.prefs.users,actual,view.rows.at(-1));
    if(!plan.length) return;
    // Verify the inspector belongs to this dry-run event. Don't replace
    // similarly worded examples, world info, or another plugin's prompt.
    const flat=all.flatten().filter(m=>m.content || m.tool_calls);
    const before=history.getChat();
    const offset=flat.indexOf(items.find(m=>m.content || m.tool_calls));
    const matches=()=>offset>=0 && flat.length===event.chat.length && before.every((m,i)=>{
        const other=event.chat[offset+i];
        return other?.role===m.role && other.content===m.content;
    });
    if(!matches()) return;
    const replace=new Map();
    for(const {start,end,text} of plan) {
        const first=slots.get(start);
        const message=await api.Message.createAsync('system',text,first.identifier);
        replace.set(first,message);
        for(let i=start+1;i<=end;i++) replace.set(slots.get(i),null);
    }
    const now=state();
    if(!now.on || now.id!==s.id || now.book!==s.book || manager.messages!==all || !matches()) return;
    const after=staged.items.map(m=>replace.has(m)?replace.get(m):m).filter(m=>m && !staged.virtual.has(m));
    items.splice(0,items.length,...after);
    event.chat.splice(offset,before.length,...history.getChat());
    manager.populateTokenCounts(all);
}

export function bindPreview() {
    const {eventSource,eventTypes}=get();
    if(!eventTypes.CHAT_COMPLETION_PROMPT_READY) return;
    const native=import('/scripts/openai.js').catch(()=>null);
    eventSource.on(eventTypes.CHAT_COMPLETION_PROMPT_READY,async event=>{
        if(event?.dryRun!==true) return;
        const api=await native;
        if(api) {
            try {await updatePreview(event,api);}
            catch {console.warn('[拾笺] 当前酒馆的历史预览无法同步，实际发送仍使用独立的替换流程。');}
        }
    });
    runtime.recount=()=>native.then(api=>{
        if(get().mainApi==='openai') api?.promptManager?.renderDebounced?.();
    });
}
