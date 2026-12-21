import { currentView, editLeaf, state, runtime } from './host.js';

// The editor is a sibling of .mes_text. ST can freely replace, copy and format
// the message without including the notes or treating them as its own editor.
const css=`
:host{display:block;min-width:0;max-width:100%;margin:9px 0 4px;clear:both;color-scheme:dark}
*{box-sizing:border-box}
section{font:normal 14px/1.6 system-ui,sans-serif;background:#202637;color:#e9edf7;border:1px solid #424c62;border-radius:12px;overflow:hidden;letter-spacing:normal;text-align:left}
header,footer,button{display:flex;align-items:center}
header{gap:2px;padding:2px 5px}
button{font:inherit;color:inherit;border:0;background:none;cursor:pointer;min-height:34px;min-width:34px;justify-content:center;padding:4px 7px;border-radius:8px;gap:7px}
button:hover{background:#343f56}
button:focus-visible,textarea:focus{outline:2px solid #ffbea8;outline-offset:-2px}
button:first-child.toggle{min-width:0;flex:1;justify-content:flex-start;color:#ffcab3;white-space:nowrap}
svg{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.preview{color:#c3ccdd;overflow:hidden;text-overflow:ellipsis;flex:1;text-align:left}
.heart[aria-pressed=true]{color:#ff99ab}.heart[aria-pressed=true] svg{fill:currentColor}
.toggle[aria-expanded=true] svg:last-child{transform:rotate(180deg)}
.note{border-top:1px solid #414b60;padding:10px 14px 13px}
p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;line-height:1.8}
.scope{font-size:13px;color:#ffcab3;background:#323b50;margin-top:8px}
.warning{color:#ffcab3;font-size:13px}
textarea{width:100%;resize:vertical;font:inherit;color:inherit;background:#161c29;border:1px solid #57637b;border-radius:8px;padding:9px;display:block;min-height:100px;max-height:45dvh}
footer{gap:6px;margin-top:8px;justify-content:flex-end;flex-wrap:wrap}
.save{background:#ffcab3;color:#212536;font-weight:600;padding-inline:13px}
small{color:#ffcab3;flex:1;min-width:0}
[hidden]{display:none!important}
@media(max-width:520px){header{gap:0;padding:2px}button{min-height:38px}.toggle{gap:5px}.note{padding:9px}}
`;
const icon=d=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
const card='<style>'+css+'</style><section><header>'+
    '<button class="toggle" type="button" aria-expanded="false" aria-label="展开摘要">'+
    icon('M6 3h12v18l-6-4-6 4Z')+'拾笺<span class="preview"></span>'+icon('M6 9l6 6 6-6')+'</button>'+
    '<button type="button" class="heart" title="标为重点" aria-label="标为重点">'+icon('M12 21 3.5 12.6C-2 6 6-1 12 6c6-7 14 0 8.5 6.6Z')+'</button>'+
    '<button type="button" class="edit" title="编辑摘要" aria-label="编辑摘要">'+icon('M15 5l4 4M4 20l4.5-1L21 6.5a2 2 0 0 0 0-3l-.5-.5a2 2 0 0 0-3 0L5 15.5Z')+'</button></header>'+
    '<div class="note" hidden><div class="warning" hidden>摘要已完整提取，请核对格式。</div><p></p>'+
    '<button class="scope" type="button">设置提取范围</button><div class="editor" hidden>'+
    '<textarea aria-label="楼层摘要" placeholder="填写这一楼的摘要"></textarea>'+
    '<footer><small role="status"></small><button type="button" class="cancel">取消</button>'+
    '<button type="button" class="save">保存摘要</button></footer></div></div></section>';

