import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, defaults, emptyBook, capture, nextBatch } from '../src/features/core.js';
import { syncVisibility, currentView, state, enable } from '../src/host/session.js';
import { deleteSummary } from '../src/host/summary.js';
import { intercept } from '../src/host/generation.js';
import { editLeaf } from '../src/host/notes.js';
import { bind } from '../src/host/events.js';
import { summarize, makeNode, clockPrompt } from '../src/features/model.js';
import {start,end,history} from './history-expected.mjs';

const tags={body:'content',note:'meow_FM'};
const user=i=>'玩家发言 '+i;
const body=i=>'<content>角色正文 '+i+'</content>';
const note=i=>'摘要 '+i;
const l0=(...ids)=>history(...ids.map(note));
const full=(start,end)=>Array.from({length:end-start+1},(_,j)=>j+start).map(i=>i%2?user(i):body(i));
const hidden=ctx=>ctx.chat.flatMap((m,i)=>m.is_system?[i]:[]);
const markers=ctx=>ctx.chat.flatMap((m,i)=>m.sjcs_hidden?[i]:[]);
const clone=x=>JSON.parse(JSON.stringify(x));

// Capture as in a test.10 archive, then switch on the new hide behavior.
function setup({end=14,missing=[],...options}={}){
    const book=emptyBook();
    const prefs={...defaults(),auto:false,keep:5,reserve:5,counts:[10,5,2],clock:'off',...options};
    const chat=Array.from({length:end+1},(_,i)=>({
        name:i%2?'我':'甲',send_date:1782000000000+i,is_user:!!(i%2),is_system:false,
        mes:i%2 ? user(i) : body(i)+(missing.includes(i)?'':'<meow_FM>'+note(i)+'</meow_FM>'),
        extra:{custom:i},
    }));
    let saved=0;
    const save=()=>{saved++;};
    const ctx={chat,chatId:'mock',characterId:0,characters:[{avatar:'fixture.png'}],
        extensionSettings:{[KEY]:prefs},chatMetadata:{[KEY]:book},saveSettingsDebounced(){},
        saveChatDebounced:save,saveMetadataDebounced:save,saveChat:async()=>save(),getRequestHeaders:()=>({})};
    globalThis.SillyTavern={getContext:()=>ctx};
    for(let i=0;i<=end;i+=2)capture(book,chat,i,tags);
    return {ctx,chat,prefs,book,count:()=>saved};
}

// ST first removes is_system messages. Old bodies and old message indices
// must not be present in the input passed to the generation interceptor.
async function send(ctx,type='normal'){
    const core=ctx.chat.filter(m=>!m.is_system);
    if(type==='swipe')core.pop();
    const items=core.map((m,index)=>({...m,index,mes:m.mes.replace(/<meow_FM>.*?<\/meow_FM>/gs,'')}));
    await intercept(items,8192,null,type);
    for(const m of items) {
        if(!Number.isInteger(m.index))assert.equal(m.extra?.type,'narrator');
        else assert.equal(m.is_user,core[m.index].is_user);
    }
    if(!ctx.chatMetadata[KEY].enabled || type==='continue') return items.map(m=>m.mes);
    const prompt=items.at(-2);
    assert.equal(prompt.extra?.type,'narrator');
    assert.deepEqual(items.filter(m=>m.mes.includes('<story_start>')),[prompt]);
    assert.deepEqual(items.filter(m=>m.mes.includes('<story_end>')),[prompt]);
    if(ctx.extensionSettings[KEY].recall) {
        assert.ok(prompt.mes.endsWith('\n\n'+clockPrompt(tags)));
        assert.equal(prompt.mes.split('<story_start>').length,2);
        return items.map(m=>m.mes);
    }
    assert.equal(prompt.mes,clockPrompt(tags));
    return items.toSpliced(-2,1).map(m=>m.mes);
}
async function archive(f,text) {
    const v=currentView(),batch=await nextBatch(v,f.chat,f.prefs,async()=>1);
    assert.ok(batch,'hidden L0 and active summaries must remain mergeable');
    const spec=summarize(batch,v.rows,f.chat,f.prefs);
    const node=makeNode(batch,spec.inputs,JSON.stringify({segments:[{end:spec.inputs.length,text}]}));
    f.book.nodes.push(node);
    syncVisibility();
    return {node,spec};
}

