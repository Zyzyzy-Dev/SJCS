// 注册魔法棒菜单和原生对话框，只在宿主页面处理打开、尺寸、关闭及焦点。
import { get, state, runtime } from './session.js';
import { bind, installClockRegex } from './events.js';
import { bindPreview } from './preview.js';
import { connectFrame, syncSkin } from './frames.js';
import { createPanel } from './panel.js';
import { refreshFloors } from './floors.js';

let dialog,controller;
function appearance(value) {
    syncSkin(value);
    if(!dialog) return;
    // 模糊放在宿主壳层。iframe 内的滤镜无法模糊外层聊天。
    const glass=value==='auto' || value==='glass';
    const filter=glass?'blur(22px) saturate(135%)':'none';
    dialog.style.setProperty('backdrop-filter',filter,'important');
    dialog.style.setProperty('-webkit-backdrop-filter',filter,'important');
    // 老存档可能没有 skin，沿用面板默认的花间笺。
    const paper=!value || value==='paper';
    dialog.style.setProperty('border-radius',paper?'2px':value==='pixel'?'4px':'20px','important');
    dialog.style.setProperty('box-shadow',paper || value==='mochi'?'0 6px 25px #231d1429':'0 22px 80px #10162845, 0 4px 15px #10162822','important');
}
function show(key='') {
    if(dialog?.open) {
        if(key) controller.choose(key);
        return;
    }
    const shell=document.createElement('dialog'),frame=document.createElement('iframe');
    shell.id='gufa-shell';
    shell.setAttribute('aria-label','拾笺');
    frame.id='gufa-panel';
    frame.title='拾笺';
    // ST themes can target all dialogs. Restrict these overrides to the two
    // outer boxes. Neither document imports the other's stylesheets.
    shell.style.cssText='all:initial!important;display:block!important;position:fixed!important;inset:0!important;margin:auto!important;width:min(96vw,690px)!important;height:min(92vh,800px)!important;height:min(92dvh,800px)!important;overflow:hidden!important;';
    frame.style.cssText='all:initial!important;display:block!important;width:100%!important;height:100%!important;border:0!important;';
    shell.append(frame);
    document.body.append(shell);
    dialog=shell;
    appearance(state().prefs.skin);
    let peer;
    function close() {
        if(dialog!==shell) return;
        controller?.dispose();
        peer?.dispose();
        dialog=controller=null;
        if(shell.open) shell.close();
        shell.remove();
        document.getElementById('extensionsMenuButton')?.focus({preventScroll:true});
    }
    shell.addEventListener('close',close,{once:true});
    shell.addEventListener('click',e=>{if(e.target===shell) close();});
    shell.showModal();
    const session=createPanel((type,payload)=>peer.send(type,payload),close,key);
    controller=session;
    peer=connectFrame(frame,'panel',m=>session.handle(m).catch(()=>{
        if(controller===session) {
            runtime.status='操作未完成，请检查当前聊天后重试';
            session.refresh();
        }
    }));
    frame.src=new URL('../ui/panel.html',import.meta.url).href;
    frame.focus();
}
function refresh() {
    const s=state();
    appearance(s.prefs.skin);
    refreshFloors();
    const launch=document.getElementById('gufa-entry');
    if(launch) launch.title=s.on?'拾笺 · 已启用':'拾笺 · 未启用';
    controller?.refresh();
}
function mount() {
    const menu=document.getElementById('extensionsMenu');
    if(!menu || document.getElementById('gufa-entry')) return;
    const launch=document.createElement('div');
    launch.id='gufa-entry';
    launch.className='list-group-item flex-container flexGap5 interactable';
    launch.setAttribute('role','button');
    launch.tabIndex=0;
    launch.innerHTML='<div aria-hidden="true" class="fa-solid fa-book-open extensionsMenuExtensionButton"></div><span>拾笺</span>';
    launch.onclick=()=>show();
    launch.onkeydown=e=>{
        if(e.key==='Enter'||e.key===' ') { e.preventDefault(); show(); }
    };
    menu.append(launch);
    refresh();
}
export function start() {
    runtime.choose=show;
    runtime.refresh=refresh;
    installClockRegex();
    bind();
    bindPreview();
    mount();
    const {eventSource,eventTypes}=get();
    eventSource.on(eventTypes.APP_READY,mount);
}
