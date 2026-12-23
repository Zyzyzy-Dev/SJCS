// 用合成消息验证协议及两个端点，不依赖酒馆、浏览器或网络。
import test from 'node:test';
import assert from 'node:assert/strict';
import { packet, receive, themeKeys } from '../src/bridge/protocol.js';
import { connectFrame } from '../src/host/frames.js';
import { connectHost } from '../src/ui/client.js';

const origin = 'https://tavern.example';
const peer = {};
const scope = 1;
const ready = packet('ui', 'panel', 'ready', {});
const event = (data, source = peer, from = origin) => ({ source, origin: from, data });

test('通信双方只接受绑定窗口和确切的同源地址', () => {
    const read = (e, source = peer, from = origin) => receive(e, source, from, 'ui', 'panel');
    assert.deepEqual(read(event(structuredClone(ready))), ready);
    assert.equal(read(event(ready, {})), undefined);
    assert.equal(read(event(ready, null), null), undefined);
    assert.equal(read(event(ready, peer, origin + ':8080')), undefined);
    for (const untrusted of ['*', 'null', '']) {
        assert.equal(read(event(ready, peer, untrusted), peer, untrusted), undefined);
    }
});

test('拒绝反向消息、错用的窗口类型、旧协议及多余字段', () => {
    const read = data => receive(event(data), peer, origin, 'ui', 'panel');
    for (const data of [
        null, [], 1, 'ready', { ...ready, channel: 'other' }, { ...ready, extra: 0 },
        { ...ready, type: 'constructor' }, { ...ready, type: ['ready'] }, { ...ready, payload: null },
        { ...ready, payload: { extra: 0 } }, packet('ui', 'floor', 'ready', {}),
        packet('host', 'panel', 'status', { scope, message: '已保存' }),
    ]) assert.equal(read(data), undefined);
    assert.equal(receive(event(ready), peer, origin, 'host', 'panel'), undefined);
    assert.throws(() => packet('ui', 'floor', 'export', { scope }), TypeError);
    assert.throws(() => packet('ui', 'panel', 'save', { scope, key: 'a', text: '新' }), TypeError);
});

// 同时检查发送和接收，恶意消息可以不经 packet 直接投递。
function rejectPayload(direction, frame, type, payload) {
    assert.throws(() => packet(direction, frame, type, payload), TypeError);
    const data = { ...ready, frame, type, payload };
    assert.equal(receive(event(data), peer, origin, direction, frame), undefined);
}

test('仅允许逐项修改已公开的设置，并检查类型、范围和作用域', () => {
    const setting = { scope, key: 'reserve', value: 0 };
    for (const [key, value] of [['reserve', 0], ['limit.0', 10], ['mode', 'tokens'], ['auto', false]]) {
        const m = packet('ui', 'panel', 'setting', { scope, key, value });
        assert.deepEqual(receive(event(m), peer, origin, 'ui', 'panel'), m);
    }
    for (const [key, value] of [
        ['__proto__', {}], ['constructor', true], ['apiKey', ''], ['prefs', {}],
        ['keep', 0], ['limit', 21], ['limit.-1', 10], ['limit.1', 0], ['timeout', 2.5],
        ['auto', 'true'], ['mode', 'unknown'], ['reserve', NaN], ['profile', 'x'.repeat(513)],
    ]) rejectPayload('ui', 'panel', 'setting', { scope, key, value });
    rejectPayload('ui', 'panel', 'setting', { ...setting, scope: 0 });
    rejectPayload('ui', 'panel', 'setting', { ...setting, keep: 10 });
    rejectPayload('ui', 'floor', 'setting', setting);
});

test('提取规则只能选择样本中的字段，拒绝无效票据、重复和稀疏数组', () => {
    const rule = { shape: 'lines:scene|plot', chosen: ['plot'] };
    const payload = { scope, ticket: 1, rule, apply: true, fromSample: false };
    assert.doesNotThrow(() => packet('ui', 'panel', 'rule', payload));
    rejectPayload('ui', 'panel', 'rule', { ...payload, ticket: 0 });
    for (const chosen of [[], ['echo'], ['plot', 'plot'], Array(1), Object.assign(Array(1), { other: 'plot' })]) {
        rejectPayload('ui', 'panel', 'rule', { ...payload, rule: { ...rule, chosen } });
    }
});

test('面板设置消息拒绝连接详情与内部对象，即使嵌在数组内', () => {
    const data = {
        preset: '', note: 'note', body: 'content', rule: null, profiles: [{ id: '1', name: '示例' }],
        auto: true, keep: 5, reserve: 3, users: false, stripNote: false, floorPanel: false,
        mode: 'counts', limits: [10, 5, 2], profile: '1', reference: false, group: false,
        small: '', large: '', preamble: '', example: '', recall: false, decision: null,
    };
    const screen = { scope, on: true, title: '', available: true, busy: false, status: '', reset: false, pick: false, page: 'config', data };
    assert.doesNotThrow(() => packet('host', 'panel', 'screen', screen));
    for (const extra of [{ ctx: {} }, { profiles: [{ ...data.profiles[0], apiKey: '' }] }]) {
        rejectPayload('host', 'panel', 'screen', { ...screen, data: { ...data, ...extra } });
    }
});

test('两种界面的主题只接受五项样式变量，拒绝超长值及外部资源', () => {
    assert.deepEqual([...themeKeys].sort(), [
        '--SmartThemeBorderColor', '--SmartThemeBlurTintColor', '--SmartThemeBodyColor',
        '--mainFontFamily', '--monoFontFamily',
    ].sort());
    for (const kind of ['panel', 'floor']) {
        const key = '--mainFontFamily';
        assert.doesNotThrow(() => packet('host', kind, 'theme', { [key]: '"Noto Sans", sans-serif' }));
        rejectPayload('host', kind, 'theme', { '--fontScale': '2' });
        for (const value of [null, [], 'x'.repeat(513), 'font; color:red', 'url(image)', 'VaR(--x)', '<style>']) {
            rejectPayload('host', kind, 'theme', { [key]: value });
        }
    }
});

