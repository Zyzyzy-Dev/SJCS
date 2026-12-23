// 编辑单楼摘要的本地草稿，保存时由宿主核对楼层和原始摘要。
import { connectHost } from './client.js';

const q = selector => document.querySelector(selector);
const section = q('section'), toggle = q('.toggle'), preview = q('.preview');
const heart = q('.heart'), edit = q('.edit'), note = q('.note'), content = q('p');
const editor = q('.editor'), area = q('textarea'), status = q('[role="status"]');
const scope = q('.scope'), warning = q('.warning'), save = q('.save'), cancel = q('.cancel');
let current, base, lastHeight;

function expand(show) {
    note.hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    toggle.setAttribute('aria-label', show ? '收起摘要' : '展开摘要');
    preview.textContent = show ?
        [current.time, current.merged ? '已合并' : '', current.kind].filter(Boolean).join(' · ') :
        (current.review ? '请核对格式 · ' : '') + (current.text || '待补填 · ' + current.error);
}

function update(data) {
    current = data;
    content.textContent = data.text || data.error;
    warning.hidden = !data.review;
    scope.hidden = !editor.hidden || data.kind !== '预设' || !data.text;
    scope.textContent = data.review ? '重新选择提取范围' : '设置提取范围';
    heart.setAttribute('aria-pressed', String(data.heart));
    edit.title = data.text ? '编辑摘要' : '补填摘要';
    edit.setAttribute('aria-label', edit.title);
    toggle.disabled = heart.disabled = edit.disabled = false;
    expand(!note.hidden);
    if (!editor.hidden && !save.disabled && base !== data.text) status.textContent = '摘要已在别处修改，请先核对';
}

function editing(on) {
    content.hidden = edit.hidden = on;
    editor.hidden = !on;
    scope.hidden = on || current.kind !== '预设' || !current.text;
    status.textContent = '';
    base = area.value = on ? current.text : '';
    if (on) {
        expand(true);
        area.style.height = 'auto';
        area.style.height = (area.scrollHeight + 4) + 'px';
        area.focus({preventScroll:true});
    } else edit.focus({preventScroll:true});
}

const send = connectHost('floor', ({type,payload}) => {
    if (type === 'floor') update(payload);
    if (type === 'result' && !editor.hidden) {
        area.readOnly = save.disabled = cancel.disabled = false;
        if (payload.ok) editing(false);
        else status.textContent = payload.message;
    }
});

toggle.onclick = () => expand(note.hidden);
edit.onclick = () => editing(true);
heart.onclick = () => send('heart',{});
scope.onclick = () => send('choose',{});
cancel.onclick = () => editing(false);
save.onclick = () => {
    const text = area.value.trim();
    if (!text) {
        status.textContent = '请填写摘要';
        return;
    }
    status.textContent = '';
    area.readOnly = save.disabled = cancel.disabled = true;
    send('save',{text,base});
};
area.addEventListener('keydown', event => {
    if (event.isComposing || save.disabled) return;
    if (event.key === 'Escape') {
        event.preventDefault();
        editing(false);
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        save.click();
    }
});

// The content box, not the iframe viewport, determines the host's height.
// This also catches line wrapping after a resize or a change of theme fonts.
new ResizeObserver(() => {
    const height = Math.min(100000, Math.ceil(section.getBoundingClientRect().height));
    if (height > 0 && height !== lastHeight) {
        lastHeight = height;
        send('height',{height});
    }
}).observe(section);
