import { KEY, emptyBook, defaults, migrateCounts, capture, cleanedAnchor, prepareAnchors, project, nextBatch, source, signature, usable, block, stripExtracted } from './core.js';
import { clockPrompt, summarize, makeNode, recall, request, bounded } from './model.js';
import { usesReference, identity, readReference, fitReference } from './reference.js';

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
    return {ctx,prefs,tags,preset,tagId,book,id,on};
}
export const runtime={status:'',last:'',busy:false,refresh:()=>{}};
let version=0,job,lookup,scheduled;
const unconfirmed = new Set();

function status(text) {
    runtime.status=text;
    runtime.refresh();
}
export function cancel() {
    version++;
    clearTimeout(scheduled);
    job?.abort();
    lookup?.abort();
}
export function savePrefs() {
    cancel();
    get().saveSettingsDebounced();
}
function changedChat() {
    cancel();
    runtime.last='';
    status('');
}
function stack(ctx) {
    return signature(ctx.chat.map(m=>[source(m),!!m.is_system,m.extra?.type,m.extra?.tool_invocations?.length]));
}

export function currentView(s=state(), keep=s.prefs.keep) {
    const nodes=s.book.nodes.filter(n=>!unconfirmed.has(n.id));
    return project(s.ctx.chat,{...s.book,nodes},keep);
}

export function enable(on) {
    const s=state();
    if(!s.id) return status('请先打开已保存的聊天');
    const {ctx,book,prefs,id}=s;
    ctx.chatMetadata[KEY]=book;
    prefs.chats[id]=on;
    book.enabled=on;
    if(on && ctx.chat.length===1) capture(book,ctx.chat,0,s.tags);
    savePrefs();
    ctx.saveMetadataDebounced();
    runtime.last='';
    status(on?'已启用，将记录新回复':'已暂停，本聊天不再替换历史');
}

export function editLeaf(key,action,text) {
    const s=state(), {ctx,book}=s;
    const row=currentView(s).rows.find(r=>r.key===key);
    const i=row?.end ?? -1;
    if(!s.on || i<0 || !book.leaves[key]) return status('楼层已变化或未启用');
    cancel();
    if(action==='heart') book.leaves[key].heart=!book.leaves[key].heart;
    else if(row.detached || book.leaves[key].extracted) {
        const leaf=book.leaves[key];
        if(!leaf.extracted) leaf.presetText??=leaf.text;
        leaf.text=action==='retry'?(leaf.extracted||leaf.presetText):text;
        leaf.kind=action==='retry'?'预设':'手填';
    } else capture(book,ctx.chat,i,s.tags,text,true);
    ctx.saveMetadataDebounced();
    status(action==='heart'?'已更新，下次合并时生效':'已更新逐楼摘要');
    if(action!=='heart' && book.leaves[key].text) schedule();
}

