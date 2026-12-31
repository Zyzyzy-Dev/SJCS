// 在当前聊天补全、酒馆连接档、编辑器方案和副 API 之间显式分流，失败时不自动改道。
import { messagesFor } from '../features/model.js';
import { KEY } from '../features/core.js';
import { CURRENT,SIDE,chatPayload,currentPayload,savedOverrides,findChannel } from './connections.js';
import { EDITOR,editorConnection,editorTarget } from './editor-api.js';
import { sideCompletion } from './side-api.js';

export async function request(ctx,profile,system,data,max,signal,preamble='',valid=()=>true,tail='') {
    if(!profile) throw Error('请先选择酒馆连接配置');
    if(signal?.aborted) throw Error('请求已取消或超时');
    const messages=messagesFor(system,data,preamble,tail);
    if(profile.startsWith(SIDE)) {
        const ch=findChannel(ctx.extensionSettings[KEY],profile);
        return sideCompletion(ctx,ch,messages,max,signal);
    }
    let invoke;
    if(profile===CURRENT || profile.startsWith(EDITOR)) {
        const editor=profile!==CURRENT;
        const payload=editor?chatPayload(await editorConnection(ctx,profile,signal),messages,max):currentPayload(ctx,messages,max);
        if(signal?.aborted || !valid() || (editor && !editorTarget(ctx,profile))) throw Error('连接或聊天已变化，未发送请求');
        if(!ctx.ChatCompletionService?.processRequest) throw Error('酒馆当前版本不支持独立聊天补全请求');
        invoke=()=>ctx.ChatCompletionService.processRequest(payload,{},true,signal);
    } else {
        const service=ctx.ConnectionManagerRequestService;
        let saved;
        try { saved=service?.getSupportedProfiles().find(p=>p.id===profile); }
        catch { /* 不转发渠道内部诊断。 */ }
        if(!saved) throw Error('该连接不可用，请检查酒馆连接管理器');
        const overrides=savedOverrides(ctx,saved);
        invoke=()=>service.sendRequest(profile,messages,max,
            {stream:false,extractData:true,includePreset:false,includeInstruct:false,signal},overrides);
    }
    let result;
    try {
        result=await invoke();
    } catch {
        if(signal?.aborted) throw Error('请求已取消或超时');
        if(profile===CURRENT && ctx.chatCompletionSettings?.chat_completion_source==='vertexai')
            throw Error('Vertex AI 请求失败，请检查酒馆认证方式、区域、项目和模型权限');
        throw Error('请求失败，请检查所选连接、模型和上下文长度');
    }
    if(signal?.aborted) throw Error('请求已取消或超时');
    if(typeof result?.content!=='string' || !result.content.trim()) throw Error('模型没有返回文本');
    return result.content;
}

export async function probeSummary(ctx,profile,draft,controller) {
    const ping='这是一次连接测试。只回复 OK。';
    const limit=1024;
    const result=await bounded(controller,Math.min(draft?.timeout||60,60)*1000,signal=>draft?
        sideCompletion(ctx,draft,[{role:'user',content:ping}],limit,signal):
        request(ctx,profile,ping,{test:true},limit,signal));
    if(!result?.trim()) throw Error('没有收到模型回复');
    return '连接成功，已收到模型回复';
}
export async function bounded(controller,ms,fn) {
    const {signal}=controller;
    const timer=setTimeout(()=>controller.abort(),ms);
    let stop;
    try {
        return await Promise.race([new Promise((_,reject)=>{
            stop=()=>reject(Error('请求已取消或超时'));
            if(signal.aborted) stop();
            else signal.addEventListener('abort',stop,{once:true});
        }),Promise.resolve().then(()=>{signal.throwIfAborted(); return fn(signal);})]);
    } finally {
        signal.removeEventListener('abort',stop);
        clearTimeout(timer);
    }
}
