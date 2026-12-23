// 通过酒馆连接管理器请求模型，处理取消和超时。
import { messagesFor } from '../features/model.js';

export async function request(ctx,profile,system,data,max,signal,preamble='') {
    if(!profile) throw Error('请先选择酒馆连接配置');
    const service=ctx.ConnectionManagerRequestService;
    let supported=false;
    try { supported=service?.getSupportedProfiles().some(p=>p.id===profile); }
    catch { /* Do not expose connection manager diagnostics in UI messages. */ }
    if(!supported) throw Error('该连接不可用，请检查酒馆连接管理器');
    let result;
    try {
        result=await service.sendRequest(profile,messagesFor(system,data,preamble),max,
            {stream:false,extractData:true,includePreset:false,includeInstruct:false,signal});
    } catch {
        throw Error(signal.aborted?'请求已取消或超时':'请求失败，请检查所选连接、模型和上下文长度');
    }
    if(signal.aborted) throw Error('请求已取消或超时');
    if(typeof result?.content!=='string' || !result.content.trim()) throw Error('模型没有返回文本');
    return result.content;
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