const cleaning=new Set();
// Leave regex output, widgets, iframes and their event handlers intact. The host
// may already have hidden the note or stripped its delimiters when sanitizing HTML.
function removeVisibleNote(index,tags,note,clean) {
    const root=globalThis.document?.querySelector('#chat .mes[mesid="'+index+'"] .mes_text');
    if(!root || root.querySelector('textarea') || !root.isConnected) return;
    const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    const nodes=[];
    let text='';
    for(let n=walk.nextNode();n;n=walk.nextNode()) {
        if(n.parentElement.closest('script,style,pre,code,iframe,button')) continue;
        nodes.push({n,start:text.length});
        text+=n.data;
    }
    const compact=s=>s.replace(/\s/g,'');
    const visible=compact(text), value=compact(note);
    const tagged='<'+tags.note+'>'+value+'</'+tags.note+'>';
    const needle=visible.includes(tagged)?tagged:value;
    const offset=visible.indexOf(needle);
    if(!needle || offset<0 || offset!==visible.lastIndexOf(needle) || compact(clean).includes(needle)) return;
    // Delete only the matching characters, never an ancestor or sibling element.
    const positions=[];
    for(let i=0;i<text.length;i++) if(!/\s/.test(text[i])) positions.push(i);
    const from=positions[offset],to=positions[offset+needle.length-1]+1;
    for(const {n,start} of nodes) {
        const a=Math.max(0,from-start), b=Math.min(n.length,to-start);
        if(a<b) n.deleteData(a,b-a);
    }
}
// Confirm the original summary on disk before modifying a new reply. Never edit inactive swipes.
export async function cleanReply(s,index) {
    const {ctx,book,tags}=s, msg=ctx.chat[index];
    if(!msg || !s.on || !s.prefs.stripNote || !usable(msg) || msg.is_user) return false;
    const key=source(msg), leaf=book.leaves[key];
    if(leaf?.kind!=='预设' || !leaf.text || leaf.extracted || cleaning.has(msg)) return false;
    const raw=msg.mes, clean=stripExtracted(raw,tags,leaf.text);
    if(clean===null) return false;
    const swipe=msg.swipe_id??0, original=leaf.text;
    const target=source({...msg,mes:clean});
    const active=()=>{
        const now=state();
        return now.id===s.id && now.book===book && now.ctx.chat[index]===msg;
    };
    const intact=text=>active() && msg.mes===text && (msg.swipe_id??0)===swipe &&
        (!msg.swipes || msg.swipes[swipe]===text);
    const replace=(before,after)=>{
        msg.mes=after;
        if(msg.swipes) msg.swipes[swipe]=after;
        if(msg.extra?.display_text===before) msg.extra.display_text=after;
        const info=msg.swipe_info?.[swipe]?.extra;
        if(info?.display_text===before) info.display_text=after;
    };
    cleaning.add(msg);
    try {
        if(!intact(raw)) return false;
        const saved=await readBack(s);
        if(!intact(raw) || !state().on || !state().prefs.stripNote || !usable(msg) ||
           source(msg)!==key || book.leaves[key]!==leaf || leaf.text!==original ||
           saved?.[0]?.chat_metadata?.[KEY]?.leaves?.[key]?.text!==original ||
           saved[index+1]?.mes!==raw || book.leaves[target]) return false;
        book.leaves[target]={...leaf,extracted:original,anchor:cleanedAnchor({...msg,mes:clean},tags)};
        delete book.leaves[key];
        replace(raw,clean);
        let ok=false;
        try {
            const data=await readBack(s);
            const stored=data?.[index+1];
            ok=stored?.mes===clean && (!stored.swipes || stored.swipes[swipe]===clean) &&
                data[0]?.chat_metadata?.[KEY]?.leaves?.[target]?.extracted===original;
        } catch { /* restore below if still current */ }
        if(!ok && intact(clean) && source(msg)===target) {
            book.leaves[key]={...book.leaves[target]};
            delete book.leaves[key].extracted;
            book.leaves[key].anchor=leaf.anchor;
            delete book.leaves[target];
            replace(clean,raw);
            ctx.saveMetadataDebounced();
            status('未确认清理结果，已恢复当前消息，请核对存档');
        }
        if(ok && intact(clean) && source(msg)===target) {
            try {removeVisibleNote(index,tags,original,clean);} catch { /* saved text is authoritative */ }
        }
        return ok;
    } catch {
        if(active()) status('未确认摘要保存，未清理对应回复');
        return false;
    } finally {
        cleaning.delete(msg);
        if(active()) runtime.refresh();
    }
}
const pendingClean=new WeakMap();
function afterResponse(index,newReply=false) {
    const s=state();
    if(!s.on || !Number.isInteger(index)) return;
    if(capture(s.book,s.ctx.chat,index,s.tags)) s.ctx.saveMetadataDebounced();
    const m=s.ctx.chat[index];
    if(m && s.prefs.stripNote) {
        const pending=pendingClean.get(m);
        clearTimeout(pending?.timer);
        pendingClean.delete(m);
        const key=source(m), leaf=s.book.leaves[key];
        const anchor=cleanedAnchor(m,s.tags);
        const same=pending && pending.note===leaf?.text && pending.tag===s.tags.note &&
            pending.anchor?.generation===anchor?.generation && pending.anchor?.body===anchor?.body;
        if((newReply || same) && leaf?.kind==='预设' && leaf.text && !leaf.extracted) {
            // Wait for the render event and any edits from other extensions to settle.
            const timer=setTimeout(()=>{
                pendingClean.delete(m);
                const now=state();
                if(now.id===s.id && now.book===s.book && now.ctx.chat[index]===m && source(m)===key &&
                    now.tags.note===s.tags.note && now.tags.body===s.tags.body) void cleanReply(now,index);
            },500);
            pendingClean.set(m,{timer,anchor,note:leaf.text,tag:s.tags.note});
        }
    }
    runtime.refresh();
    schedule();
}
function schedule() {
    clearTimeout(scheduled);
    scheduled=setTimeout(()=>{
        const s=state();
        if(!s.on || !s.prefs.auto || !s.prefs.profile) return;
        if(cleaning.size || runtime.busy || (s.ctx.streamingProcessor && !s.ctx.streamingProcessor.isFinished && !s.ctx.streamingProcessor.isStopped)) {
            schedule(); return;
        }
        void merge();
    },800);
}

