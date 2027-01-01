// 管理酒馆侧的 iframe 通道，按来源窗口分发消息并同步五项主题值。
import { packet, receive, receivePrivate, themeKeys, skins } from '../bridge/protocol.js';

const peers=new Map();
let timer,previous,skin;
// 独立传递选定的内置外观，不扩大酒馆 CSS 变量的同步范围。
export function syncSkin(value) {
    const next=skins.includes(value)?value:'paper';
    if(skin===next) return;
    skin=next;
    for(const peer of peers.values()) peer.send('skin',skin);
}
function readTheme() {
    const style=getComputedStyle(document.body);
    const data={};
    for(const k of themeKeys) {
        const value=style.getPropertyValue(k).trim();
        if(!value || value.length>512 || /[;{}\\<>@\x00-\x1f]|(?:url|image|var|env)\s*\(/i.test(value)) continue;
        const font=k.endsWith('FontFamily');
        if(CSS.supports(font?'font-family':'color',value)) data[k]=value;
    }
    return data;
}
function syncTheme() {
    const next=readTheme(),serialized=JSON.stringify(next);
    if(previous===serialized) return;
    previous=serialized;
    for(const peer of peers.values()) peer.send('theme',next);
}
function dispatch(event) {
    peers.get(event.source)?.accept(event);
}
export function connectFrame(frame,kind,onMessage) {
    const peer=frame.contentWindow;
    const origin=location.origin;
    if(!peer || origin==='null') throw new Error('拾笺无法建立同源窗口连接');
    let ready=false,editor;
    function send(type,payload) {
        if(!ready || !frame.isConnected || frame.contentWindow!==peer) return;
        const data=packet('host',kind,type,payload);
        if(type!=='channelDraft') return peer.postMessage(data,origin);
        editor?.close();
        const {port1,port2}=new MessageChannel();
        editor=port1;
        port1.onmessage=event=>{
            if(!ready || editor!==port1 || !frame.isConnected || frame.contentWindow!==peer) return;
            const msg=receivePrivate(event.data);
            if(msg && msg.payload.scope===payload.scope && msg.payload.ticket===payload.ticket) onMessage(msg);
        };
        peer.postMessage(data,origin,[port2]);
    }
    function accept(event) {
        if(!frame.isConnected || frame.contentWindow!==peer) return;
        const message=receive(event,peer,origin,'ui',kind);
        if(!message) return;
        if(message.type==='ready') {
            editor?.close();
            editor=undefined;
            ready=true;
            send('theme',readTheme());
            if(skin) send('skin',skin);
        }
        if(ready) onMessage(message);
    }
    function dispose() {
        ready=false;
        editor?.close();
        peers.delete(peer);
        if(!peers.size) {
            window.removeEventListener('message',dispatch);
            clearInterval(timer);
            previous=undefined;
        }
    }
    if(!peers.size) {
        window.addEventListener('message',dispatch);
        // Also picks up stylesheet/media changes which do not touch body attributes.
        timer=setInterval(syncTheme,500);
    }
    peers.set(peer,{send,accept});
    return {send,dispose};
}
