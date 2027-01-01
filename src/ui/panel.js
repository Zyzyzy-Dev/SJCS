// 主面板交互和草稿状态。只操作自己的 document，由宿主校验并执行命令。
import { connectHost } from './client.js';
import { icon,button,check,list,config,canUseSummary } from './render.js';
import { mountPicker } from './picker.js';
import { bindProfilePicker } from './profile-picker.js';
import { createChannels } from './channels.js';
import { themes } from './illustrations.js';

const q=selector=>document.querySelector(selector);
const body=q('.gf-body'),folds=new Set(),full=new Set();
const positions={list:0,config:0};
let skin='paper',anchor;
function paint() {
    skin=document.documentElement.dataset.skin||'paper';
    q('.gf-art').innerHTML=themes[skin].art;
    const caption=q('[data-fold=appearance] > summary small');
    if(caption) caption.textContent=themes[skin].name;
    for(const el of body.querySelectorAll('button[data-skin]'))
        el.setAttribute('aria-pressed',String(el.dataset.skin===skin));
}
paint();
document.addEventListener('skinchange',paint);
// 依据实际排版行数显示全文按钮，长文不挡住下层记录入口。
function measure() {
    const notes=Array.from(body.querySelectorAll('.gf-text:not(.gf-full)'));
    const clipped=notes.map(el=>el.scrollHeight>el.clientHeight+1);
    notes.forEach((el,i)=>{el.nextElementSibling.hidden=!clipped[i];});
}
new ResizeObserver(measure).observe(body);
document.fonts?.addEventListener('loadingdone',measure);
new MutationObserver(measure).observe(document.documentElement,{attributes:true,attributeFilter:['style']});
function renderList() {
    body.innerHTML=list(screen,editing,full);
    measure();
}
let screen,editing='',base='',ticket=0;
const channels=createChannels(command);
bindProfilePicker(body,value=>command('setting',{key:'profile',value}));
const notify=text=>{q('[role=status]').textContent=text;};
const send=connectHost('panel',({type,payload:p})=>{
    if(type==='screen') return display(p);
    if(!screen || screen.scope!==p.scope) return;
    if(type==='status') return notify(p.message);
    if(type==='channelDraft'||type==='channelResult') return channels.receive(type,p);
    if(type==='summaryTested') {
        const button=q('[data-act=test-summary]');
        if(button) button.disabled=!canUseSummary(screen.data);
        const status=q('.gf-summary-status');
        if(status) status.textContent=p.message;
        return notify(p.message);
    }
    if(type==='tested') {
        const test=q('[data-act=test]');
        if(test) test.disabled=false;
        return notify(p.message);
    }
    const picker=q('[data-fold=fields][open] .gf-picker');
    if(!picker || screen.page!=='config') return;
    if(type==='sample') {
        ticket=p.ticket;
        mountPicker(picker,screen.data,p,(rule,apply,fromSample)=>{
            command('rule',{ticket:p.ticket,rule,apply,fromSample});
        });
    } else if(type==='ruleResult' && p.ticket===ticket) {
        if(!p.ok) picker.querySelector('.gf-problem').textContent=p.message;
        else {
            folds.delete('fields');
            picker.closest('details').open=false;
        }
    }
});
function command(type,data={}) {
    if(screen) send(type,{scope:screen.scope,...data});
}
function showPicker() {
    const el=q('[data-fold=fields][open] .gf-picker');
    if(!el || el.dataset.loading) return;
    el.dataset.loading='true';
    command('sample');
}
function edit(key) {
    editing=key;
    base=screen.data.rows.find(r=>r.key===key)?.text||'';
}
function display(next) {
    const changed=screen?.scope!==next.scope, previous=screen;
    if(changed) {
        folds.clear();full.clear();anchor=null;
        positions.list=positions.config=0;
    } else positions[previous.page]=body.scrollTop;
    if(changed || next.page!=='config') channels.close();
    const reset=changed || next.reset || screen?.page!==next.page;
    if(reset) editing='';
    screen=next;
    notify(next.status);
    if(!reset && editing) {
        // 编辑期间仍允许点爱心，保留输入框的草稿与光标。
        const hearts=new Map(next.data.rows.filter(r=>r.key).map(r=>[r.key,r.heart]));
        for(const el of body.querySelectorAll('[data-act=heart]'))
            if(hearts.has(el.dataset.key)) el.setAttribute('aria-pressed',String(hearts.get(el.dataset.key)));
        return;
    }
    if(!reset && next.page==='config' && (body.contains(document.activeElement)||folds.has('fields')||q('.gf-profile-menu:not([hidden])'))) {
        q('[data-fold=archive] > summary small').textContent=next.data.limits.join(' / ');
        q('[data-fold=prompts] > summary small').textContent=next.data.largeStyle==='detailed'?'详细':'精简';
        for(const editor of body.querySelectorAll('textarea[data-k=small],textarea[data-k=large]')) {
            const text=next.data[editor.dataset.k];
            if(editor!==document.activeElement && editor.value!==text) editor.value=text;
        }
        return;
    }
    const refocus=next.page==='config' && !changed && document.activeElement?.matches('button[data-k=profile]');
    const scroll=positions[next.page];
    const isList=next.page==='list';
    q('.gf-desc').textContent=next.title;
    q('.gf-desc').title=next.title;
    q('.gf-page').innerHTML=isList?button('config',icon('sliders')+'设置'):button('list',icon('book-open')+'前情');
    q('.gf-switch').innerHTML=check('enabled','本聊天启用',next.on);
    if(next.pick) {folds.add('extract');folds.add('fields');}
    if(isList && next.data.edit) edit(next.data.focus);
    if(isList) renderList();
    else body.innerHTML=config(next,folds,skin);
    body.scrollTop=scroll;
    if(!isList) {
        if(refocus) q('button[data-k=profile]').focus({preventScroll:true});
        q('[data-k=reference]').disabled=next.data.group || !next.available || !canUseSummary(next.data);
        showPicker();
        if(next.pick) q('[data-fold=fields]').scrollIntoView({block:'start'});
    } else if(next.data.focus) {
        const article=q('[data-key="'+CSS.escape(next.data.focus)+'"]')?.closest('article');
        article?.scrollIntoView({block:'center'});
        article?.classList.add('gf-highlight');
        q('#gf-note')?.focus({preventScroll:true});
    } else if(anchor) {
        const el=q(anchor.selector);
        if(el) {
            body.scrollTop+=el.getBoundingClientRect().top-anchor.y;
            el.focus({preventScroll:true});
        }
        anchor=null;
    }
}
document.addEventListener('toggle',event=>{
    const fold=event.target,id=fold.dataset.fold;
    if(!id || !body.contains(fold)) return;
    if(fold.open) folds.add(id);
    else folds.delete(id);
    if(id!=='fields') return;
    if(fold.open) showPicker();
    else {
        const el=q('.gf-picker');
        el.replaceChildren();
        delete el.dataset.loading;
    }
},true);
document.addEventListener('change',event=>{
    const el=event.target,key=el.dataset.k;
    if(!key) return;
    if(key==='enabled' && !canLeave()) {
        el.checked=screen.on;
        return;
    }
    let value=el.type==='checkbox'?el.checked:el.value;
    if(el.type==='number') {
        value=Math.min(+el.max,Math.max(+el.min,Math.trunc(Number(value))));
        el.value=value;
    }
    command('setting',{key,value});
});
function closePanel() {
    if(!canLeave()) return;
    // Commit the focused setting before removing the frame. Notes require an explicit save.
    if(document.activeElement?.matches('[data-k]')) document.activeElement.blur();
    send('close');
}
function canLeave() {
    const note=q('#gf-note');
    return !note || note.value===base || confirm('摘要尚未保存，放弃这次编辑？');
}
document.addEventListener('keydown',event=>{
    if(event.isComposing) return;
    if(event.target.id==='gf-note' && (event.ctrlKey||event.metaKey) && event.key==='Enter') {
        event.preventDefault();
        return q('[data-act=finish]').click();
    }
    if(event.key==='Escape') {
        event.preventDefault();
        if(editing) return q('[data-act=back]')?.click();
        closePanel();
    }
});
// 保留光标与选区，避免按钮先触发失焦保存，导致正在改写的内容被重置。
document.addEventListener('mousedown',event=>{
    if(event.target.closest('button[data-act=insert-target]')) event.preventDefault();
});
document.addEventListener('click',event=>{
    const control=event.target.closest('button[data-act]');
    if(!control) return;
    const {act,key,index,prompt}=control.dataset;
    if(act==='close') return closePanel();
    if(!screen) return;
    if(editing && !['finish','read','heart','export','stop'].includes(act) && !canLeave()) return;
    switch(act) {
        case 'skin': return command('setting',{key:'skin',value:control.dataset.skin});
        case 'list': return command('list');
        case 'branch':
            anchor={selector:'[data-act=branch][data-key="'+CSS.escape(key)+'"]',y:control.getBoundingClientRect().top};
            return command('branch',{key});
        case 'read': {
            const article=control.closest('article'),note=article.querySelector('p');
            const open=!full.delete(key);
            if(open) full.add(key);
            note.classList.toggle('gf-full',open);
            control.setAttribute('aria-expanded',String(open));
            control.textContent=open?'收起全文':'展开全文';
            if(!open && article.getBoundingClientRect().top<body.getBoundingClientRect().top)
                article.scrollIntoView({block:'start'});
            return;
        }
        case 'reset': return command('reset',{key:prompt});
        case 'insert-target': {
            if(prompt!=='small' && prompt!=='large') return;
            const editor=q('textarea[data-k='+prompt+']');
            editor.focus({preventScroll:true});
            editor.setRangeText('{{target}}',editor.selectionStart,editor.selectionEnd,'end');
            return command('setting',{key:prompt,value:editor.value});
        }
        case 'jump': return command(act,{index:Number(index)});
        case 'merge': return command('merge',{level:Number(index)});
        case 'delete-summary': {
            const n=screen.data.rows.find(r=>r.id===key && r.root);
            if(n && confirm('删除 L'+n.level+' 总结（#'+n.start+' – '+n.end+'）？\n将重新使用 '+n.children+
                ' 条'+(n.level===1?'逐楼摘要':'L'+(n.level-1)+' 总结')+'，下层内容会保留。删除后需手动合并才能重建。'))
                command('delete',{key});
            return;
        }
        case 'retry': {
            const row=screen.data.rows.find(r=>r.key===key);
            if(row && (!row.text || confirm('恢复旧版保存的提取值会替换当前摘要，已有总结保持不变。继续吗？')))
                command('retry',{key});
            return;
        }
        case 'heart': case 'choose': case 'gap': return command(act,{key});
        case 'channel': return channels.open(key||'');
        case 'test-summary':
            control.disabled=true;
            q('.gf-summary-status').textContent='正在测试连接…';
            return command('testSummary');
        case 'test': control.disabled=true; return command('test');
        case 'config': case 'export': case 'stop': case 'add': case 'minus': case 'more': return command(act);
        case 'edit': case 'back': {
            const y=body.scrollTop;
            edit(act==='edit'?key:'');
            renderList();
            body.scrollTop=y;
            q('#gf-note')?.focus();
            break;
        }
        case 'finish': {
            const text=q('#gf-note').value.trim();
            if(!text) return notify('请填写摘要');
            command('save',{key,text,base});
            break;
        }
    }
});
