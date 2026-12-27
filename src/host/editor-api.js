// 只读预设更新编辑器的 API 方案库。拾笺只保存选项标识，按次核对酒馆密钥引用。
import { signature } from '../features/core.js';
import { editorParams } from './editor-params.js';

export const EDITOR='@editor:';
const absent='预设更新编辑器的方案已更改或不可用，请在「总结 API 设置」重新选择';
const noKey='sjcs:unbound-custom';
const sources=new Set(['custom','openai','claude','openrouter','makersuite','vertexai','deepseek','ai21',
    'mistralai','cohere','perplexity','groq','electronhub','chutes','nanogpt','aimlapi','xai','pollinations',
    'moonshot','fireworks','cometapi','azure_openai','zai','siliconflow','workers_ai','minimax']);
const scoped={
    vertexai:['vertexai_auth_mode','vertexai_region','vertexai_express_project_id'],
    azure_openai:['azure_base_url','azure_deployment_name','azure_api_version'],
    workers_ai:['workers_ai_account_id'],pollinations:['pollinations_endpoint'],
    siliconflow:['siliconflow_endpoint'],minimax:['minimax_endpoint'],zai:['zai_endpoint'],
};
const clean=x=>typeof x==='string'&&!/[\r\n\0]/.test(x)?x.trim():'';
const validUrl=value=>{
    try {
        const u=new URL(value);
        return /^https?:\/\//i.test(value)&&!u.username&&!u.password&&!/[?#\\\x00-\x1f]/.test(value);
    } catch { return false; }
};
function catalog(ctx) {
    const store=ctx.extensionSettings?.preset_compare_api_manager;
    if(!store || (store.version!==undefined && store.version!==1) || !Array.isArray(store.profiles)) return [];
    return store.profiles.filter(p=>clean(p?.id));
}
// 改名、移动分组不改变目的地。模型、地址、附加参数和所引用密钥均参与核对。
function route(p) {
    return EDITOR+signature(p.id)+':'+signature([p.source||'custom',p.model,p.connection,p.apiUrl,p.additional,p.secretId]);
}
function reason(p,source) {
    if(!clean(p.name)||p.name.length>100||!clean(p.model)||p.model.length>500) return '名称或模型无效';
    if(!sources.has(source)) return '暂不支持此来源';
    if(p.connection?.proxyName||p.connection?.reverse_proxy||p.reverse_proxy) return '反向代理方案无法独立调用';
    if(p.secretId!=null && (typeof p.secretId!=='string'||p.secretId!==clean(p.secretId))) return '密钥引用无效';
    if(source==='custom') return validUrl(clean(p.connection?.custom_url??p.apiUrl))?'':'地址无效';
    if(source==='vertexai' && !['full','express'].includes(p.connection?.vertexai_auth_mode)) return '缺少 Vertex AI 认证方式';
    if(source==='azure_openai' && (!validUrl(clean(p.connection?.azure_base_url))||
        !clean(p.connection?.azure_deployment_name)||!clean(p.connection?.azure_api_version))) return 'Azure 配置不完整';
    if(source==='workers_ai'&&!clean(p.connection?.workers_ai_account_id)) return '缺少 Cloudflare 账号';
    if(source==='pollinations' && p.connection?.pollinations_endpoint==='anonymous') return '';
    return p.secretId?'':'请先在编辑器绑定密钥';
}
export function editorProfiles(ctx) {
    const profiles=catalog(ctx);
    if(!profiles.length) return [];
    const folders=ctx.extensionSettings.preset_compare_api_manager.folders;
    const groups=new Map(),counts=new Map();
    for(const f of Array.isArray(folders)?folders:[]) {
        if(!Array.isArray(f?.items)) continue;
        for(const id of f.items) if(!groups.has(id)) groups.set(id,clean(f.name).slice(0,100));
    }
    for(const p of profiles) counts.set(p.id,(counts.get(p.id)||0)+1);
    const options=[];
    for(const p of profiles) {
        try {
            const source=p.source||'custom';
            options.push({id:route(p),name:clean(p.name).slice(0,100)||'未命名方案',model:clean(p.model).slice(0,500),
                source:sources.has(source)?source:'',group:groups.get(p.id)||'',
                error:counts.get(p.id)>1?'方案标识重复':reason(p,source)});
        } catch { /* 一条损坏的记录不应阻断其他连接。 */ }
    }
    return options;
}

