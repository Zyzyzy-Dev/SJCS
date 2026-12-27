// 在宿主校验预设更新编辑器自定义方案的附加参数，只转发核对过的字段。
const fields=['custom_include_body','custom_exclude_body','custom_include_headers'];
const reserved=new Set([
    'messages','input','model','models','stream','max_tokens','max_completion_tokens','max_output_tokens',
    'prompt','tools','tool_choice','functions','function_call','n','secret_id','chat_completion_source',
    'custom_url','reverse_proxy','proxy_password','api_url','api_base','base_url','headers','extra_headers',
    '__proto__','prototype','constructor',...fields,
].map(name=>name.replaceAll('_','')));
const mapping=v=>v!==null && typeof v==='object' && [null,Object.prototype].includes(Object.getPrototypeOf(v));
const blocked=k=>typeof k!=='string'||!k.trim()||reserved.has(k.trim().toLowerCase().replace(/[-_]/g,''));
const routing=/^(?:host|cookie2?|proxy-.+|forwarded|via|x-forwarded(?:-.+)?|x-original(?:-.+)?|x-rewrite(?:-.+)?|connection|transfer-encoding|content-length|upgrade|te|trailer)$/i;

// 酒馆允许映射及映射列表。将已验证的结构序列化为 JSON，避免前后端重复解释 YAML。
function encode(field,parsed) {
    if(field==='custom_exclude_body') {
        const keys=Array.isArray(parsed)?parsed:mapping(parsed)?Object.keys(parsed):[parsed];
        if(keys.some(blocked)) throw Error();
        return JSON.stringify(keys);
    }
    const parts=Array.isArray(parsed)?parsed:[parsed];
    if(!parts.every(mapping)) throw Error();
    if(field==='custom_include_headers') {
        const headers={};
        for(const part of parts) for(const [key,value] of Object.entries(part)) {
            const name=key.toLowerCase();
            if(!/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(name)||blocked(name)||routing.test(name.replaceAll('_','-'))||
                !['string','number','boolean'].includes(typeof value)||/[\x00-\x1f\x7f]/.test(String(value))) throw Error();
            // 与酒馆内置的 Authorization 同名才能覆盖，避免向上游重复发送认证头。
            headers[name==='authorization'?'Authorization':name]=String(value);
        }
        return JSON.stringify(headers);
    }
    return JSON.stringify(parsed,function(key,value) {
        if(key && blocked(key) || typeof value==='number' && !Number.isFinite(value)) throw Error();
        return value;
    });
}

export async function editorParams(additional,parseYaml) {
    if(additional===undefined) return {};
    if(!mapping(additional)) throw Error('编辑器方案的附加参数格式无效，请在 API 管理中检查');
    const result={};
    for(const field of fields) {
        if(!Object.hasOwn(additional,field)) continue;
        const text=additional[field];
        if(text==null) continue;
        try {
            if(typeof text!=='string'||text.length>100000) throw Error();
            if(!text.trim()) continue;
            let parsed;
            try { parsed=JSON.parse(text); }
            catch {
                parseYaml??=(await import('/lib.js')).yaml.parse;
                parsed=parseYaml(text);
            }
            result[field]=encode(field,parsed);
        } catch {
            // 解析错误可能带有请求头原文，不向面板回传异常详情。
            const label=field==='custom_include_headers'?'附加请求头':field==='custom_exclude_body'?'排除参数':'附加正文';
            throw Error('编辑器方案的'+label+'格式无效或包含受限字段，请在 API 管理中检查 YAML');
        }
    }
    return result;
}
