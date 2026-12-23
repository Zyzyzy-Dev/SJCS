import test from 'node:test';
import assert from 'node:assert/strict';
import { capture,defaults,emptyBook,KEY,project } from '../src/features/core.js';
import { inspectFields } from '../src/features/fields.js';
import { state, currentView, runtime } from '../src/host/session.js';
import { deleteSummary } from '../src/host/summary.js';
import { intercept } from '../src/host/generation.js';
import { saveRule, sampleFor, cleanReply, editLeaf } from '../src/host/notes.js';
import { summarize,makeNode,clockPrompt } from '../src/features/model.js';
import {history} from './history-expected.mjs';
const A=n=>'serial: No.'+n+'\ntime: 不要保留的时间\nscene: 旧状态\nplot: 见面'+n+'\necho：旧对白';
const B=n=>'标题 # 新状态 # 返程'+n;
const pick=(sample,...chosen)=>({shape:inspectFields(sample).shape,chosen});
function mock() {
    let preset='A';
    const book={...emptyBook(),enabled:true},prefs={...defaults(),keep:1,reserve:0,auto:false,stripNote:true,clock:'off'};
    const ctx={chat:[],chatId:'mock',characterId:0,characters:[{avatar:'case'}],chatMetadata:{[KEY]:book},extensionSettings:{[KEY]:prefs},
        getPresetManager(){return {getSelectedPresetName:()=>preset};},saveSettingsDebounced(){},saveMetadataDebounced(){},
        saveChat:async()=>{},getRequestHeaders(){return {}}};
    globalThis.SillyTavern={getContext:()=>ctx};
    prefs.chats[state().id]=true;
    const add=text=>{
        const s=state(),i=ctx.chat.length;
        ctx.chat.push({name:'甲',send_date:i,mes:'<content>正文</content><meow_FM>'+text+'</meow_FM>'});
        capture(book,ctx.chat,i,s.tags,undefined,false,s);
        return project(ctx.chat,book,0).rows.at(-1);
    };
    return {book,prefs,ctx,add,switchTo:p=>{preset=p;}};
}
test('同一预设前13条用 A，第14条换成 B。保留已有记录，明确选中才更新本楼，无双份摘要',async t=>{
    const f=mock();const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old;});
    globalThis.fetch=async()=>Response.json([{chat_metadata:f.ctx.chatMetadata},...f.ctx.chat]);
    saveRule(state(),pick(A(1),'plot'));
    for(let i=1;i<=13;i++){
        const r=f.add(A(i));assert.equal(r.text,'见面'+i);
        assert.ok(await cleanReply(state(),r.end));
        assert.equal(f.ctx.chat[r.end].mes,'<content>正文</content>');
    }
    const snapshot=structuredClone(f.book.leaves);
    assert.equal(sampleFor(state()),undefined);
    assert.doesNotMatch(JSON.stringify(snapshot),/旧状态|旧对白|不要保留|No\./);
    const r=f.add(B(14));
    assert.equal(r.text,B(14));assert.ok(r.leaf.review);
    assert.ok(await cleanReply(state(),r.end));
    const sample=sampleFor(state());
    assert.equal(sample.raw,B(14));
    saveRule(state(),pick(sample.raw,'第 3 段'),sample,true);
    assert.equal(r.leaf.text,'返程14');
    assert.equal(r.leaf.review,undefined);
    assert.equal(f.add(B(15)).text,'返程15');
    for(const [key,leaf] of Object.entries(snapshot)) assert.deepEqual(f.book.leaves[key],leaf);
    assert.doesNotMatch(JSON.stringify([f.book,f.prefs.rules]),/标题|新状态|旧状态/);
    assert.equal(sampleFor(state()).raw,B(15));
});
test('切换预设隔离选择，下条再选，默认不回改已提取的楼层，完整保留可恢复',()=>{
    const f=mock();saveRule(state(),pick(A(1),'plot'));
    assert.equal(f.add(A(1)).text,'见面1');
    f.switchTo('B');assert.equal(sampleFor(state()),undefined);
    assert.equal(f.add(A(2)).text,A(2));
    f.switchTo('A');assert.equal(f.add(A(3)).text,'见面3');
    saveRule(state(),{waiting:true});
    const r=f.add(B(4));assert.ok(r.leaf.review);
    saveRule(state(),pick(B(4),'第 3 段'),sampleFor(state()),false);
    assert.equal(r.leaf.text,B(4));assert.equal(f.add(B(5)).text,'返程5');
    saveRule(state(),null);assert.equal(f.add(B(6)).text,B(6));
});
test('拒绝跨预设、换候选、编辑后过期的预览，不能用格式覆盖手填',()=>{
    const f=mock(),r=f.add(A(1));
    const s=state(), sample=sampleFor(s),rule=pick(A(1),'plot');
    f.switchTo('B');assert.throws(()=>saveRule(s,rule,sample,true),/预设/);f.switchTo('A');
    f.ctx.chat[0].swipe_id=1;assert.throws(()=>saveRule(s,rule,sample,true),/变化/);f.ctx.chat[0].swipe_id=0;
    editLeaf(r.key,'save','补充');assert.throws(()=>saveRule(s,rule,sample,true),/变化/);
    assert.equal(r.leaf.text,'补充');assert.equal(sampleFor(state(),r.key),undefined);assert.equal(state().rule,undefined);
    assert.doesNotMatch(JSON.stringify(r.leaf),/旧对白/);
});
test('对已合并楼层筛选，爱心核对使用新内容，正文仍注入原总结',async()=>{
    const f=mock();const r=f.add(A(1));f.add(A(2));
    const v=currentView(),spec=summarize(v.roots,v.rows,f.ctx.chat,f.prefs);
    f.book.nodes.push(makeNode(v.roots,spec.inputs,'{"segments":[{"end":1,"text":"原总结"}]}'));
    editLeaf(r.key,'heart');
    saveRule(state(),pick(A(1),'plot'),sampleFor(state(),r.key),true);
    const u=currentView();assert.equal(u.archives[0].text,'原总结');
    assert.equal(u.covered[0].time,'');
    assert.equal(u.covered[0].text,'见面1');
    const upper=summarize(u.roots,u.rows,f.ctx.chat,f.prefs);
    assert.equal(upper.inputs[0].checks[0].text,'见面1');
    const core=f.ctx.chat.map((m,index)=>({...m,index}));await intercept(core,8192,null,'normal');
    assert.deepEqual(core.map(m=>m.mes),[history('原总结'),clockPrompt(state().tags),f.ctx.chat.at(-1).mes]);
});
test('删除无法读回时，保留旧总结和保护组',async t=>{
    const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});
    const f=mock();f.add(A(1));f.add(A(2));
    const v=currentView(),spec=summarize(v.roots,v.rows,f.ctx.chat,f.prefs);
    const node=makeNode(v.roots,spec.inputs,'{"segments":[{"end":1,"text":"谨慎保存"}]}');
    f.book.nodes.push(node);
    globalThis.fetch=async()=>Response.json([],{status:500});
    await deleteSummary(node.id,f.book);
    assert.match(runtime.status,/未能确认删除/);
    assert.equal(currentView().archives[0].id,node.id);assert.equal(f.book.holds,undefined);
});
