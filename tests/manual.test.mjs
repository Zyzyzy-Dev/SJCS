import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/features/core.js';
import { state, currentView } from '../src/host/session.js';
import { editLeaf } from '../src/host/notes.js';
import {summarize,makeNode} from '../src/features/model.js';
const tags={note:'meow_FM',body:'content'};
const body='<story_time>冬夜 | 子时</story_time><content>她在雨里等车。</content>';
const note='<meow_FM>她等车。</meow_FM>';
const bar='<status>下雨</status>';
function setup(legacy=false,raw=body+'\n'+note+'\n\n'+bar){
    const book=core.emptyBook(),prefs={...core.defaults(),auto:false,keep:1,reserve:0};
    const m={name:'甲',send_date:2,gen_started:1,swipe_id:0,mes:raw};
    const chat=[{name:'甲',send_date:0,mes:'开场'}, {name:'乙',is_user:true,send_date:1,mes:'等车'},m,
        {name:'乙',is_user:true,send_date:3,mes:'上车'}, {name:'甲',send_date:4,mes:'车到'}];
    const ctx={chat,chatId:'演示',characterId:0,characters:[{avatar:'a'}],chatMetadata:{[core.KEY]:book},
        extensionSettings:{[core.KEY]:prefs},saveMetadataDebounced(){}};
    globalThis.SillyTavern={getContext:()=>ctx};
    prefs.chats[state().id]=true;book.enabled=true;
    // test.5 records were indexed by raw message content, with no generation anchor.
    const take=()=>{
        core.capture(book,chat,2,tags);
        if(legacy) delete book.leaves[core.source(m)].anchor;
    };
    core.capture(book,chat,0,tags);take();
    const key=core.source(m);
    book.leaves[key].heart=true;
    const row=()=>core.project(chat,book,1).rows[1];
    return {m,book,prefs,chat,ctx,key,take,row};
}
test('test.5 可复现，test.6 识别夹在正文和状态栏中间、旧版已手删的摘要',()=>{
    const f=setup(true);
    f.m.mes=body+'\n\n'+bar; f.take();
    assert.match(f.row().leaf.error,/未找到/);
    const raw=JSON.stringify(f.chat);
    const r=currentView().rows[1];
    assert.equal(r.key,f.key);assert.equal(r.text,'她等车。');assert.equal(r.leaf.heart,true);
    assert.equal(JSON.stringify(f.chat),raw);
    f.ctx.chatMetadata[core.KEY]=structuredClone(f.book);
    assert.equal(currentView().rows[1].id,r.id);
});
test('旧版先更新再手删，或关掉自动清理后直接删，时间、爱心和既有 L1 保留',()=>{
    for(const legacy of [true,false]){
        const f=setup(legacy);
        assert.equal(f.prefs.stripNote,false);
        const view=currentView(),batch=view.roots;
        const spec=summarize(batch,view.rows,f.chat,f.prefs);
        f.book.nodes.push(makeNode(batch,spec.inputs,JSON.stringify({segments:[{end:2,text:'她在等车。'}]})));
        const id=currentView().archives[0].id;
        f.m.mes=body+'\n'+bar;
        for(let i=0;i<2;i++)assert.equal(core.capture(f.book,f.chat,2,tags),false);
        const r=currentView().rows[1];
        assert.equal(r.key,f.key);assert.equal(r.detached,true);assert.equal(r.leaf.heart,true);
        assert.equal(r.time,'冬夜 — 子时');assert.equal(currentView().archives[0].id,id);
        assert.equal(Object.keys(f.book.leaves).length,2);
        assert.equal(core.backup(currentView()).leaves[1].text,'她等车。');
    }
});
test('旧版已有的提取值可以恢复，手删前后均可修改摘要、取消爱心，撤销删除仍为同一份记录',()=>{
    const f=setup(); const original=f.m.mes;
    f.book.leaves[f.key].presetText='她等车。';
    editLeaf(f.key,'save','人工补充');
    f.m.mes=body+bar;f.take();assert.equal(f.row().text,'人工补充');
    editLeaf(f.key,'save','改过');editLeaf(f.key,'heart');
    assert.equal(f.row().text,'改过');assert.equal(f.row().leaf.heart,false);
    editLeaf(f.key,'retry');assert.equal(f.row().text,'她等车。');
    f.m.mes=original;assert.equal(f.row().key,f.key);assert.equal(f.row().detached,false);
    assert.equal(f.row().leaf.heart,false);
});
test('无正文标签、只清空摘要内容、正文内嵌摘要均可保留',()=>{
    for(const [before,after] of [['正文\n'+note,'正文'],[body+note,body+'<meow_FM> </meow_FM>'],
        ['<content>正文'+note+'</content>','<content>正文</content>']]){
        const f=setup(false,before);
        f.m.mes=after;f.take();assert.equal(f.row().key,f.key);assert.equal(f.row().text,'她等车。');
    }
});
test('换候选、换生成时间均不借用原摘要，同次生成改正文和摘要标签不更新已保存的摘要',()=>{
    for(const change of [{swipe_id:1},{send_date:100},{gen_started:100}]){
        const f=setup();
        Object.assign(f.m,{mes:body},change);
        f.take();assert.ok(f.row().leaf.error);assert.notEqual(f.row().key,f.key);
    }
    const f=setup();
    for(const mes of ['<content>故事变了</content>',body+'<meow_FM>',body+'<meow_FM>新摘要</meow_FM>']){
        f.m.mes=mes;f.take();assert.equal(f.row().text,'她等车。');
    }
});
test('旧版错误记录无法精确重建或有多个可匹配的版本时不自动指定',()=>{
    for(const ambiguous of [false,true]){
        const f=setup(true,body+note);
        if(ambiguous){f.m.mes=body+'<meow_FM>不同摘要</meow_FM>';f.take();}
        f.m.mes=ambiguous?body:body.replace('等车','买花');f.take();
        assert.ok(currentView().rows[1].leaf.error);
    }
});