function selected(ctx,id) {
    const matches=catalog(ctx).filter(p=>id.startsWith(EDITOR+signature(p.id)+':'));
    if(matches.length!==1) return;
    const p=matches[0];
    try {
        if(route(p)===id && !reason(p,p.source||'custom')) return p;
    } catch { /* 不使用损坏或已更改的方案。 */ }
}
export const editorTarget=(ctx,id)=>selected(ctx,id)?id:'';

async function local(ctx,path,signal) {
    try {
        const res=await fetch(path,{headers:ctx.getRequestHeaders(),signal,cache:'no-store',
            ...(path==='/version'?{}:{method:'POST',body:'{}'})});
        if(res.ok) return await res.json();
    } catch { /* 酒馆错误中可能包含内部配置。 */ }
    if(signal?.aborted) throw Error('请求已取消或超时');
    throw Error('无法核对酒馆版本或密钥状态，请刷新酒馆后重试');
}
async function credential(ctx,p,source,signal) {
    const version=await local(ctx,'/version',signal);
    const match=/^1\.(\d+)(?:\.|$)/.exec(version?.pkgVersion);
    const minor=Number(match?.[1]);
    if(!(minor>=17) || (version.agent && !String(version.agent).includes('SillyTavern')))
        throw Error('独立使用编辑器方案需要普通 SillyTavern 1.17 或更高版本');
    if(source==='pollinations' && p.connection?.pollinations_endpoint==='anonymous') {
        if(minor<19) throw Error('此酒馆版本不支持匿名调用');
        return;
    }
    const scope=source==='vertexai' && p.connection.vertexai_auth_mode==='full'?
        'vertexai_service_account_json':'api_key_'+source;
    const keys=await local(ctx,'/api/secrets/read',signal);
    const list=keys?.[scope]??[];
    if(!keys||!Object.hasOwn(keys,scope)||!Array.isArray(list)||list.some(k=>!clean(k?.id)||typeof k.active!=='boolean')||
        new Set(list.map(k=>k.id)).size!==list.length) throw Error('无法核对方案密钥，请检查酒馆版本和密钥管理器');
    // 省略 secret_id 会使用当前密钥。对无密钥自定义地址必须显式指定一个不存在的引用。
    if(!p.secretId) {
        if(list.some(k=>k.id===noKey)||(minor===17 && list.length))
            throw Error('无法保证无密钥调用，请更换方案或升级酒馆');
        return noKey;
    }
    const key=list.find(k=>k.id===p.secretId);
    if(!key) throw Error('编辑器方案引用的密钥已不存在，请在 API 管理中重新保存');
    if((minor===17 || source==='vertexai') && (!key.active || list.filter(k=>k.active).length!==1))
        throw Error((source==='vertexai'?'Vertex AI':'酒馆 1.17')+' 只能使用该来源当前启用的密钥，请先在酒馆核对');
    return key.id;
}

// 在核对期间只使用选中时的副本。发送前再次核对原记录和授权。
export async function editorConnection(ctx,id,signal) {
    const current=selected(ctx,id);
    if(!current) throw Error(absent);
    const p=structuredClone(current),source=p.source||'custom',settings={};
    const available=globalThis.document?.querySelector?.('#chat_completion_source');
    if(available && !Array.from(available.options).some(o=>o.value===source && !o.disabled))
        throw Error('当前酒馆未启用该方案的聊天补全来源');
    if(source==='custom') {
        settings.custom_url=clean(p.connection?.custom_url??p.apiUrl);
        Object.assign(settings,await editorParams(p.additional));
    } else {
        for(const k of scoped[source]||[]) {
            const saved=clean(p.connection?.[k]);
            if(saved!==clean(ctx.chatCompletionSettings?.[k])) throw Error('酒馆的区域或账号设置与编辑器方案不符，请先核对该来源的配置');
            settings[k]=saved;
        }
    }
    const secretId=await credential(ctx,p,source,signal);
    if(signal?.aborted) throw Error('请求已取消或超时');
    if(!selected(ctx,id)) throw Error(absent);
    const model=source==='openrouter' && p.model==='OR_Website'?null:clean(p.model);
    return {settings,source,model,secretId};
}
