// 用合成聊天打开主面板，两端消息均走真实协议，观察授权范围和主页面写入。
import test from 'node:test';
import assert from 'node:assert/strict';
import { packet } from '../src/bridge/protocol.js';
import { capture, defaults, emptyBook, KEY } from '../src/features/core.js';
import { makeNode, summarize } from '../src/features/model.js';
import { currentView, runtime, state } from '../src/host/session.js';
import { editLeaf } from '../src/host/notes.js';
import { createPanel } from '../src/host/panel.js';

function fixture(t) {
    const book = { ...emptyBook(), enabled: true };
    const prefs = { ...defaults(), profile: 'demo', judge: 'demo', keep: 1, reserve: 0, auto: false };
    const writes = { metadata: 0, settings: 0 };
    let preset = '预设甲';
    const ctx = {
        chat: [], chatId: '聊天甲', chatMetadata: { [KEY]: book }, extensionSettings: { [KEY]: prefs },
        characterId: 0, characters: [{ avatar: 'card.png', description: '禁止转发角色卡' }],
        powerUserSettings: { persona_description: '禁止转发人设' },
        getPresetManager: () => ({ getSelectedPresetName: () => preset }),
        saveSettingsDebounced() { writes.settings++; },
        saveMetadataDebounced() { writes.metadata++; },
        ConnectionManagerRequestService: {
            getSupportedProfiles: () => [{ id: 'demo', name: '示例连接', apiKey: '禁止转发连接详情' }],
            sendRequest: assert.fail,
        },
    };
    const oldRuntime = { ...runtime }, oldHost = globalThis.SillyTavern;
    t.after(() => {
        Object.assign(runtime, oldRuntime);
        if (oldHost === undefined) delete globalThis.SillyTavern;
        else globalThis.SillyTavern = oldHost;
    });
    globalThis.SillyTavern = { getContext: () => ctx };
    prefs.chats[state().id] = true;
    prefs.refs[state().id] = 'demo';
    prefs.tags.other = { note: '禁止转发其他预设' };
    const messages = [];
    const panel = createPanel((type, payload) => {
        const message = structuredClone(packet('host', 'panel', type, payload));
        assert.doesNotMatch(JSON.stringify(message), /禁止转发/);
        messages.push(message);
    }, assert.fail);
    runtime.refresh = panel.refresh;
    const last = type => messages.findLast(m => m.type === type)?.payload;
    const screen = () => last('screen');
    const send = (type, data = {}) => panel.handle(packet('ui', 'panel', type,
        type === 'ready' ? {} : { scope: screen().scope, ...data }));
    function add(note) {
        const s = state(), i = ctx.chat.length;
        ctx.chat.push({ name: '甲', send_date: i, mes: '<content>禁止转发正文</content><meow_FM>' + note + '</meow_FM>' });
        assert.ok(capture(book, ctx.chat, i, s.tags, undefined, false, s));
        return currentView().rows.at(-1);
    }
    return { ctx, prefs, writes, book, panel, last, screen, send, add, setPreset: name => { preset = name; } };
}

test('逐楼页仅传当前页摘要，设置页只展示所选预设、连接名称和启用的选项', async t => {
    const { add, send, screen, prefs } = fixture(t);
    add('此前的楼层');
    for (let i = 1; i <= 40; i++) add('第' + i + '条').leaf.presetText = '禁止转发旧摘要';
    runtime.last = '上次决策结果';
    await send('ready');
    const first = screen().data;
    assert.equal(first.count, 41);
    assert.equal(first.rows.length, 40);
    assert.equal(first.rows[0].text, '第40条');
    assert.equal(first.rows[0].restore, true);
    assert.doesNotMatch(JSON.stringify(first), /此前的楼层|示例连接|上次决策结果/);
    await send('more');
    assert.equal(screen().data.rows.at(-1).text, '此前的楼层');

    await send('config');
    const config = screen().data;
    assert.deepEqual(config.profiles, [{ id: 'demo', name: '示例连接' }]);
    assert.equal(config.reference, true);
    assert.equal(config.decision, null);
    assert.deepEqual(config.limits, prefs.counts);
    assert.doesNotMatch(JSON.stringify(config), /此前的楼层|第40条|上次决策结果/);
    await send('setting', { key: 'recall', value: true });
    assert.deepEqual(screen().data.decision, { judge: 'demo', limit: prefs.limit, timeout: prefs.timeout, full: false, last: '' });
    await send('setting', { key: 'recall', value: false });
    assert.equal(screen().data.decision, null);
});