async function readBack(s) {
    // ST's saveChatConditional may swallow a write error. Confirm the saved header before use.
    const {ctx}=s;
    const group=!!ctx.groupId;
    const data=group?{id:ctx.chatId}:{file_name:ctx.chatId,avatar_url:ctx.characters[ctx.characterId].avatar};
    await ctx.saveChat();
    const response=await fetch(group?'/api/chats/group/get':'/api/chats/get',{
        method:'POST',headers:ctx.getRequestHeaders(),body:JSON.stringify(data),signal:AbortSignal.timeout(15000),
    });
    if(!response.ok) return false;
    return response.json();
}
async function verify(s,node) {
    const saved=(await readBack(s))?.[0]?.chat_metadata?.[KEY];
    return saved?.nodes?.some(n=>n.id===node.id && n.text===node.text);
}

export function outputLimit(context,input) {
    return Math.max(0,Math.min(60000,Math.floor(context-input-128)));
}
export async function merge(level=null) {
    if(runtime.busy) return;
    if(cleaning.size) return status('正在保存摘要，请稍后再合并');
    const s=state(), {ctx,prefs,book}=s;
    if(!s.on) return status('请先启用当前聊天');
    if(!prefs.profile) return status('请先在设置中选择总结连接');
    if(ctx.streamingProcessor && !ctx.streamingProcessor.isStopped && !ctx.streamingProcessor.isFinished)
        return status('请等正文生成结束');
    const epoch=version, stamp=stack(ctx), profile=prefs.profile, include=usesReference(s);
    const person=include?identity(ctx):null;
    const valid=()=>version===epoch && state().id===s.id && state().on && prefs.profile===profile &&
        get().chatMetadata[KEY]===book && stack(get())===stamp &&
        (!include || (usesReference(state()) && identity(get())===person));
    const preamble=prefs.preamble.trim();
    const warnings=new Set();
    runtime.busy=true;
    let done=0;
    status('正在检查待归档的回合…');
    try {
        const counts=new Map();
        const count=async text=>{
            if(!counts.has(text)) {
                const n=await ctx.getTokenCountAsync(text);
                if(!Number.isFinite(n)||n<=0) throw Error('酒馆暂时无法估算 Token');
                counts.set(text,n);
            }
            return counts.get(text);
        };
        while(valid()) {
            const view=currentView(s);
            let batch=await nextBatch(view,ctx.chat,prefs,count,level);
            if(!valid()) break;
            if(!batch) {
                if(done || level!==null) status(done?'完成 '+done+' 次合并':'暂无可合并的连续记录，请检查近期保留和缺失摘要');
                else if(runtime.status.startsWith('正在')) status('');
                break;
            }
            let spec=summarize(batch,view.rows,ctx.chat,prefs);
            // Leave room for the model's output. The profile may use a different context window.
            const estimate=async()=>count((preamble?preamble+'\n':'')+spec.system+'\n'+JSON.stringify(spec.data));
            const budget=Number(ctx.mainApi==='openai'?ctx.chatCompletionSettings?.openai_max_context:ctx.maxContext)||8192;
            let input=await estimate();
            while(outputLimit(budget,input)<Math.min(60000,Math.max(512,Math.ceil(input*0.75)))) {
                if(batch.length<=(batch[0].level?2:1)) throw Error('材料超出当前酒馆窗口估算，已保留原记录');
                batch=batch.slice(0,-1);
                spec=summarize(batch,view.rows,ctx.chat,prefs);
                input=await estimate();
            }
            if(!valid()) break;
            if(include){
                const refs=await bounded(new AbortController(),15000,()=>readReference(ctx,spec.inputs))
                    .catch(()=>({parts:[],warnings:['设定读取失败，已只用剧情']}));
                if(!valid())break;
                const space=budget-128-Math.min(60000,Math.max(512,Math.ceil(input*0.75)));
                const fitted=await fitReference(spec,refs,t=>count((preamble?preamble+'\n':'')+t),space);
                for(const w of fitted.warnings)warnings.add(w);
                spec=fitted.spec;
                input=await estimate();
                if(!valid())break;
            }
            const maxOut=outputLimit(budget,input);
            status('正在合并 #'+batch[0].start+'–'+batch.at(-1).end+' → L'+(batch[0].level+1));
            job=new AbortController();
            const raw=await bounded(job,600000,signal=>request(ctx,profile,spec.system,spec.data,maxOut,signal,preamble));
            if(!valid()) break;
            const node=makeNode(batch,spec.inputs,raw);
            if(book.nodes.some(n=>n.id===node.id)) throw Error('这批来源已合并，请刷新后核对');
            unconfirmed.add(node.id);
            book.nodes.push(node);
            let saved=false;
            try { saved=await verify(s,node); } catch { /* fail open */ }
            if(!saved) book.nodes=book.nodes.filter(n=>n!==node);
            unconfirmed.delete(node.id);
            if(!saved) throw Error('未能确认保存，仍使用原记录，请检查酒馆连接');
            if(!valid()) break;
            done++;
            status(['完成 '+done+' 次合并',...warnings].join(' · '));
            if(level!==null) break;
        }
    } catch(e) {
        if(version===epoch) status(e instanceof Error ? e.message : '合并未完成，保留原记录');
    } finally {
        job=null;
        runtime.busy=false;
        if(runtime.status.startsWith('正在')) runtime.status='来源已变化，合并已停止';
        runtime.refresh();
    }
}

