// 副 API 编辑器。已有密钥只显示是否保存，模型列表、测试和持久化均交给宿主。
const template=`
    <header><strong id="gf-channel-title"></strong><small>用于总结</small></header>
    <div class="gf-channel-body">
        <label for="gf-channel-name">连接名称</label>
        <input id="gf-channel-name" data-channel="name" maxlength="80" autocomplete="off" placeholder="例如，日常总结">
        <label for="gf-channel-url">接口地址 <small>OpenAI 兼容 Base URL</small></label>
        <input id="gf-channel-url" data-channel="url" type="url" maxlength="2048" autocomplete="off"
            spellcheck="false" autocapitalize="off" placeholder="https://api.example.com/v1">
        <small>未指定路径时自动补上 /v1。请勿在地址中填写密钥。</small>
        <label for="gf-channel-secret">API 密钥 <small class="gf-channel-key"></small></label>
        <input id="gf-channel-secret" data-channel="secret" type="password" maxlength="8192"
            autocomplete="new-password" autocapitalize="off" spellcheck="false">
        <small>密钥随酒馆账号设置明文保存，分享设置前请先移除密钥。</small>
        <label for="gf-channel-model">模型</label>
        <div class="gf-channel-row">
            <input id="gf-channel-model" data-channel="model" maxlength="512" autocomplete="off"
                autocapitalize="off" spellcheck="false" placeholder="手填模型 ID 或从列表选择">
            <button type="button" data-channel-action="models">拉取模型</button>
        </div>
        <select aria-label="已拉取的模型" data-channel="choices" hidden></select>
        <details>
            <summary>高级设置</summary>
            <div class="gf-channel-limits">
                <label>输出上限（Token）<input data-channel="maxTokens" type="number" inputmode="numeric" min="1" max="60000"></label>
                <label>超时（秒）<input data-channel="timeout" type="number" inputmode="numeric" min="1" max="1800"></label>
            </div>
        </details>
        <div class="gf-channel-row">
            <button type="button" data-channel-action="test">测试连接</button>
            <small>只发送固定短消息，不附带聊天内容，可能产生费用。</small>
        </div>
    </div>
    <small class="gf-channel-status" role="status" aria-live="polite"></small>
    <footer>
        <button type="button" data-channel-action="delete">删除</button>
        <button type="button" data-channel-action="cancel">取消</button>
        <button type="button" data-channel-action="save">保存并使用</button>
    </footer>`;