test('面板编辑只改指定摘要，拒绝过期原值，归档页不附带下层记录', async t => {
    const { add, send, screen, last, writes, prefs, ctx, book } = fixture(t);
    const { key, leaf } = add('码头见面');
    add('乘船离开');
    const v = currentView(), spec = summarize(v.roots, v.rows, ctx.chat, prefs);
    book.nodes.push(makeNode(v.roots, spec.inputs, '{"segments":[{"end":1,"text":"原有总结"}]}'));
    const before = structuredClone(ctx.chat);
    await send('ready');
    assert.equal(screen().data.rows.at(-1).merged, true);
    await send('save', { key, base: '码头见面', text: '  码头初见  ' });
    assert.equal(leaf.text, '码头初见');
    assert.equal(screen().data.rows.at(-1).text, leaf.text);
    await send('save', { key, base: '码头见面', text: '过期更新' });
    assert.match(last('status').message, /别处修改/);
    assert.equal(leaf.text, '码头初见');
    assert.equal(writes.metadata, 1);
    assert.deepEqual(ctx.chat, before);
    await send('list', { tab: 1 });
    assert.equal(screen().data.rows[0].text, '原有总结');
    assert.equal(screen().data.rows[0].children, 1);
    assert.doesNotMatch(JSON.stringify(screen()), /码头|乘船/);
});

for (const change of ['切换聊天', '同名聊天重载存档', '切换预设']) {
    test(change + '时重置面板，旧作用域不可编辑同键摘要或修改设置', async t => {
        const { add, ctx, book, send, screen, setPreset, writes, prefs } = fixture(t);
        const { key } = add('原记录');
        await send('ready');
        const scope = screen().scope;
        if (change === '切换聊天') {
            ctx.chatId = '聊天乙';
            prefs.chats[state().id] = true;
        } else if (change === '同名聊天重载存档') {
            ctx.chatMetadata[KEY] = structuredClone(book);
        } else setPreset('预设乙');
        // 模拟切换已经完成，但酒馆尚未通知面板刷新的短暂间隔。
        await send('save', { key, base: '原记录', text: '错误覆盖' });
        assert.ok(screen().scope > scope);
        assert.equal(screen().reset, true);
        assert.equal(screen().page, 'list');
        assert.equal(screen().data.rows[0].key, key);
        await send('heart', { scope, key });
        await send('config');
        await send('setting', { scope, key: 'enabled', value: false });
        assert.deepEqual(writes, { metadata: 0, settings: 0 });
        assert.equal(state().on, true);
        assert.equal(state().book.leaves[key].text, '原记录');
        assert.equal(state().book.leaves[key].heart, false);
        await send('list', { tab: 0 });
        await send('heart', { key });
        assert.equal(state().book.leaves[key].heart, true);
    });
}