test('5/5/10 在第 14 楼原生隐藏 0–4，L0 在过滤后按原序注入；关闭时原样释放',async()=>{
    const f=setup(), before=clone(f.chat);
    enable(true);
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4]);
    assert.deepEqual(markers(f.ctx),hidden(f.ctx));
    assert.equal(currentView().rows.length,8);
    assert.equal(currentView().archives.length,0);
    assert.deepEqual(await send(f.ctx),[l0(0,2,4),...full(5,14)]);
    const saves=f.count();
    syncVisibility();syncVisibility();
    assert.equal(f.count(),saves,'unchanged window does not enqueue duplicate saves');
    assert.deepEqual(f.chat.map(m=>m.mes),before.map(m=>m.mes));
    enable(false);
    assert.deepEqual(hidden(f.ctx),[]);
    assert.deepEqual(markers(f.ctx),[]);
    assert.deepEqual(f.chat.map(m=>m.extra),before.map(m=>m.extra));
    assert.deepEqual(await send(f.ctx),full(0,14));
    enable(true);
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4]);
});

test('暂停时恢复原来没有 is_system 的楼层，柏宝书后来接管的楼层仍隐藏',async()=>{
    const f=setup();
    delete f.chat[0].is_system;
    enable(true);
    assert.equal(f.chat[0].is_system,true);
    f.chat[2].extra.bbs_hidden=true;
    syncVisibility();
    assert.equal(f.chat[2].sjcs_hidden,undefined);
    assert.equal(f.chat[2].is_system,true);
    assert.doesNotMatch((await send(f.ctx)).join('\n'),/摘要 2/);
    enable(false);
    assert.ok(!Object.hasOwn(f.chat[0],'is_system'));
    assert.deepEqual(hidden(f.ctx),[2]);
    assert.equal(f.chat[2].extra.bbs_hidden,true);
    assert.deepEqual(markers(f.ctx),[]);
});

test('酒馆事件自动同步隐藏区间，预览不写入，左滑中止恢复，回删后重新计数',async()=>{
    const f=setup(), handlers={};
    f.ctx.eventTypes=Object.fromEntries(['APP_READY','CHAT_CHANGED','GENERATION_AFTER_COMMANDS','GENERATION_STOPPED','MESSAGE_DELETED'].map(n=>[n,n]));
    f.ctx.eventSource={on:(k,fn)=>{handlers[k]=fn;}};
    f.prefs.chats[state().id]=true;
    f.book.enabled=true;
    bind();
    handlers.APP_READY();
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4]);
    const count=f.count();
    handlers.GENERATION_AFTER_COMMANDS('swipe',{},true);
    assert.equal(f.count(),count);
    handlers.GENERATION_AFTER_COMMANDS('swipe',{},false);
    assert.deepEqual(hidden(f.ctx),[0,1,2]);
    assert.deepEqual(await send(f.ctx,'swipe'),[l0(0,2),...full(3,13)]);
    handlers.GENERATION_STOPPED();
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4]);
    f.chat.splice(11);
    handlers.MESSAGE_DELETED();
    assert.deepEqual(hidden(f.ctx),[0]);
    f.ctx.chatId='another';
    handlers.CHAT_CHANGED();
    assert.deepEqual(hidden(f.ctx),[]);
});

test('原生隐藏后重载，修改 keep、保留玩家发言、缩回窗口都不会漏掉或重复插入摘要',async()=>{
    const f=setup();
    enable(true);
    f.ctx.chat=clone(f.chat);
    f.ctx.chatMetadata=clone(f.ctx.chatMetadata);
    syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4]);
    assert.deepEqual(await send(f.ctx),[l0(0,2,4),...full(5,14)]);
    f.prefs.users=true;syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0,2,4]);
    assert.deepEqual(await send(f.ctx),[start+note(0),user(1),note(2),user(3),note(4)+end,...full(5,14)]);
    f.prefs.keep=7;syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0]);
    assert.deepEqual(await send(f.ctx),[l0(0),...full(1,14)]);
    f.prefs.keep=8;syncVisibility();
    assert.deepEqual(hidden(f.ctx),[]);
    assert.deepEqual(await send(f.ctx),full(0,14));
});

test('既有手动隐藏、其他插件隐藏和系统消息均不接管、注入或反向释放',async()=>{
    const f=setup();
    f.chat[1].is_system=true;
    f.chat[2].is_system=true;
    f.chat[2].extra.bbs_hidden=true;
    f.chat[3].is_system=true;
    f.chat[3].extra.type='narrator';
    const saved=clone(f.chat.slice(1,4));
    enable(true);syncVisibility();
    assert.deepEqual(f.chat.slice(1,4),saved);
    assert.deepEqual(markers(f.ctx),[0,4]);
    assert.deepEqual(await send(f.ctx),[l0(0),l0(4),...full(5,14)]);
    f.prefs.keep=9;syncVisibility();
    assert.deepEqual(hidden(f.ctx),[1,2,3]);
    enable(false);
    assert.deepEqual(f.chat.slice(1,4),saved);
    assert.deepEqual(hidden(f.ctx),[1,2,3]);
});

