// 主面板交互和草稿状态。只操作自己的 document，由宿主校验并执行命令。
import { connectHost } from './client.js';
import { icon,button,check,list,config,canUseSummary } from './render.js';
import { mountPicker } from './picker.js';
import { bindProfilePicker } from './profile-picker.js';
import { createChannels } from './channels.js';

const q=selector=>document.querySelector(selector);
const body=q('.gf-body'),folds=new Set();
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
    const picker=q('details[open] .gf-picker');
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
    const el=q('details[open] .gf-picker');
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
    if(changed) folds.clear();
    if(changed || next.page!=='config') channels.close();
    const reset=changed || next.reset || screen?.page!==next.page;
    if(reset) editing='';
    screen=next;
    notify(next.status);
    if(!reset && editing) return;
    if(!reset && next.page==='config' && (body.contains(document.activeElement)||folds.has('fields')||q('.gf-profile-menu:not([hidden])'))) {
        for(const editor of body.querySelectorAll('textarea[data-k=small],textarea[data-k=large]')) {
            const text=next.data[editor.dataset.k];
            if(editor!==document.activeElement && editor.value!==text) editor.value=text;
        }
        return;
    }
    const refocus=next.page==='config' && !changed && document.activeElement?.matches('button[data-k=profile]');
    const scroll=changed || next.page!==previous?.page || next.data.tab!==previous?.data.tab?0:body.scrollTop;
    const isList=next.page==='list';
    q('.gf-desc').textContent=next.title;
    q('.gf-page').innerHTML=isList?button('config',icon('sliders')+' 设置'):button('list',icon('book')+' 总结管理');
    q('.gf-switch').innerHTML=check('enabled','本聊天启用',next.on);
    if(next.pick) folds.add('fields');
    if(isList && next.data.edit) edit(next.data.focus);
    body.innerHTML=isList?list(next,editing):config(next,folds);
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
    let value=el.type==='checkbox'?el.checked:el.value;
    if(el.type==='number') {
        value=Math.min(+el.max,Math.max(+el.min,Math.trunc(Number(value))));
        el.value=value;
    }
    command('setting',{key,value});
});
function closePanel() {
    // Commit the focused setting before removing the frame. Notes require an explicit save.
    if(document.activeElement?.matches('[data-k]')) document.activeElement.blur();
    send('close');
}
document.addEventListener('keydown',event=>{
    if(!event.isComposing && event.key==='Escape') {
        event.preventDefault();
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
    switch(act) {
        case 'tab': case 'list': return command('list',{tab:Number(index||0)});
        case 'reset': return command('reset',{key:prompt});
        case 'insert-target': {
            if(prompt!=='small' && prompt!=='large') return;
            const editor=q('textarea[data-k='+prompt+']');
            editor.focus({preventScroll:true});
            editor.setRangeText('{{target}}',editor.selectionStart,editor.selectionEnd,'end');
            return command('setting',{key:prompt,value:editor.value});
        }
        case 'jump': case 'locate': return command(act,{index:Number(index)});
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
            body.innerHTML=list(screen,editing);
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