const mounted=new WeakMap();
let frame,observer,container;
export function refreshFloors() {
    if(!frame) frame=requestAnimationFrame(sync);
}
function sync() {
    frame=0;
    const chat=document.getElementById('chat'),s=state();
    if(!chat || !s.on || !s.prefs.floorPanel || container!==chat) {
        observer?.disconnect();
        container?.querySelectorAll('.gufa-floor').forEach(el=>el.remove());
        container=null;
        if(!chat || !s.on || !s.prefs.floorPanel) return;
    }
    if(!container) {
        container=chat;
        observer??=new MutationObserver(changes=>{
            if(changes.some(c=>c.target===container || c.type==='attributes')) refreshFloors();
        });
        observer.observe(chat,{childList:true,subtree:true,attributes:true,attributeFilter:['mesid']});
    }
    const view=currentView(s), rows=new Map(view.rows.filter(r=>r.leaf).map(r=>[r.end,r]));
    const covered=new Set(view.covered);
    for(const el of chat.querySelectorAll(':scope > .mes[mesid]')) {
        const row=rows.get(Number(el.getAttribute('mesid')));
        const text=el.querySelector('.mes_block > .mes_text');
        const existing=el.querySelector('.mes_block > .gufa-floor');
        let panel=existing && mounted.get(existing);
        if(!row || !text || !panel || panel.book!==s.book || panel.key!==row.key || panel.floor!==row.end) {
            existing?.remove();
            if(!row || !text) continue;
            panel=mount(text,s,row);
        }
        panel.update(row,covered.has(row));
    }
}

function mount(text,s,row) {
    const host=document.createElement('div');
    host.className='gufa-floor';
    const root=host.attachShadow({mode:'open'});
    root.innerHTML=card;
    const q=selector=>root.querySelector(selector);
    const toggle=q('.toggle'),preview=q('.preview'),heart=q('.heart'),edit=q('.edit');
    const note=q('.note'),content=q('p'),editor=q('.editor'),area=q('textarea'),status=q('small');
    const scope=q('.scope'),warning=q('.warning');
    const {key,end:floor}=row, book=s.book, id=s.id;
    let current,base,merged=false;
    function expand(show) {
        note.hidden=!show;
        toggle.setAttribute('aria-expanded',String(show));
        toggle.setAttribute('aria-label',show?'收起摘要':'展开摘要');
        preview.textContent=show?[current.time,merged?'已合并':'',current.kind].filter(Boolean).join(' · '):
            (current.review?'请核对格式 · ':'')+(current.text || '待补填 · '+current.error);
    }
    function editing(on) {
        content.hidden=on;
        editor.hidden=!on;
        edit.hidden=on;
        scope.hidden=on || current.kind!=='预设' || !current.text;
        status.textContent='';
        if(on) {
            base=current.text;
            area.value=base||'';
            expand(true);
            area.style.height='auto';
            area.style.height=(area.scrollHeight+4)+'px';
            area.focus({preventScroll:true});
        } else area.value='';
    }
    function active() {
        const now=state();
        if(!now.on || !now.prefs.floorPanel || now.id!==id || now.book!==book || !host.isConnected ||
            Number(host.closest('.mes')?.getAttribute('mesid'))!==floor) return;
        const view=currentView(now), r=view.rows.find(r=>r.end===floor);
        if(r?.key===key && r.leaf) return {leaf:r.leaf,merged:view.covered.includes(r)};
    }
    function save() {
        const value=area.value.trim(), r=active();
        if(!r) {refreshFloors();return;}
        if(!value) {status.textContent='请填写摘要';return;}
        if(value===r.leaf.text) return editing(false);
        if(r.leaf.text!==base) {status.textContent='摘要已在别处修改，请先核对';return;}
        editLeaf(key,'save',value);
        editing(false);
    }
    root.addEventListener('click',e=>e.stopPropagation());
    root.addEventListener('keydown',e=>{
        e.stopPropagation();
        if(e.isComposing || e.target!==area) return;
        if(e.key==='Escape') editing(false);
        if(e.key==='Enter' && (e.ctrlKey || e.metaKey)) {e.preventDefault();save();}
    });
    root.addEventListener('keyup',e=>e.stopPropagation());
    toggle.onclick=()=>expand(note.hidden);
    edit.onclick=()=>{if(active()) editing(true);};
    heart.onclick=()=>{if(active()) editLeaf(key,'heart');};
    scope.onclick=()=>{if(active()) runtime.choose(key);};
    q('.cancel').onclick=()=>editing(false);
    q('.save').onclick=save;
    const panel={book,key,floor,update(r,isMerged){
        current=r.leaf;
        merged=isMerged;
        content.textContent=current.text || current.error;
        warning.hidden=!current.review;
        scope.hidden=!editor.hidden || current.kind!=='预设' || !current.text;
        scope.textContent=current.review?'重新选择提取范围':'设置提取范围';
        heart.setAttribute('aria-pressed',String(!!current.heart));
        edit.title=current.text?'编辑摘要':'补填摘要';
        edit.setAttribute('aria-label',edit.title);
        expand(!note.hidden);
    }};
    mounted.set(host,panel);
    text.after(host);
    return panel;
}
