import { KEY, emptyBook, defaults, migrateCounts, capture, prepareAnchors, project, nextBatch, source, generation, signature, usable, block, stripExtracted, preserveLeaf, removeArchive, clearHold, clockOf } from './core.js';
import { selectFields } from './fields.js';
import { applyVisibility, stageHistory } from './visibility.js';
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
    return {ctx,prefs,tags,preset,tagId,rule:prefs.rules?.[tagId],book,id,on};
}
export const runtime={status:'',last:'',busy:false,refresh:()=>{},recount:()=>{}};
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
    syncVisibility();
    status('');
}
function stack(ctx) {
    return signature(ctx.chat.map(m=>[source(m),!!m.is_system,m.extra?.type,m.extra?.tool_invocations?.length]));
}

export function currentView(s=state(), keep=s.prefs.keep) {
    const nodes=s.book.nodes.filter(n=>!unconfirmed.has(n.id));
    return project(s.ctx.chat,{...s.book,nodes},keep);
}

export function syncVisibility(s=state(),keep=s.prefs.keep) {
    if(!s.id || !s.ctx.chat.length) return [];
    const plan=s.on?historyPlan(currentView(s,keep).roots,s.prefs.users):[];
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

export function editLeaf(key,action,text) {
    const s=state(), {ctx,book}=s;
    const row=currentView(s).rows.find(r=>r.key===key);
    const i=row?.end ?? -1;
    if(!s.on || i<0 || !book.leaves[key]) return status('楼层已变化或未启用');
    cancel();
    const leaf=book.leaves[key];
    const wasEmpty=!leaf.text;
    if(action==='heart') leaf.heart=!leaf.heart;
    else if(leaf.text) {
        preserveLeaf(book,key,row);
        if(action==='retry') {
            const original=leaf.extracted||leaf.presetText;
            if(!original) return status('没有可恢复的提取值');
            leaf.text=original;
            leaf.kind='预设';
        } else {
            leaf.text=text;
            leaf.kind='手填';
        }
        delete leaf.review;
    } else capture(book,ctx.chat,i,s.tags,text,true,s);
    if(wasEmpty) syncVisibility(s);
    ctx.saveMetadataDebounced();
    status(action==='heart'?'已更新，下次合并时生效':'已更新逐楼摘要');
    if(action!=='heart') runtime.recount();
    if(wasEmpty && action!=='heart' && book.leaves[key].text) schedule();
}

const cleaning=new Set();
// Read a sample on demand. An already filtered L0 is not a substitute for its
// source format, and the player may have independently edited the visible reply.
export function sampleFor(s,key) {
    if(!s.on) return;
    const rows=currentView(s).rows;
    for(let i=rows.length-1;i>=0;i--) {
        const r=rows[i], l=r.leaf;
        if(key && r.key!==key) continue;
        if(!l?.text || l.kind!=='预设' || l.tags?.note!==s.tags.note || (l.preset && l.preset!==s.tagId)) continue;
        if(!key && !l.preset) continue;
        const raw=l.filtered ? (!r.detached && block(s.ctx.chat[r.end].mes,s.tags.note).text) : l.text;
        if(!raw || (!key && s.rule?.shape && !l.review && selectFields(raw,s.rule).mismatch)) continue;
        return {raw,key:r.key,end:r.end,text:l.text,review:!!l.review};
    }
}

export function saveRule(previous,rule,sample,apply) {
    const s=state();
    if(s.tagId!==previous.tagId || s.tags.note!==previous.tags.note || previous.id!==s.id ||
        s.rule!==previous.rule) throw Error('预设或设置已变化，请重新打开提取范围');
    if(apply && (rule?.waiting || !sample)) throw Error('请先选择实际摘要');
    if(sample && (apply || sample.review)) {
        const fresh=sampleFor(s,sample.key);
        if(cleaning.size || s.book!==previous.book || !fresh || fresh.end!==sample.end ||
           fresh.raw!==sample.raw || fresh.text!==sample.text) throw Error('这一楼正在保存或已变化，请重新选择');
        const leaf=s.book.leaves[sample.key];
        if(apply) {
            const result=selectFields(fresh.raw,rule);
            if(result.mismatch) throw Error('所选内容无效，请核对这一楼');
            const row=currentView(s).rows.find(r=>r.key===sample.key);
            preserveLeaf(s.book,sample.key,row);
            const msg=s.ctx.chat[row.end];
            const clock=clockOf(msg.mes,result.text);
            // Keep the independent story clock, even if the player removed
            // that tag after extraction. Drop a deselected inline time field.
            if(!leaf.time || leaf.time===clockOf('',fresh.raw).time || clock.time)
                Object.assign(leaf,clock);
            leaf.text=result.text;
            if(rule) leaf.filtered=true;
            else delete leaf.filtered;
            // Applying to a legacy record replaces its text, including its old backup.
            if(leaf.extracted) leaf.stripped=true;
            delete leaf.extracted;
            delete leaf.presetText;
            leaf.preset=s.tagId;
        }
        delete leaf.review;
        s.ctx.saveMetadataDebounced();
    }
    const rules=s.prefs.rules??={};
    if(rule) rules[s.tagId]=rule;
    else delete rules[s.tagId];
    savePrefs();
    status(rule?.waiting?'下一条将完整提取，收到后可重新选择':apply?'已应用到第 '+sample.end+' 楼和新摘要':'已保存，从下一条摘要生效');
    if(apply) runtime.recount();
}

export async function deleteSummary(id,expected) {
    const s=state(), {ctx,book}=s;
    const previous={nodes:book.nodes,holds:book.holds};
    if(runtime.busy || cleaning.size) return status('正在保存或合并，请稍后再删除');
    if(!s.on || book!==expected || !removeArchive(book,currentView(s),id))
        return status('总结已变化，请刷新后核对');
    cancel();
    runtime.busy=true;
    status('正在保存删除结果…');
    try {
        const stored=(await readBack(s))?.[0]?.chat_metadata?.[KEY];
        if(!Array.isArray(stored?.nodes) || stored.nodes.some(n=>n.id===id) ||
           signature(stored.holds??[])!==signature(book.holds??[])) throw Error();
        if(state().book===book) status('总结已删除，已释放的记录可手动合并');
    } catch {
        if(state().book===book) {
            book.nodes=previous.nodes;
            if(previous.holds) book.holds=previous.holds;
            else delete book.holds;
            ctx.saveMetadataDebounced();
            status('未能确认删除，已在本地恢复原总结，请检查酒馆连接');
        }
    } finally {
        runtime.busy=false;
        if(state().book===book) syncVisibility();
        runtime.refresh();
        runtime.recount();
    }
}

// MESSAGE_RECEIVED is awaited before ST's final render. Finish the transaction
// here, before other renderers attach their widgets to CHARACTER_MESSAGE_RENDERED.
export async function cleanReply(s,index,type='normal') {
    const {ctx,book,tags}=s, msg=ctx.chat[index];
    if(!msg || !s.on || !s.prefs.stripNote || !usable(msg) || msg.is_user || cleaning.has(msg)) return false;
    const key=currentView(s).rows.find(r=>r.end===index)?.key, leaf=book.leaves[key];
    if(leaf?.kind!=='预设' || !leaf.text || leaf.extracted || leaf.stripped) return false;
    const original=leaf.text, raw=msg.mes, note=block(raw,tags.note).text;
    if(!note || (leaf.filtered ? (!s.rule || selectFields(note,s.rule).text!==original) : note!==original)) return false;
    const clean=stripExtracted(raw,tags,note);
    if(clean===null) return false;
    const swipe=msg.swipe_id??0, previous=msg.swipes?.[swipe], versionId=generation(msg);
    // A non-streaming swipe has no text yet, and a continuation still has the old text.
    const appending=['continue','append','appendFinal'].includes(type);
    if(previous!=null && previous!==raw && !appending) return false;
    const active=()=> {
        const now=state();
        return now.id===s.id && now.book===book && now.ctx.chat[index]===msg &&
            generation(msg)===versionId && book.leaves[key]===leaf;
    };
    const intact=text=>active() && msg.mes===text &&
        (!msg.swipes || msg.swipes[swipe]===text || (text===raw && msg.swipes[swipe]===previous));
    const replace=(before,after)=>{
        msg.mes=after;
        if(msg.swipes) msg.swipes[swipe]=after;
        if(msg.extra?.display_text===before) msg.extra.display_text=after;
        const info=msg.swipe_info?.[swipe]?.extra;
        if(info?.display_text===before) info.display_text=after;
    };
    cleaning.add(msg);
    try {
        const saved=await readBack(s);
        if(!intact(raw) || !state().on || !state().prefs.stripNote || !usable(msg) ||
            leaf.text!==original || leaf.kind!=='预设') return false;
        if(saved?.[0]?.chat_metadata?.[KEY]?.leaves?.[key]?.text!==original ||
            saved[index+1]?.mes!==raw) {
            status('未确认摘要保存，已保留原回复');
            return false;
        }
        // Keep the original leaf and its key: prose edits must not break L1+.
        leaf.stripped=true;
        replace(raw,clean);
        let ok=false;
        try {
            const data=await readBack(s);
            const stored=data?.[index+1];
            ok=stored?.mes===clean && (!stored.swipes || stored.swipes[swipe]===clean) &&
                data[0]?.chat_metadata?.[KEY]?.leaves?.[key]?.stripped===true &&
                data[0]?.chat_metadata?.[KEY]?.leaves?.[key]?.text===original;
        } catch { /* restore below if still current */ }
        if(!ok && intact(clean)) {
            delete leaf.stripped;
            replace(clean,raw);
            ctx.saveMetadataDebounced();
            status('未确认清理结果，已恢复当前消息，请核对存档');
        }
        if(ok && intact(clean) && ctx.streamingProcessor) {
            // Streaming has already displayed the last chunk. Use ST's own
            // Markdown/regex pipeline once, before the render event, even for
            // notes containing HTML, Markdown or text repeated in the body.
            try {ctx.updateMessageBlock?.(index,msg);} catch {status('摘要已移除，显示未刷新，请重载聊天');}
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
async function afterResponse(index,newReply=false,type) {
    const s=state();
    if(!s.on || !Number.isInteger(index)) return;
    const captured=capture(s.book,s.ctx.chat,index,s.tags,undefined,false,s);
    syncVisibility(s);
    if(captured) s.ctx.saveMetadataDebounced();
    if(newReply && s.prefs.stripNote && type!=='first_message') {
        await cleanReply(s,index,type);
    }
    if(captured && s.rule && currentView(s).rows.find(r=>r.end===index)?.leaf?.review && state().book===s.book)
        status('第 '+index+' 楼已完整提取，请核对提取范围');
    else runtime.refresh();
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
    return saved?.nodes?.some(n=>n.id===node.id && n.text===node.text) &&
        signature(saved.holds??[])===signature(s.book.holds??[]);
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
                if(batch.some(n=>n.held)) throw Error('待重新合并的整组材料超出窗口，请调大总结上下文');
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
            const holds=book.holds;
            book.nodes.push(node);
            if(batch.some(n=>n.held)) clearHold(book,batch,node);
            let saved=false;
            try { saved=await verify(s,node); } catch { /* fail open */ }
            if(!saved) {
                book.nodes=book.nodes.filter(n=>n!==node);
                book.holds=holds;
            }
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
        if(done && state().book===book) syncVisibility();
        runtime.refresh();
        if(done) runtime.recount();
    }
}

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

// Both the native history inspector and generation use the same floor ranges.
// Reserve is a merge threshold only. L0 outside the raw window applies immediately.
export function historyPlan(archives,users) {
    return archives.map(a=>({
        start:!a.level && users?a.end:a.start,
        end:a.end,
        text:(a.level?'【前情】\n':'【逐楼摘要】\n')+a.text,
    }));
}

export async function intercept(core,contextSize,abort,type) {
    const s=state(), {prefs,ctx,tags}=s;
    if(!s.on || !core.length || ![undefined,'','normal','regenerate','swipe','continue','append','appendFinal'].includes(type)) return;
    const epoch=version, stamp=stack(ctx);
    const keep=Math.max(prefs.keep,type==='swipe'?prefs.keep+1:1);
    const view=currentView(s,keep);
    const visible=indices(ctx.chat,core,type);
    const slots=new Map([...visible].map(([floor,j])=>[floor,core[j]]));
    const staged=stageHistory(ctx.chat,core,slots);
    const offsets=new Map(staged.items.map((m,i)=>[m,i]));
    const positions=new Map([...staged.slots].map(([floor,m])=>[floor,offsets.get(m)]));
    const archives=replacements(view.roots,positions);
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
    const out=staged.items.slice();
    for(const {start,end,text} of historyPlan(archives,prefs.users).reverse())
        out.splice(positions.get(start),end-start+1,narrator(text));
    if(extras.length) out.splice(Math.max(0,out.length-1),0,narrator(extras.join('\n\n')));
    core.splice(0,core.length,...out.filter(m=>!staged.virtual.has(m)));
    runtime.refresh();
}

function blockForRecent(m,tags) {
    return block(m.mes,tags.body,true).text||'';
}

export function installClockRegex(ctx=get()) {
    const prefs=ctx.extensionSettings[KEY]??=defaults();
    if(prefs.clockRegexInstalled) return;
    const scripts=ctx.extensionSettings.regex??=[];
    if(!Array.isArray(scripts)) return;
    const id='79086a9a-2b39-42c4-b29a-51f179f1df2a';
    const scriptName='拾笺 · 隐藏故事时间戳';
    const findRegex=/<(story_time|story_start|story_end)\s*>[^<>]*<\/\1\s*>/gi.toString();
    if(!scripts.some(r=>r?.id===id || r?.scriptName===scriptName ||
        (r?.findRegex===findRegex && r.markdownOnly && r.placement?.includes(2) && r.replaceString===''))) {
        scripts.push({id,scriptName,findRegex,replaceString:'',trimStrings:[],placement:[2],
            disabled:false,markdownOnly:true,promptOnly:false,runOnEdit:true,substituteRegex:0,
            minDepth:null,maxDepth:null});
    }
    prefs.clockRegexInstalled=true;
    ctx.saveSettingsDebounced();
}

export function bind() {
    const {eventSource:bus,eventTypes:ev}=get();
    const on=(name,fn)=>{ if(ev[name]) bus.on(ev[name],fn); };
    on('CHAT_CHANGED',changedChat);
    on('APP_READY',()=>syncVisibility());
    on('GENERATION_AFTER_COMMANDS',(type,options,dryRun)=>{
        if(dryRun) return;
        const s=state();
        // ST drops the last assistant on swipe. Let ST format the additional
        // recent turn itself, before it filters the chat by is_system.
        syncVisibility(s,s.prefs.keep+(type==='swipe'?1:0));
    });
    on('GENERATION_STOPPED',()=>{lookup?.abort();syncVisibility();});
    on('MESSAGE_RECEIVED',(i,type)=>afterResponse(Number(i),true,type));
    for(const name of ['MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPE_DELETED']) on(name,i=>{
        cancel();
        return afterResponse(Number(i?.messageId??i));
    });
    for(const name of ['MESSAGE_DELETED','MESSAGE_SENT']) on(name,()=>{cancel();syncVisibility();runtime.refresh();});
    on('GENERATION_ENDED',()=>{if(state().on) {syncVisibility();schedule();}});
    for(const name of ['PRESET_CHANGED','OAI_PRESET_CHANGED_AFTER']) on(name,()=>runtime.refresh());
    globalThis.gufaBeforeGeneration=intercept;
}
