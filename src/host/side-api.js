// 副 API 通过酒馆的同源代理访问 OpenAI 兼容接口，地址和密钥必须成对使用。
import { channels, findChannel, SIDE } from './connections.js';

export function normalizeUrl(value) {
    let url;
    try { url=new URL(value.trim()); } catch { throw Error('请填写完整的 http 或 https 地址'); }
    if(!/^https?:\/\//i.test(value.trim()) || !['http:','https:'].includes(url.protocol) || url.username || url.password ||
        /[?#]/.test(url.href) || /[\u0000-\u001f\\]/.test(value))
        throw Error('地址需使用 http 或 https，不能带账号、密码或查询参数');
    const path=url.pathname.replace(/\/+$/,'').replace(/\/(?:chat\/completions|models)$/i,'').replace(/\/+$/,'');
    const base=url.origin+(path||'/v1');
    if(base.length>2048) throw Error('地址过长');
    return base;
}

export function channelDraft(ch,ticket) {
    return {ticket,id:ch?.id||'',name:ch?.name||'',url:ch?.url||'',model:ch?.model||'',
        maxTokens:ch?.maxTokens??60000,timeout:ch?.timeout??600,hasKey:!!ch?.secret};
}

export function readDraft(p,previous) {
    const url=normalizeUrl(p.url), name=p.name.trim(),model=p.model.trim();
    if(p.action==='save' && !name) throw Error('请填写渠道名称');
    if(p.action!=='models' && !model) throw Error('请填写或选择模型');
    if(previous?.secret && previous.url!==url && !p.secret.trim()) throw Error('更换地址后，请重新输入该地址的密钥');
    const secret=p.secret.trim()||previous?.secret||'';
    if(/[\r\n]/.test(secret)) throw Error('密钥不能包含换行');
    return {url,name,model,secret,maxTokens:p.maxTokens,timeout:p.timeout};
}

export function storeChannel(prefs,previous,value) {
    const existing=channels(prefs);
    if(previous && findChannel(prefs,previous.id)!==previous) throw Error('渠道已变化，请重新打开');
    if(!previous && !value) throw Error('渠道不存在');
    const id=previous?.id||SIDE+Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
    if(value) {
        const revision=(previous?.revision||0)+1;
        const record={...value,id,revision};
        prefs.channels=previous?existing.map(c=>c===previous?record:c):[...existing,record];
        prefs.profile=id;
    } else {
        prefs.channels=existing.filter(c=>c!==previous);
        if(prefs.profile===id) prefs.profile='';
    }
    return id;
}

async function post(ctx,ch,path,body,signal) {
    // Never pass an empty proxy URL: ST would fall back to its OpenAI account.
    const reverse_proxy=normalizeUrl(ch.url);
    let response,data;
    try {
        response=await fetch('/api/backends/chat-completions/'+path,{
            method:'POST',headers:ctx.getRequestHeaders(),signal,cache:'no-store',
            body:JSON.stringify({chat_completion_source:'openai',reverse_proxy,proxy_password:ch.secret||'',...body}),
        });
        if(response.ok) data=await response.json();
    } catch {
        throw Error(signal.aborted?'请求已取消或超时':'副 API 请求失败，请检查地址与酒馆网络');
    }
    if(signal.aborted) throw Error('请求已取消或超时');
    if(!response.ok || data?.error) {
        const status=response.ok?'':'（HTTP '+response.status+'）';
        throw Error('副 API 请求失败'+status+'，请检查地址、密钥和模型');
    }
    return data;
}

export async function listModels(ctx,ch,signal) {
    const json=await post(ctx,ch,'status',{},signal);
    const list=Array.isArray(json)?json:json?.data??json?.models;
    const choices=Array.isArray(list)?list.map(m=>typeof m==='string'?m:m?.id||m?.name):[];
    const models=[...new Set(choices.filter(m=>typeof m==='string' && m.trim() &&
        m.length<=512 && !(ch.secret && m.includes(ch.secret))))].sort();
    if(!models.length) throw Error('未能拉取模型，请检查地址和密钥，或手动填写模型名');
    return models;
}

export async function sideCompletion(ctx,ch,messages,max,signal) {
    if(!ch?.model) throw Error('请先配置副 API 渠道');
    const json=await post(ctx,ch,'generate',{model:ch.model,messages,stream:false,
        max_tokens:Math.min(max,ch.maxTokens),tool_choice:'none'},signal);
    const text=json?.choices?.[0]?.message?.content;
    if(typeof text!=='string'||!text.trim()) throw Error('副 API 没有返回文本，请检查模型和输出上限');
    return text;
}
