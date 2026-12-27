// 区分酒馆当前来源、保存的连接档、编辑器方案和拾笺副渠道。路由参数只留在宿主。
import { EDITOR,editorTarget } from './editor-api.js';
import { signature } from '../features/core.js';

export const CURRENT='@current';
export const SIDE='@side:';
export const channels=prefs=>Array.isArray(prefs.channels)?prefs.channels:[];
export const findChannel=(prefs,id)=>channels(prefs).find(c=>c.id===id);
const proxySources=new Set(['claude','openai','mistralai','makersuite','vertexai','deepseek','xai','zai','moonshot']);
const fields=new Map([
    ['vertexai',['vertexai_auth_mode','vertexai_region','vertexai_express_project_id']],
    ['azure_openai',['azure_base_url','azure_deployment_name','azure_api_version']],
    ['custom',['custom_url','custom_include_headers','custom_include_body','custom_exclude_body']],
    ['pollinations',['pollinations_endpoint']],['workers_ai',['workers_ai_account_id']],
    ['zai',['zai_endpoint']],['siliconflow',['siliconflow_endpoint']],['minimax',['minimax_endpoint']],
    ['nanogpt',['nanogpt_provider','nanogpt_payg_override']],
]);

function current(ctx) {
    const settings=ctx.chatCompletionSettings;
    if(ctx.mainApi!=='openai' || !settings?.chat_completion_source) return;
    try {
        const model=ctx.getChatCompletionModel(settings);
        // ST uses null intentionally when OpenRouter should use its website default.
        if(settings.chat_completion_source==='openrouter' && settings.openrouter_model==='OR_Website' && model===null)
            return {settings,source:'openrouter',model};
        if(typeof model==='string' && model.trim())
            return {settings,source:settings.chat_completion_source,model};
    } catch { /* No usable model selected. */ }
}

export function currentLabel(ctx) {
    const c=current(ctx);
    return c ? c.source+' · '+(c.model??'网站默认模型') : '';
}

// A change of provider, model or endpoint must not silently reuse permission
// to include a character's setting. No credentials are part of this marker.
export function referenceTarget(s) {
    const id=s.prefs.profile;
    if(id===CURRENT) {
        const c=current(s.ctx);
        if(!c) return '';
        const {source,model,settings:v}=c;
        return CURRENT+':'+signature([source,model,s.ctx.extensionSettings?.connectionManager?.selectedProfile,
            proxySources.has(source)?v.reverse_proxy:'',
            ...(fields.get(source)||[]).filter(k=>!k.startsWith('custom_')||k==='custom_url').map(k=>v[k])]);
    }
    if(id?.startsWith(EDITOR)) return editorTarget(s.ctx,id);
    if(id?.startsWith(SIDE)) {
        const ch=findChannel(s.prefs,id);
        return ch?id+':'+signature([ch.url,ch.model,ch.revision]):'';
    }
    return id;
}

export function currentPayload(ctx,messages,max) {
    const c=current(ctx);
    if(!c) throw Error('请先在酒馆选择聊天补全来源和模型');
    return chatPayload(c,messages,max);
}

export function chatPayload({source,model,settings:v,secretId},messages,max) {
    const data={chat_completion_source:source,model,stream:false,messages,max_tokens:max,type:'quiet',use_sysprompt:true};
    if(secretId) data.secret_id=secretId;
    for(const k of fields.get(source)||[]) if(v[k]!==undefined) data[k]=v[k];
    if(source==='custom' && !data.custom_url) throw Error('请先在酒馆填写自定义连接地址');
    if(v.custom_prompt_post_processing) data.custom_prompt_post_processing=v.custom_prompt_post_processing;
    if(source==='openrouter') {
        for(const k of ['providers','allow_fallbacks','use_fallback','quantizations','middleout']) {
            const value=v['openrouter_'+k];
            if(value!==undefined) data[k==='providers'?'provider':k]=value;
        }
    }
    if(source==='vertexai') {
        data.vertexai_auth_mode ||= 'express';
        data.vertexai_region ||= 'us-central1';
        if(data.vertexai_auth_mode==='full') delete data.vertexai_express_project_id;
    }
    if(proxySources.has(source) && v.reverse_proxy) {
        data.reverse_proxy=v.reverse_proxy;
        data.proxy_password=v.proxy_password||'';
    }
    if(['openai','azure_openai','openrouter'].includes(source) && /^(?:openai\/)?(?:o[134]|gpt-5)/i.test(model)) {
        data.max_completion_tokens=max;
        delete data.max_tokens;
        if(/^(?:openai\/)?o1/i.test(model)) {
            data.messages=messages.map(m=>m.role==='system'?{...m,role:'user'}:m);
        }
    }
    return data;
}

// ST 1.18 obtains the Vertex token from the active credential. Only add the
// current authentication fields for a matching active connection profile.
export function savedOverrides(ctx,profile) {
    const source=ctx.CONNECT_API_MAP?.[profile.api]?.source||profile.api;
    if(source!=='vertexai') return {};
    const v=ctx.chatCompletionSettings;
    if(ctx.mainApi!=='openai'||v?.chat_completion_source!=='vertexai' ||
        ctx.extensionSettings?.connectionManager?.selectedProfile!==profile.id)
        throw Error('请在酒馆启用该 Vertex AI 连接档，或选择「酒馆当前连接」');
    const mode=v.vertexai_auth_mode||'express';
    return {vertexai_auth_mode:mode,vertexai_region:profile['api-url']||v.vertexai_region||'us-central1',
        ...(mode==='express'?{vertexai_express_project_id:v.vertexai_express_project_id||''}:{})};
}
