// 调度分层合并、控制上下文预算，在删除总结或生成新总结后读回存档确认。
import { EDITOR } from './editor-api.js';
import { findChannel,referenceTarget } from './connections.js';
import { request, bounded } from './requests.js';
import { readBack, verify } from './storage.js';
import { KEY, nextBatch, signature, removeArchive, clearHold } from '../features/core.js';
import { summarize, makeNode } from '../features/model.js';
import { usesReference, identity, readReference, fitReference } from './reference.js';
import { get, state, runtime, tasks, cleaning, unconfirmed, status, cancel, stack, currentView, syncVisibility } from './session.js';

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

export function schedule() {
    clearTimeout(tasks.scheduled);
    tasks.scheduled=setTimeout(()=>{
        const s=state();
        if(!s.on || !s.prefs.auto || !s.prefs.profile) return;
        if(cleaning.size || runtime.busy || (s.ctx.streamingProcessor && !s.ctx.streamingProcessor.isFinished && !s.ctx.streamingProcessor.isStopped)) {
            schedule(); return;
        }
        void merge();
    },800);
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
    const epoch=tasks.version, stamp=stack(ctx), profile=prefs.profile, include=usesReference(s);
    const target=referenceTarget(s),timeout=findChannel(prefs,profile)?.timeout??600;
    if(profile.startsWith(EDITOR) && !target) return status('编辑器方案已更改或不可用，请在「总结 API 设置」重新选择');
    const person=include?identity(ctx):null;
    const valid=()=>tasks.version===epoch && state().id===s.id && state().on && prefs.profile===profile &&
        get().chatMetadata[KEY]===book && referenceTarget(state())===target && stack(get())===stamp &&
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
                let n;
                try { n=await ctx.getTokenCountAsync(text); }
                catch { throw Error('酒馆暂时无法估算 Token'); }
                if(!Number.isFinite(n)||n<=0) throw Error('酒馆暂时无法估算 Token');
                counts.set(text,n);
            }
            return counts.get(text);
        };
        while(valid()) {
            const view=currentView(s);
            let batch=nextBatch(view,prefs,level);
            if(!valid()) break;
            if(!batch) {
                if(done || level!==null) status(done?'完成 '+done+' 次合并':'暂无可合并的连续记录，请检查近期保留和缺失摘要');
                else if(runtime.status.startsWith('正在')) status('');
                break;
            }
            let spec=summarize(batch,view.rows,ctx.chat,prefs);
            // Leave room for the model's output. The profile may use a different context window.
            const withRules=text=>count((preamble?preamble+'\n':'')+text+(spec.tail?'\n'+spec.tail:''));
            const estimate=()=>withRules(spec.system+'\n'+JSON.stringify(spec.data));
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
                const fitted=await fitReference(spec,refs,withRules,space);
                for(const w of fitted.warnings)warnings.add(w);
                spec=fitted.spec;
                input=await estimate();
                if(!valid())break;
            }
            const maxOut=outputLimit(budget,input);
            status('正在合并 #'+batch[0].start+'–'+batch.at(-1).end+' → L'+(batch[0].level+1));
            tasks.job=new AbortController();
            const raw=await bounded(tasks.job,timeout*1000,signal=>request(ctx,profile,spec.system,spec.data,maxOut,signal,preamble,valid,spec.tail));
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
        if(tasks.version===epoch) status(e instanceof Error ? e.message : '合并未完成，保留原记录');
    } finally {
        tasks.job=null;
        runtime.busy=false;
        if(runtime.status.startsWith('正在')) runtime.status='来源已变化，合并已停止';
        if(done && state().book===book) syncVisibility();
        runtime.refresh();
        if(done) runtime.recount();
    }
}