export function createChannels(command) {
    const dialog=document.createElement('dialog');
    dialog.className='gf-channel';
    dialog.setAttribute('aria-labelledby','gf-channel-title');
    dialog.innerHTML=template;
    const q=selector=>dialog.querySelector(selector);
    const fields=Object.fromEntries(Array.from(dialog.querySelectorAll('[data-channel]'),el=>[el.dataset.channel,el]));
    const {name,url,model,secret,maxTokens,timeout,choices}=fields;
    const status=q('.gf-channel-status');
    let requested=null,draft=null,pending='';

    function open(id='') {
        close();
        requested=id;
        command('editChannel',{id});
    }
    function close() {
        if(draft) command('endChannel',{ticket:draft.ticket});
        requested=draft=null;
        pending='';
        for(const el of Object.values(fields)) el.value='';
        report('');
        choices.replaceChildren();
        choices.hidden=true;
        q('details').open=false;
        document.removeEventListener('keydown',handleEscape,true);
        if(dialog.open) dialog.close();
        dialog.remove();
    }
    // 请求期间按钮被禁用时焦点可能回到文档，仍只关闭副 API 弹窗。
    function handleEscape(event) {
        if(event.key!=='Escape') return;
        event.stopPropagation();
        if(!event.isComposing) {
            event.preventDefault();
            close();
        }
    }
    function report(message,error=false) {
        status.classList.toggle('gf-problem',error);
        status.textContent=message;
    }
    function busy(action) {
        pending=action;
        for(const el of dialog.querySelectorAll('input,select,button:not([data-channel-action=cancel])'))
            el.disabled=!!action;
    }
    function keyHint() {
        const changed=draft.hasKey && url.value.trim()!==draft.url;
        q('.gf-channel-key').textContent=changed?'地址已变更，需重填':draft.hasKey?'已保存':'';
        secret.placeholder=changed?'请重新输入密钥':draft.hasKey?'留空沿用原密钥':'无需密钥时可留空';
    }
    function receive(type,p) {
        if(type==='channelDraft' && requested===p.id) {
            requested=null;
            draft=p;
            q('strong').textContent=p.id?'编辑副 API':'添加副 API';
            q('[data-channel-action=delete]').hidden=!p.id;
            for(const key of ['name','url','model','maxTokens','timeout']) fields[key].value=p[key];
            keyHint();
            busy('');
            document.body.append(dialog);
            dialog.showModal();
            document.addEventListener('keydown',handleEscape,true);
            q('.gf-channel-body').scrollTop=0;
            return;
        }
        if(type!=='channelResult' || !draft || p.scope!==draft.scope || p.ticket!==draft.ticket || p.action!==pending) return;
        busy('');
        if(p.ok && (p.action==='save' || p.action==='delete')) return close();
        report(p.message,!p.ok);
        if(p.ok && p.action==='models' && p.models.length) {
            choices.replaceChildren(new Option('选择模型（'+p.models.length+'）',''));
            for(const id of p.models) choices.add(new Option(id,id));
            choices.hidden=false;
            choices.focus();
        }
    }
    function invalid(el,message) {
        if(el.closest('details')) q('details').open=true;
        report(message,true);
        el.focus();
    }
    function submit(action) {
        if(action==='cancel') return close();
        if(!draft || pending) return;
        const data={ticket:draft.ticket,action,name:'',url:'',model:'',secret:'',maxTokens:draft.maxTokens,timeout:draft.timeout};
        if(action==='delete') {
            if(!draft.id || !confirm('确定删除副 API「'+draft.name+'」及保存的密钥吗？')) return;
        } else {
            for(const key of ['name','url','model','secret']) {
                const el=fields[key];
                if(el.value.length>el.maxLength) return invalid(el,'请将此项缩短至 '+el.maxLength+' 个字符以内。');
                data[key]=el.value.trim();
            }
            if(action==='save' && !data.name) return invalid(name,'请填写连接名称。');
            let address;
            try { address=new URL(data.url); } catch {}
            if(!address || !/^https?:\/\//i.test(data.url) || address.username || address.password || /[\u0000-\u001f\\?#]/.test(data.url))
                return invalid(url,'请填写以 http:// 或 https:// 开头的接口地址，不含用户名、密码、参数或片段。');
            if(draft.hasKey && data.url!==draft.url && !data.secret) return invalid(secret,'地址已变更，请重新输入密钥。');
            if(action!=='models' && !data.model) return invalid(model,'请填写或选择模型。');
            for(const el of [maxTokens,timeout]) {
                const n=el.valueAsNumber;
                if(!Number.isInteger(n) || n<+el.min || n>+el.max)
                    return invalid(el,(el===maxTokens?'输出上限':'超时秒数')+'须为 1 至 '+el.max+' 的整数。');
                data[el.dataset.channel]=n;
            }
        }
        busy(action);
        report({models:'正在拉取模型…',test:'正在测试连接…',save:'正在保存…',delete:'正在删除…'}[action]);
        command('channelAction',data);
    }
    dialog.addEventListener('input',({target})=>{
        report('');
        if(target===model) choices.value='';
        if(target===url || target===secret) {
            choices.replaceChildren();
            choices.hidden=true;
            if(target===url) {
                secret.value='';
                keyHint();
            }
        }
    });
    choices.addEventListener('change',()=>{
        if(choices.value) model.value=choices.value;
    });
    dialog.addEventListener('click',event=>{
        const button=event.target.closest('[data-channel-action]');
        if(button) submit(button.dataset.channelAction);
    });
    dialog.addEventListener('cancel',event=>{
        event.preventDefault();
        close();
    });
    return {open,receive,close};
}
