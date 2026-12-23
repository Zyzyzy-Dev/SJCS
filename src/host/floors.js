// 在 AI 楼层下方挂载独立编辑器，写入前核对聊天、楼层与当前候选回复。
import { currentView, state, runtime } from './session.js';
import { editLeaf } from './notes.js';
import { connectFrame } from './frames.js';

const floorUrl = new URL('../ui/floor.html', import.meta.url).href;
const mounted = new Map();
let container, observer, pending;

export function refreshFloors() {
    if (!pending) pending = requestAnimationFrame(sync);
}

function observe(chat) {
    container = chat;
    observer = new MutationObserver(changes => {
        // Ignore streaming edits inside .mes_text. ST can replace the containing
        // block, prepend older messages, remove a swipe or move its counters.
        if (!chat.isConnected || changes.some(({target}) =>
            target === document.body || target === chat || target.parentElement === chat ||
            target.classList?.contains('mes_block'))) refreshFloors();
    });
    observer.observe(chat, {childList:true, subtree:true, attributes:true, attributeFilter:['mesid','class']});
    observer.observe(document.body, {attributes:true, attributeFilter:['class']});
    observer.observe(chat.parentElement, {childList:true});
}

function unmount(frame) {
    mounted.get(frame)?.dispose();
    mounted.delete(frame);
    frame.remove();
}

function sync() {
    pending = 0;
    const s = state();
    const chat = s.on && s.prefs.floorPanel ? document.getElementById('chat') : null;
    if (chat !== container) {
        observer?.disconnect();
        for (const frame of mounted.keys()) unmount(frame);
        container = null;
        if (chat) observe(chat);
    }
    if (!chat) return;
    const view = currentView(s);
    const rows = new Map(view.rows.filter(row => row.leaf).map(row => [row.end,row]));
    const covered = new Set(view.covered);
    const stale = new Set(mounted.keys());
    const swipeAll = document.body.classList.contains('swipeAllMessages');
    for (const message of chat.querySelectorAll(':scope > .mes[mesid]')) {
        const row = rows.get(Number(message.getAttribute('mesid')));
        const text = message.querySelector('.mes_block > .mes_text');
        const existing = message.querySelector('.mes_block > .gufa-floor');
        let panel = mounted.get(existing);
        if (!row || !text || !panel || !panel.matches(s, row)) {
            if (existing) {
                stale.delete(existing);
                unmount(existing);
            }
            if (!row || !text) continue;
            panel = mount(text, s, row);
        }
        stale.delete(panel.frame);
        panel.update(row, covered.has(row), swipeAll || message.classList.contains('last_mes'));
    }
    // Drop message listeners even when ST has already removed the iframe itself.
    for (const frame of stale) unmount(frame);
}

function floorData(leaf, merged) {
    return {
        text:leaf.text || '', error:leaf.error || '', kind:leaf.kind || '', time:leaf.time || '',
        heart:!!leaf.heart, review:!!leaf.review, merged,
    };
}

function mount(text, {book,id}, {key,end:floor}) {
    const frame = document.createElement('iframe');
    frame.className = 'gufa-floor';
    frame.title = '拾笺 · 第 ' + floor + ' 楼摘要';
    frame.loading = 'lazy';
    frame.style.cssText = 'display:block!important;position:static!important;clear:both!important;' +
        'box-sizing:border-box!important;border:0!important;padding:0!important;margin:9px 0 4px!important;' +
        'height:44px!important;min-height:0!important;max-height:none!important;min-width:0!important;max-width:100%!important';
    // Never put interactive content in the body copied or formatted by ST.
    text.after(frame);
    let ready = false, lastData, inset;
    // Moving an iframe between DOM parents can replace its browsing context.
    const originalWindow = frame.contentWindow;
    const matches = (s,row) => frame.contentWindow === originalWindow && s.id === id &&
        s.book === book && row?.key === key && row.end === floor;

    function sendData(leaf, merged) {
        if (!ready) return;
        const data = floorData(leaf, merged);
        if (lastData && Object.keys(data).every(k => lastData[k] === data[k])) return;
        lastData = data;
        peer.send('floor', data);
    }

    function receive({type,payload}) {
        if (!frame.isConnected || !mounted.has(frame)) return;
        if (type === 'ready') {
            ready = true;
            lastData = undefined;
            // Batch simultaneous loads and resolve fresh rows before sending any text.
            refreshFloors();
            return;
        }
        if (!ready) return;
        if (type === 'height') {
            frame.style.setProperty('height', payload.height + 'px', 'important');
            return;
        }
        const now = state();
        const message = frame.closest('.mes[mesid]');
        if (!now.on || !now.prefs.floorPanel || message?.parentElement !== container ||
            Number(message.getAttribute('mesid')) !== floor) return refreshFloors();
        const view = currentView(now);
        const row = view.rows.find(r => r.end === floor);
        if (!row?.leaf || !matches(now, row)) return refreshFloors();
        if (type === 'heart') return editLeaf(key, 'heart');
        if (type === 'choose') {
            if (row.leaf.kind === '预设' && row.leaf.text) runtime.choose(key);
            return;
        }
        if (type !== 'save') return;
        const value = payload.text.trim();
        const reply = (ok,message='') => peer.send('result',{ok,message});
        if (!value) return reply(false,'请填写摘要');
        if (value !== row.leaf.text) {
            if ((row.leaf.text || '') !== payload.base) return reply(false,'摘要已在别处修改，请先核对');
            editLeaf(key, 'save', value);
            if (book.leaves[key]?.text !== value) return reply(false,'未能保存，请核对楼层');
        }
        sendData(book.leaves[key], view.covered.includes(row));
        reply(true);
    }

    const peer = connectFrame(frame, 'floor', receive);
    const panel = {frame, matches, dispose:() => peer.dispose(), update(row, merged, leaveSpace) {
        if (inset !== leaveSpace) {
            inset = leaveSpace;
            frame.style.setProperty('width', inset ? 'calc(100% - 40px)' : '100%', 'important');
        }
        sendData(row.leaf, merged);
    }};
    mounted.set(frame, panel);
    frame.src = floorUrl;
    return panel;
}