test('摘要缺失形成可见缺口，手动补填后能按原序填回；候选切换、切回仅影响这一轮',async()=>{
    const f=setup({missing:[2]});
    enable(true);
    assert.deepEqual(hidden(f.ctx),[0,3,4]);
    assert.deepEqual(await send(f.ctx),[l0(0),...full(1,2),l0(4),...full(5,14)]);
    const row=currentView().rows.find(r=>r.end===2);
    editLeaf(row.key,'save',note(2));syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4]);
    const original=clone(f.chat[2]);
    Object.assign(f.chat[2],{swipe_id:1,mes:'候选二'});
    syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0,3,4]);
    assert.deepEqual(await send(f.ctx),[l0(0),user(1),'候选二',l0(4),...full(5,14)]);
    Object.assign(f.chat[2],{swipe_id:0,mes:original.mes});
    syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4]);
    assert.deepEqual(await send(f.ctx),[l0(0,2,4),...full(5,14)]);
});

test('swipe 开始前多释放一轮，取消后回到五轮；删除末尾时释放退回正文窗口的那轮',async()=>{
    const f=setup();enable(true);
    syncVisibility(state(),f.prefs.keep+1);
    assert.deepEqual(hidden(f.ctx),[0,1,2]);
    assert.deepEqual(await send(f.ctx,'swipe'),[l0(0,2),...full(3,13)]);
    syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4]);
    f.chat.splice(13);
    syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0,1,2]);
    assert.deepEqual(await send(f.ctx),[l0(0,2),...full(3,12)]);
});

test('隐藏的 L0 可编辑、点心、合并 L1/L2、决策召回；逐层删除后释放对应的玩家楼',async t=>{
    const f=setup({end:10,users:true,keep:1,reserve:0,counts:[2,2]});
    enable(true);
    const row=currentView().rows.find(r=>r.end===2);
    editLeaf(row.key,'heart');
    const a=await archive(f,'小结甲'),b=await archive(f,'小结乙');
    assert.equal(a.node.level,1);assert.equal(b.node.level,1);
    assert.deepEqual(hidden(f.ctx),[0,1,2,3,4,5,6,7,8]);
    editLeaf(row.key,'save','改后的心愿');
    const high=await archive(f,'大结');
    assert.equal(high.node.level,2);
    assert.equal(high.spec.inputs[0].checks[0].text,'改后的心愿');
    assert.deepEqual(await send(f.ctx),[history('大结'),...full(9,10)]);
    f.chat.push({name:'我',is_user:true,is_system:false,send_date:1782000000011,mes:'心愿是什么？'});
    Object.assign(f.prefs,{recall:true,judge:'fake',full:true});
    const calls=[];
    f.ctx.ConnectionManagerRequestService={
        getSupportedProfiles:()=>[{id:'fake'}],
        sendRequest:async(_id,messages)=>{
            calls.push(JSON.parse(messages.at(-1).content));
            return {content:JSON.stringify({picks:[{id:2,score:98,full:true}]})};
        },
    };
    const sent=await send(f.ctx);
    assert.equal(calls.length,1);assert.equal(calls[0].candidates[1].summary,'改后的心愿');
    assert.match(sent.at(-2),/【相关往事.*\n角色正文 2/);
    assert.equal(sent.filter(t=>t.includes('【相关往事')).length,1);
    assert.deepEqual(sent.slice(0,-2),[history('大结'),...full(9,10)]);
    assert.equal(sent.at(-1),'心愿是什么？');
    f.prefs.recall=false;
    const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old;});
    globalThis.fetch=async()=>Response.json([{chat_metadata:f.ctx.chatMetadata},...f.chat]);
    await deleteSummary(high.node.id,f.book);syncVisibility();
    assert.deepEqual(await send(f.ctx),[history('小结甲','小结乙'),...full(9,10),'心愿是什么？']);
    await deleteSummary(a.node.id,f.book);syncVisibility();
    assert.deepEqual(hidden(f.ctx),[0,2,4,5,6,7,8]);
    assert.deepEqual(await send(f.ctx),[start+note(0),user(1),'改后的心愿',user(3),note(4)+'\n\n小结乙'+end,...full(9,10),'心愿是什么？']);
    assert.equal(currentView().rows.find(r=>r.end===2).leaf.heart,true);
});