const narrator=text=>({name:'旁白',is_user:false,is_system:false,mes:text,extra:{type:'narrator'}});
export function indices(chat,core,type) {
    const positions=new Map();
    const visible=chat.map((m,i)=>({m,i})).filter(({m})=>!m.is_system);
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
    const epoch=version, stamp=stack(ctx);
    const keep=Math.max(prefs.keep,type==='swipe'?prefs.keep+1:1);
    const view=currentView(s,keep);
    const archives=replacements(view.roots,indices(ctx.chat,core,type));
    const extras=[];
    const clock=clockPrompt(prefs,tags);
    if(clock && type!=='continue') extras.push(clock);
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
            lookup?.abort();
            const current=lookup=new AbortController();
            try {
                const result=await bounded(current,prefs.timeout*1000,signal=>recall(rows,query,recent,ctx.chat,prefs,
                    (prompt,data)=>request(ctx,prefs.judge,prompt,data,1024,signal)));
                if(lookup!==current || epoch!==version || state().id!==s.id || stack(get())!==stamp) return;
                runtime.last=result.log;
                if(result.text) extras.unshift('【相关往事，仅供参考，无需复述】\n'+result.text);
            } catch(e) {
                if(current!==lookup || epoch!==version || state().id!==s.id) return;
                runtime.last='跳过召回 · '+e.message;
            } finally { if(current===lookup) lookup=null; }
        }
    }
    if(epoch!==version || state().id!==s.id || stack(get())!==stamp) return;
    // All substitutions occur on this generation's copy, leaving chat and global prompt slots alone.
    const out=core.slice();
    for(const a of archives.reverse()) {
        if(a.level) out.splice(a.offset,a.end-a.start+1,narrator('【前情】\n'+a.text));
        else {
            // Keep actual user turns for non-echoing presets until L1 has summarized them.
            const offset=prefs.users?a.offset+a.end-a.start:a.offset;
            out.splice(offset,prefs.users?1:a.end-a.start+1,narrator('【逐楼摘要】\n'+a.text));
        }
    }
    if(extras.length) out.splice(Math.max(0,out.length-1),0,narrator(extras.join('\n\n')));
    core.splice(0,core.length,...out);
    runtime.refresh();
}

function blockForRecent(m,tags) {
    return block(m.mes,tags.body,true).text||'';
}

export function bind() {
    const {eventSource:bus,eventTypes:ev}=get();
    const on=(name,fn)=>{ if(ev[name]) bus.on(ev[name],fn); };
    on('CHAT_CHANGED',changedChat);
    on('GENERATION_STOPPED',()=>lookup?.abort());
    on('MESSAGE_RECEIVED',i=>afterResponse(Number(i),true));
    on('CHARACTER_MESSAGE_RENDERED',i=>{
        if(pendingClean.has(get().chat[Number(i)])) afterResponse(Number(i));
    });
    for(const name of ['MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPE_DELETED']) on(name,i=>{
        cancel();
        afterResponse(Number(i?.messageId??i));
    });
    for(const name of ['MESSAGE_DELETED','MESSAGE_SENT']) on(name,()=>{cancel();runtime.refresh();});
    on('GENERATION_ENDED',()=>{if(state().on) schedule();});
    for(const name of ['PRESET_CHANGED','OAI_PRESET_CHANGED_AFTER']) on(name,()=>runtime.refresh());
    globalThis.gufaBeforeGeneration=intercept;
}
