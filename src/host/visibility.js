// 同步酒馆的原生隐藏标记，为生成与预览还原消息位置。
import { managed, marked } from '../features/ownership.js';

// Mirror ST's hideChatMessageRange switch and DOM update, but batch every
// range into one chat save. Never adopt an already hidden message.
export function applyVisibility(ctx,plan) {
    const target=new Set(), changed=[];
    for(const {start,end} of plan) for(let i=start;i<=end;i++) target.add(i);
    for(const [i,m] of ctx.chat.entries()) {
        const hide=target.has(i);
        if(marked(m) && (!hide || m.extra?.bbs_hidden)) {
            if(managed(m)) {
                if(m.sjcs_hidden===2) delete m.is_system;
                else m.is_system=false;
            }
            delete m.sjcs_hidden;
            changed.push(i);
        } else if(hide && !m.is_system && !m.extra?.bbs_hidden) {
            m.sjcs_hidden=m.is_system===undefined?2:1;
            m.is_system=true;
            changed.push(i);
        }
    }
    if(changed.length && typeof document!=='undefined') {
        const updated=new Set(changed);
        for(const el of document.querySelectorAll('#chat > .mes[mesid]')) {
            const i=Number(el.getAttribute('mesid'));
            if(updated.has(i)) el.setAttribute('is_system',String(!!ctx.chat[i].is_system));
        }
        ctx.swipe?.refresh?.();
    }
    return changed;
}

// ST filters is_system before either interceptor runs. Give managed floors
// temporary, empty positions before their next visible neighbour. Neither
// the originals nor these placeholders are ever copied to outgoing history.
export function stageHistory(chat,items,slots,{preview=false}={}) {
    const before=new Map(), virtual=new Set();
    let pending=[];
    for(const [i,m] of chat.entries()) {
        const item=slots.get(i);
        if(item && pending.length) {
            before.set(item,pending);
            pending=[];
        } else if(!item && managed(m)) {
            const entry={identifier:'sjcs-'+i};
            pending.push([i,entry]);
        } else if(preview && !item && !m.is_system) {
            // A cropped or ambiguous visible turn is not a position to cross
            // in the inspector. Actual generation is staged before trimming.
            pending=[];
        }
    }
    if(!before.size) return {items,slots,virtual};
    const all=new Map(slots), list=[];
    for(const item of items) {
        for(const [i,entry] of before.get(item)??[]) {
            all.set(i,entry);
            virtual.add(entry);
            list.push(entry);
        }
        list.push(item);
    }
    return {items:list,slots:all,virtual};
}
