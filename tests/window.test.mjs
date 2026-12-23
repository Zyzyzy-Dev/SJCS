import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, capture, defaults, emptyBook, nextBatch } from '../src/features/core.js';
import { currentView, state } from '../src/host/session.js';
import { intercept } from '../src/host/generation.js';
import { makeNode, summarize, clockPrompt } from '../src/features/model.js';
import {start,end,history} from './history-expected.mjs';

const tags={body:'content',note:'meow_FM'};
const summary=i=>'摘要('+i+')';
const raw=i=>'<content>正文('+i+')</content>';
const user=i=>'发言('+i+')';
const floors=(from,to)=>Array.from({length:Math.floor((to-from)/2)+1},(_,j)=>from+2*j);
const recent=(from,to)=>Array.from({length:to-from+1},(_,j)=>(from+j)%2 ? user(from+j) : raw(from+j));

function setup(end=14,users=false,gap=-1){
    const book=emptyBook(), cfg={...defaults(),keep:5,reserve:5,counts:[10,5,2],clock:'off',users};
    const chat=Array.from({length:end+1},(_,i)=>({
        name:i%2?'玩家':'角色',is_user:!!(i%2),is_system:false,send_date:1766000000000+i,
        mes:i%2 ? user(i) : raw(i)+(gap===i?'':'<meow_FM>摘要('+i+')</meow_FM>'),
    }));
    const ctx={chat,characterId:0,characters:[{avatar:'fixture'}],chatId:'window',
        extensionSettings:{[KEY]:cfg},chatMetadata:{[KEY]:book}};
    globalThis.SillyTavern={getContext:()=>ctx};
    book.enabled=true;
    cfg.chats[state().id]=true;
    for(let i=0;i<=end;i+=2) capture(book,chat,i,tags);
    const batch=()=>nextBatch(currentView(),chat,cfg,async()=>1);
    async function request(type='normal',expectPrompt=type!=='continue'){
        // ST 1.18: filter visible history, drop the outgoing swipe, assign index,
        // and apply prompt-only regex without changing the stored messages.
        const original=structuredClone(chat);
        const visible=chat.filter(m=>!m.is_system);
        if(type==='swipe')visible.pop();
        const core=visible.map((m,index)=>({...m,index,mes:m.mes.replace(/<meow_FM>.*?<\/meow_FM>/gs,'')}));
        await intercept(core,8192,null,type);
        assert.deepEqual(chat,original,'interception must not mutate, remove or hide persisted floors');
        for(const m of core.filter(m=>/^(【前情提要】|摘要\()/.test(m.mes))) assert.equal(m.extra.type,'narrator');
        if(!expectPrompt) return core.map(m=>m.mes);
        assert.equal(core.at(-2).mes,clockPrompt(tags));
        assert.equal(core.at(-2).extra?.type,'narrator');
        return core.toSpliced(-2,1).map(m=>m.mes);
    }
    return {book,ctx,chat,cfg,request,batch};
}

for(const users of [false,true]){
    test('第14楼，正文5、保留摘要5、每10条小结，0/2/4立即发摘要，保留发言='+users,async()=>{
        const f=setup(14,users);
        assert.deepEqual(currentView().roots.map(r=>r.end),[0,2,4]);
        assert.equal(await f.batch(),null);
        const expected=users ? [start+summary(0),user(1),summary(2),user(3),summary(4)+end] : [history(summary(0),summary(2),summary(4))];
        assert.deepEqual(await f.request(),[...expected,...recent(5,14)]);
        f.chat.push({is_user:true,name:'玩家',send_date:1766000000015,mes:user(15)});
        assert.deepEqual(await f.request(),[...expected,...recent(5,15)]);
        assert.equal(f.book.nodes.length,0);
    });
}

test('正文窗口从第10楼才逐步挪出开场白，30及38楼未合并，40楼首次合并0~20，保留22~30摘要',async()=>{
    for(const end of [0,2,8,10,12,14,20,28,30,32,38,40]) {
        const f=setup(end);
        const cut=end-10;
        const l0=cut<0 ? [] : [history(...floors(0,cut).map(summary))];
        assert.deepEqual(await f.request(),[...l0,...recent(Math.max(0,cut+1),end)],'先发摘要再合并，楼层 '+end);
        const batch=await f.batch();
        if(end<40){assert.equal(batch,null);continue;}
        assert.deepEqual(batch.map(n=>n.end),floors(0,20));
        const spec=summarize(batch,currentView().rows,f.chat,f.cfg);
        f.book.nodes.push(makeNode(batch,spec.inputs,'{"segments":[{"end":11,"text":"合并0至20"}]}'));
        assert.equal(await f.batch(),null);
        assert.deepEqual(await f.request(),[history('合并0至20',...floors(22,30).map(summary)),...recent(31,40)]);
    }
});

test('重刷及切候选只计算实际发送的5条旧正文，续写保留当前楼',async()=>{
    const f=setup();
    const expected=[history(summary(0),summary(2)),...recent(3,13)];
    assert.deepEqual(await f.request('swipe'),expected);
    assert.deepEqual(await f.request('continue'),[history(summary(0),summary(2),summary(4)),...recent(5,14)]);
    f.chat.pop(); // ST removes the AI response before running regenerate interceptors.
    assert.deepEqual(await f.request('regenerate'),expected);
    assert.deepEqual(await f.request(),expected);
});

test('缺摘要的回合保留原文与玩家发言，不连带其他楼。换候选与切聊天不借用别处摘要',async()=>{
    const f=setup(14,false,2);
    const expected=[history(summary(0)),...recent(1,2),history(summary(4)),...recent(5,14)];
    assert.deepEqual(await f.request(),expected);
    f.chat[4].swipe_id=1;
    assert.deepEqual(await f.request(),[history(summary(0)),...recent(1,14)]);
    f.chat[4].swipe_id=0;
    f.ctx.chatId='未开启的另一聊天';
    assert.deepEqual(await f.request('normal',false),recent(0,14));
    f.ctx.chatId='window';
    assert.deepEqual(await f.request(),expected);
});

test('无摘要标签的第0楼沿用开场白，其他楼仍按5条正文边界替换',async()=>{
    const f=setup(14,false,0);
    assert.deepEqual(await f.request(),[history('正文(0)',summary(2),summary(4)),...recent(5,14)]);
});

test('另一个插件在两段历史中间插入内容，不能合并越过或改写该消息',async()=>{
    const f=setup();
    const foreign={name:'旁白',mes:'外部提示词',is_user:false,extra:{type:'narrator'}};
    const core=f.chat.map((m,index)=>({...m,index}));
    core.splice(3,0,foreign);
    await intercept(core,8192,null,'normal');
    assert.equal(core[1],foreign);
    assert.deepEqual(core.map(m=>m.mes),[
        history(summary(0),summary(2)),'外部提示词',history(summary(4)),...f.chat.slice(5,-1).map(m=>m.mes),clockPrompt(tags),f.chat.at(-1).mes,
    ]);
});
