// 当前聊天、设置、可见楼层和任务生命周期，集中处理切换聊天时的失效与取消。
import { KEY, emptyBook, defaults, migrateCounts, capture, prepareAnchors, project, source, signature } from '../features/core.js';
import { applyVisibility } from './visibility.js';
import { startOf } from '../features/history.js';

export const get=()=>SillyTavern.getContext();
const prepared=new WeakSet();
export function state(ctx=get()) {
    const prefs=ctx.extensionSettings[KEY]??=defaults();
    migrateCounts(prefs);
    prefs.reserve??=3;
    prefs.stripNote??=false;
    prefs.refs??={};
    prefs.preamble??='';
    const preset=ctx.getPresetManager?.()?.getSelectedPresetName?.() || '通用';
    const tagId=signature([ctx.mainApi,preset]);
    const tags=prefs.tags[tagId] || {note:'meow_FM',body:'content'};
    const id=ctx.chatId && signature([ctx.groupId??ctx.characters[ctx.characterId]?.avatar,ctx.chatId]);
    const stored=ctx.chatMetadata?.[KEY];
    const book=stored && Array.isArray(stored.nodes) && stored.leaves && typeof stored.leaves==='object' ? stored : emptyBook();
    const on=!!(id && prefs.chats[id] && book.enabled);
    if(on && ctx.chat.length && !prepared.has(book)) {
        prepareAnchors(book,ctx.chat);
        prepared.add(book);
    }
    return {ctx,prefs,tags,preset,tagId,rule:prefs.rules?.[tagId],book,id,on};
}
export const runtime={status:'',last:'',busy:false,refresh:()=>{},recount:()=>{}};
export const tasks={version:0,job:null,lookup:null,scheduled:null};
export const cleaning=new Set();
export const unconfirmed = new Set();

export function status(text) {
    runtime.status=text;
    runtime.refresh();
}
export function cancel() {
    tasks.version++;
    clearTimeout(tasks.scheduled);
    tasks.job?.abort();
    tasks.lookup?.abort();
}
export function savePrefs() {
    cancel();
    get().saveSettingsDebounced();
}
export function changedChat() {
    cancel();
    runtime.last='';
    syncVisibility();
    status('');
}
export function stack(ctx) {
    return signature(ctx.chat.map(m=>[source(m),!!m.is_system,m.extra?.type,m.extra?.tool_invocations?.length]));
}

export function currentView(s=state(), keep=s.prefs.keep) {
    const nodes=s.book.nodes.filter(n=>!unconfirmed.has(n.id));
    return project(s.ctx.chat,{...s.book,nodes},keep);
}

export function syncVisibility(s=state(),keep=s.prefs.keep) {
    if(!s.id || !s.ctx.chat.length) return [];
    const plan=s.on?currentView(s,keep).roots.map(n=>({start:startOf(n,s.prefs.users),end:n.end})):[];
    const changed=applyVisibility(s.ctx,plan);
    if(changed.length) s.ctx.saveMetadataDebounced?.();
    return changed;
}

export function enable(on) {
    const s=state();
    if(!s.id) return status('请先打开已保存的聊天');
    const {ctx,book,prefs,id}=s;
    ctx.chatMetadata[KEY]=book;
    prefs.chats[id]=on;
    book.enabled=on;
    if(on && ctx.chat.length===1) capture(book,ctx.chat,0,s.tags,undefined,false,s);
    savePrefs();
    syncVisibility(state());
    ctx.saveMetadataDebounced();
    runtime.last='';
    status(on?'已启用，将记录新回复':'已暂停，本聊天不再替换历史');
    runtime.recount();
}