// 同步派发模拟消息，手动触发主题检查，不等待实际定时器。
function endpoint() {
    const sent = [];
    return { sent, postMessage(data, to) { sent.push({ data: structuredClone(data), to }); } };
}
function environment(t) {
    const parent = endpoint(), listeners = new Set(), theme = new Map(), ticks = new Set();
    const window = {
        parent,
        addEventListener(type, fn) { if (type === 'message') listeners.add(fn); },
        removeEventListener(type, fn) { if (type === 'message') listeners.delete(fn); },
    };
    const style = {
        getPropertyValue: k => theme.get(k) ?? '',
        setProperty: (k, v) => theme.set(k, v),
        removeProperty: k => theme.delete(k),
    };
    const globals = {
        location: { origin }, window, document: { body: {}, documentElement: { style } },
        getComputedStyle: () => style, CSS: { supports: (_, value) => value !== 'invalid' },
        setInterval(fn) { ticks.add(fn); return fn; }, clearInterval(fn) { ticks.delete(fn); },
    };
    for (const [key, value] of Object.entries(globals)) {
        const old = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
        t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key]; });
    }
    function send(source, data, from) {
        for (const fn of listeners) fn(event(data, source, from));
    }
    return { send, parent, listeners, theme, ticks };
}

test('禁止独立页面、无来源窗口与不透明 origin 建立通道', t => {
    const { parent, listeners, ticks } = environment(t);
    const connect = contentWindow => connectFrame({ contentWindow, isConnected: true }, 'panel', assert.fail);
    window.parent = window;
    assert.throws(() => connectHost('panel', assert.fail));
    assert.throws(() => connect(null));
    window.parent = parent;
    location.origin = 'null';
    assert.throws(() => connectHost('panel', assert.fail));
    assert.throws(() => connect(endpoint()));
    assert.deepEqual(parent.sent, []);
    assert.equal(listeners.size, 0);
    assert.equal(ticks.size, 0);
});

test('主页面按窗口分发，握手后同步主题，卸载时注销通道和定时器', t => {
    const { send, listeners, theme, ticks } = environment(t);
    const panel = endpoint(), floor = endpoint(), received = [];
    const frame = { contentWindow: panel, isConnected: true };
    const a = connectFrame(frame, 'panel', m => received.push('panel.' + m.type));
    const b = connectFrame({ contentWindow: floor, isConnected: true }, 'floor', m => received.push('floor.' + m.type));
    const close = packet('ui', 'panel', 'close', {});
    send(panel, close);
    send(panel, ready, 'https://other.example');
    send(endpoint(), ready);
    send(floor, ready);
    a.send('status', { scope, message: '尚未就绪' });
    assert.deepEqual(received, []);
    assert.deepEqual(panel.sent, []);

    theme.set('--SmartThemeBodyColor', '  #abc ');
    theme.set('--SmartThemeBorderColor', 'invalid');
    theme.set('--mainFontFamily', 'a'.repeat(513));
    theme.set('--monoFontFamily', 'url(image)');
    theme.set('--other', 'blocked');
    send(panel, ready);
    send(floor, packet('ui', 'floor', 'ready', {}));
    send(panel, close);
    assert.deepEqual(received, ['panel.ready', 'floor.ready', 'panel.close']);
    assert.deepEqual(panel.sent, [{ data: packet('host', 'panel', 'theme', { '--SmartThemeBodyColor': '#abc' }), to: origin }]);
    assert.equal(floor.sent[0].data.frame, 'floor');

    frame.isConnected = false;
    send(panel, close);
    frame.isConnected = true;
    frame.contentWindow = endpoint();
    send(panel, close);
    frame.contentWindow = panel;
    a.dispose();
    send(panel, ready);
    a.send('status', { scope, message: '已关闭' });
    assert.equal(panel.sent.length, 1);
    assert.equal(received.length, 3);
    assert.equal(ticks.size, 1);
    theme.clear();
    for (const tick of ticks) { tick(); tick(); }
    assert.deepEqual(floor.sent.map(m => m.data.payload), [{ '--SmartThemeBodyColor': '#abc' }, {}]);
    assert.equal(panel.sent.length, 1);
    b.dispose();
    assert.equal(listeners.size, 0);
    assert.equal(ticks.size, 0);
});

test('iframe 只与同源父窗口通信，主题缺失时移除旧变量，保留独立样式', t => {
    const { send, parent, theme } = environment(t);
    const received = [];
    const post = connectHost('panel', m => received.push(m));
    post('config', { scope });
    assert.deepEqual(parent.sent, [
        { data: ready, to: origin },
        { data: packet('ui', 'panel', 'config', { scope }), to: origin },
    ]);
    const status = packet('host', 'panel', 'status', { scope, message: '完成' });
    send(endpoint(), status);
    send(parent, status, 'https://other.example');
    send(parent, ready);
    send(parent, status);
    theme.set('--local', '1');
    const style = packet('host', 'panel', 'theme', { '--mainFontFamily': 'serif' });
    send(parent, { ...style, frame: 'floor' });
    send(parent, { ...style, payload: { '--local': '2' } });
    assert.deepEqual([...theme], [['--local', '1']]);
    send(parent, style);
    assert.equal(theme.get('--mainFontFamily'), 'serif');
    send(parent, packet('host', 'panel', 'theme', {}));
    assert.deepEqual([...theme], [['--local', '1']]);
    assert.deepEqual(received, [status]);
});