test('提取样本按需返回，旧票据和已被编辑的样本均不可覆盖当前摘要', async t => {
    const { add, send, last, screen, writes } = fixture(t);
    const raw = 'scene: 夜晚\nplot: 到站';
    const { key, leaf } = add(raw);
    await send('ready');
    await send('choose', { key });
    assert.equal(screen().pick, true);
    assert.equal(last('sample'), undefined);
    assert.doesNotMatch(JSON.stringify(screen()), /夜晚/);
    await send('sample');
    const sample = last('sample');
    assert.deepEqual(sample.source, { raw, end: 0, review: false });
    await send('sample');
    const current = last('sample');
    assert.notEqual(current.ticket, sample.ticket);
    const rule = { shape: 'lines:scene|plot', chosen: ['plot'] };
    const apply = ticket => send('rule', { ticket, rule, apply: true, fromSample: true });
    await apply(sample.ticket);
    assert.equal(leaf.text, raw);
    editLeaf(key, 'save', '手工修订');
    await apply(current.ticket);
    assert.equal(last('ruleResult').ok, false);
    assert.equal(leaf.text, '手工修订');
    assert.equal(writes.settings, 0);
});

test('第一次启用后保持在设置页，旧作用域随存档创建而失效', async t => {
    const { ctx, send, screen } = fixture(t);
    delete ctx.chatMetadata[KEY];
    await send('ready');
    await send('config');
    const old=screen().scope;
    await send('setting', { key: 'enabled', value: true });
    assert.equal(screen().on, true);
    assert.equal(screen().page, 'config');
    assert.notEqual(screen().scope, old);
});

test('指定楼层仅用于本次提取预览，重新打开时选择最新样例', async t => {
    const { add, send, last } = fixture(t);
    const first=add('plot: 旧站\nscene: 清晨');
    add('plot: 新站\nscene: 夜晚');
    await send('ready');
    await send('choose', { key: first.key });
    await send('sample');
    assert.equal(last('sample').source.end, 0);
    await send('sample');
    assert.equal(last('sample').source.end, 1);
});

test('决策测试中换连接，允许再次测试且不把旧结果显示给新连接', async t => {
    const { ctx, prefs, send, last } = fixture(t);
    prefs.recall=true;
    await send('ready');
    await send('config');
    const started=new Promise(onStart=>{
        ctx.ConnectionManagerRequestService.sendRequest=()=>new Promise(resolve=>onStart(resolve));
    });
    const pending=send('test');
    const complete=await started;
    await send('setting', { key:'judge', value:'' });
    complete({content:'{"picks":[]}'});
    await pending;
    assert.match(last('tested').message, /重新测试/);
    await send('test');
    assert.match(last('tested').message, /选择决策连接/);
});

test('无效连接和越界层级不得写入，在列表页无法修改总结设置', async t => {
    const { add, send, prefs, writes } = fixture(t);
    add('到站');
    await send('ready');
    const before = structuredClone(prefs);
    await send('setting', { key: 'auto', value: true });
    await send('config');
    for (const [key, value] of [['profile', '不存在'], ['judge', '不存在'], ['limit.9', 5], ['limit.1', 1], ['note', 'content']]) {
        await send('setting', { key, value });
    }
    assert.deepEqual(prefs, before);
    assert.equal(writes.settings, 0);
    await send('setting', { key: 'limit.1', value: 4 });
    assert.equal(prefs.counts[1], 4);
    assert.equal(writes.settings, 1);
});

test('决策连接错误信息留在主页面，切换聊天后丢弃旧连接测试结果', async t => {
    const { ctx, panel, prefs, send, last } = fixture(t);
    const service = ctx.ConnectionManagerRequestService;
    await send('ready');
    await send('config');
    await send('test');
    assert.equal(last('tested'), undefined);
    prefs.recall = true;
    service.sendRequest = async () => { throw Error('禁止转发服务端诊断'); };
    await send('test');
    const failure = last('tested');
    assert.match(failure.message, /失败/);
    const started = new Promise(onStart => {
        service.sendRequest = () => new Promise(reply => onStart(reply));
    });
    const pending = send('test');
    const reply = await started;
    ctx.chatId = '聊天乙';
    panel.refresh();
    reply({ content: '{"picks":[]}' });
    await pending;
    assert.equal(last('tested'), failure);
});
