// 总结连接选择器在设置页内向下展开，搜索和键盘操作只使用面板已有的方案信息。
export function summaryPicker(p,esc) {
    const groups=new Map();
    const add=(group,id,name,detail='',error='')=>{
        if(!groups.has(group)) groups.set(group,[]);
        groups.get(group).push({id,name,detail,error});
    };
    add('','@current','酒馆当前连接',p.currentName);
    for(const e of p.editors) add('预设更新编辑器'+(e.group?' · '+e.group:''),e.id,e.name,e.model,e.error);
    for(const c of p.channels) add('副 API',c.id,c.name,c.model);
    for(const c of p.profiles) add('酒馆连接档',c.id,c.name);
    const entries=[...groups.values()].flat();
    const current=entries.find(e=>e.id===p.profile);
    const caption=!p.profile?'请选择总结连接':!current||current.error?'原连接不可用，请重新选择':current.name;
    const option=({id,name,detail,error})=>'<button type="button" role="option" tabindex="-1" value="'+esc(id)+
        '" aria-selected="'+(id===p.profile)+'"'+(error?' disabled':'')+'><span>'+esc(name)+'</span>'+
        (error||detail?'<small>'+esc(error||detail)+'</small>':'')+'</button>';
    const search=entries.length>=8?'<div class="gf-profile-search">'+
        '<svg class="gf-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>'+
        '<input type="search" aria-label="搜索总结连接" placeholder="搜索方案、模型或分组" autocomplete="off" spellcheck="false"></div>':'';
    return '<div class="gf-profile"><div class="gf-profile-row"><span id="gf-profile-label">总结使用</span>'+
        '<button type="button" data-k="profile" aria-haspopup="listbox" aria-expanded="false" aria-controls="gf-profiles" '+
        'aria-labelledby="gf-profile-label gf-profile-name" value="'+esc(p.profile)+'">'+
        '<span id="gf-profile-name">'+esc(caption)+'</span></button></div>'+
        '<div class="gf-profile-menu" hidden>'+search+
        '<div class="gf-profile-list" id="gf-profiles" role="listbox" aria-labelledby="gf-profile-label">'+
        [...groups].map(([group,items])=>group?'<div role="group" aria-label="'+esc(group)+'">'+
            '<div class="gf-profile-heading" aria-hidden="true">'+esc(group)+'</div>'+items.map(option).join('')+'</div>':
            items.map(option).join('')).join('')+option({id:'',name:'暂不选择'})+
        '</div><small class="gf-profile-none" aria-live="polite" hidden>没有匹配的方案</small></div></div>';
}

export function bindProfilePicker(body,choose) {
    const find=selector=>body.querySelector(selector);
    const trigger=()=>find('button[data-k=profile]');
    const opened=()=>find('.gf-profile-menu:not([hidden])');
    const visible=()=>[...opened().querySelectorAll('[role=option]:not(:disabled):not([hidden])')];
    function filter(menu) {
        const words=menu.querySelector('input')?.value.trim().toLowerCase().split(/\s+/)??[];
        const rows=menu.querySelectorAll('[role=option]');
        for(const row of rows) {
            const group=row.closest('[role=group]')?.getAttribute('aria-label')||'';
            const value=(group+' '+row.textContent).toLowerCase();
            row.hidden=!words.every(w=>value.includes(w));
            row.tabIndex=-1;
        }
        for(const group of menu.querySelectorAll('[role=group]'))
            group.hidden=!group.querySelector('[role=option]:not([hidden])');
        const items=visible();
        const initial=items.find(row=>row.getAttribute('aria-selected')==='true' && row.value)||items[0];
        if(initial) initial.tabIndex=0;
        menu.querySelector('.gf-profile-none').hidden=!!menu.querySelector('[role=option]:not([hidden])');
        menu.querySelector('.gf-profile-list').scrollTop=0;
        return initial;
    }
    function reveal() {
        const menu=opened();
        if(!menu) return;
        // 仅滚动本页，不让 iframe 或酒馆聊天跟着跳动。
        const viewport=body.getBoundingClientRect();
        const anchor=trigger().getBoundingClientRect();
        const delta=menu.getBoundingClientRect().bottom-viewport.bottom+12;
        body.scrollTop+=Math.min(anchor.y-viewport.y-10,Math.max(0,delta));
    }
    function open() {
        const menu=find('.gf-profile-menu');
        if(!menu.hidden) return;
        menu.hidden=false;
        trigger().setAttribute('aria-expanded','true');
        const search=menu.querySelector('input');
        if(search) search.value='';
        const initial=filter(menu);
        reveal();
        if(initial?.value) {
            const list=menu.querySelector('.gf-profile-list');
            const row=initial.getBoundingClientRect();
            list.scrollTop+=row.y-list.getBoundingClientRect().y-(list.clientHeight-row.height)/2;
        }
    }
    function close(focus=false) {
        const menu=opened();
        if(!menu) return;
        menu.hidden=true;
        trigger().setAttribute('aria-expanded','false');
        if(focus) trigger().focus({preventScroll:true});
    }
    document.addEventListener('click',e=>{
        if(e.target.closest('button[data-k=profile]')) return opened()?close():open();
        if(!opened()) return;
        const row=e.target.closest('.gf-profile-menu [role=option]');
        if(row && !row.disabled) {
            close(true);
            if(trigger().value!==row.value) choose(row.value);
        } else if(!e.target.closest('.gf-profile')) close();
    });
    body.addEventListener('input',e=>{
        if(e.target.matches('.gf-profile-search input')) filter(opened());
    });
    window.addEventListener('resize',reveal);
    document.addEventListener('keydown',e=>{
        if(e.isComposing) return;
        if(e.key==='Escape' && opened()) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return close(true);
        }
        if(!e.target.closest('.gf-profile')) return;
        if(e.key==='Tab') {
            setTimeout(()=>{if(!document.activeElement?.closest('.gf-profile')) close();},0);
            return;
        }
        const search=e.target.type==='search';
        if(search && e.key==='Enter') {
            e.preventDefault();
            return visible()[0]?.click();
        }
        if(!['ArrowDown','ArrowUp'].includes(e.key) && (search||!['Home','End'].includes(e.key))) return;
        e.preventDefault();
        open();
        const items=visible();
        if(!items.length) return;
        const i=items.indexOf(e.target);
        const index=e.key==='Home'?0:e.key==='End'?items.length-1:
            e.key==='ArrowUp'?(i<0?items.length-1:Math.max(0,i-1)):Math.min(i+1,items.length-1);
        for(const row of items) row.tabIndex=-1;
        items[index].tabIndex=0;
        items[index].focus({preventScroll:true});
        items[index].scrollIntoView({block:'nearest'});
    });
}
