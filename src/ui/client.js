// iframe 的消息端点，只与嵌入它的同源窗口按协议交换数据。
import { packet, receive, themeKeys } from '../bridge/protocol.js';

export function connectHost(kind,onMessage) {
    const host=window.parent,origin=location.origin;
    if(host===window || origin==='null') throw new Error('请从酒馆内打开拾笺');
    function send(type,payload={}) {
        host.postMessage(packet('ui',kind,type,payload),origin);
    }
    window.addEventListener('message',event=>{
        const message=receive(event,host,origin,'host',kind);
        if(!message) return;
        if(message.type==='theme') {
            const style=document.documentElement.style;
            for(const k of themeKeys) {
                if(message.payload[k]) style.setProperty(k,message.payload[k]);
                else style.removeProperty(k);
            }
        } else onMessage(message);
    });
    send('ready');
    return send;
}
