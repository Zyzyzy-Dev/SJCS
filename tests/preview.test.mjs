import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,KEY,emptyBook,capture} from '../src/features/core.js';
import { state, currentView, syncVisibility } from '../src/host/session.js';
import { intercept } from '../src/host/generation.js';
import {previewSlots,updatePreview} from '../src/host/preview.js';
import {summarize,makeNode,clockPrompt} from '../src/features/model.js';
import {start,end,history} from './history-expected.mjs';

const system=content=>({role:'system',content});
const recent=first=>Array.from({length:15-first},(_,j)=>j+first).map(i=>i%2
    ? {role:'user',content:'User '+i} : {role:'assistant',content:'Body '+i});
const notes=users=>users ? [
    system(start+'Note 0'),{role:'user',content:'User 1'},system('Note 2'),
    {role:'user',content:'User 3'},system('Note 4'+end),
] : [system(history('Note 0','Note 2','Note 4'))];

function fixture() {
    const chat=Array.from({length:15},(_,i)=>({mes:i%2?'User '+i:'Body '+i+'<meow_FM>Note '+i+'</meow_FM>',name:i%2?'player':'ai',send_date:i,is_user:!!(i%2)}));
    const book={...emptyBook(),enabled:true};
    const prefs={...defaults(),keep:5,reserve:5,users:false,recall:true,judge:'do not request'};
    const ctx={mainApi:'openai',characterId:0,chat,chatId:'mock',characters:[{avatar:'fixture'}],extensionSettings:{[KEY]:prefs},chatMetadata:{[KEY]:book}};
    globalThis.SillyTavern={getContext:()=>ctx};
    prefs.chats[state().id]=true;
    for(let i=0;i<chat.length;i++)capture(book,chat,i,state().tags);
    const named=(identifier,role,content)=>({identifier,role,content});
    const data=chat.map((m,i)=>named('chatHistory-'+(i+1),m.is_user?'user':'assistant',m.is_user?m.mes:'Body '+i));
    const prefix=named('newMainChat','system','Begin');
    const items=[prefix,...data];
    const history={getCollection:()=>items,getChat:()=>items.map(({role,content})=>({role,content}))};
    const intro=named('main','system','Body 0'),suffix=named('extra','system','End');
    const all={flatten:()=>[intro,...items,suffix],getItemByIdentifier:id=>id==='chatHistory'?history:null};
    const manager={messages:all,populateTokenCounts(m){assert.equal(m,all);this.counted=true;}};
    const api={promptManager:manager,Message:{createAsync:async(role,content,id)=>named(id,role,content)}};
    const event=()=>({dryRun:true,chat:all.flatten().map(({role,content})=>({role,content}))});
    return {ctx,book,prefs,chat,items,history,manager,api,event};
}
test('dry-run 同步管理器、副本及计数；不动源楼、发言选项和同文预设',async()=>{
    for(const users of [false,true]){
        const f=fixture();f.prefs.users=users;
        const raw=JSON.stringify(f.chat),data=f.event();
        await updatePreview(data,f.api);
        assert.equal(JSON.stringify(f.chat),raw);
        assert.ok(f.manager.counted);
        assert.equal(data.chat[0].content,'Body 0');
        assert.equal(data.chat.at(-1).content,'End');
        assert.deepEqual(data.chat.slice(1,-1),f.history.getChat());
        assert.deepEqual(data.chat.slice(1,-1),[system('Begin'),...notes(users),...recent(5)]);
    }
});
test('早期 L0 已合并时预览使用最高有效层，保留夹在中间的世界书与控制内容',async()=>{
    const f=fixture(),v=currentView(),batch=v.roots.slice(0,2);
    f.book.nodes.push(makeNode(batch,summarize(batch,v.rows,f.chat,f.prefs).inputs,'{"segments":[{"end":2,"text":"小总结"}]}'));
    f.items.splice(2,0,{role:'system',content:'world'});
    f.items.slice(1).forEach((m,i)=>m.identifier='chatHistory-'+(i+1));
    const data=f.event();await updatePreview(data,f.api);
    assert.deepEqual(data.chat.slice(2,-1),[system(history('小总结')),system('world'),system(history('Note 4')),...recent(5)]);
});
test('旧版关闭提示的聊天沿用已存故事时间，预览和发送前情一致，仅正式发送带上新提示',async()=>{
    const f=fixture();
    f.prefs.clock='off';
    f.prefs.recall=false;
    const rows=currentView().rows;
    rows[0].leaf.time='庆历四年冬至';
    rows[2].leaf.time='次日辰时';
    const before=structuredClone(f.book);
    const data=f.event();
    await updatePreview(data,f.api);
    const core=f.chat.map((m,index)=>({...m,index}));
    await intercept(core,8192,null,'normal');
    const expected=history('【庆历四年冬至】Note 0','Note 2','【次日辰时】Note 4');
    assert.deepEqual(data.chat.slice(2,-1),[system(expected),...recent(5)]);
    assert.equal(core[0].mes,expected);
    assert.equal(core[0].extra.type,'narrator');
    assert.equal(core.at(-2).extra?.type,'narrator');
    assert.equal(core.at(-2).mes,clockPrompt(state().tags));
    assert.deepEqual(core.toSpliced(-2,1).slice(1).map(m=>m.index),[5,6,7,8,9,10,11,12,13,14]);
    assert.doesNotMatch(JSON.stringify(data.chat),/story_start|story_end/);
    assert.deepEqual(f.book,before);
});
test('预览跳过真实请求、非当前聊天、已暂停、其他来源的请求和工具记录',async()=>{
    for(const kind of ['send','off','stale','other','tool']){
        const f=fixture(),data=f.event();
        if(kind==='send')data.dryRun=false;
        if(kind==='off')f.book.enabled=false;
        if(kind==='stale')f.api.Message.createAsync=async()=>{f.ctx.chatId='new';return {};};
        if(kind==='other')data.chat[3].content='unrelated';
        if(kind==='tool')f.items[2].tool_calls=[];
        const raw=JSON.stringify([f.items,data]);await updatePreview(data,f.api);
        assert.equal(JSON.stringify([f.items,data]),raw);
        assert.ok(!f.manager.counted);
    }
});
test('额外的同角色注入没有匹配把握时不替换，截断的前文不会补回',async()=>{
    const f=fixture();
    f.items.splice(1,0,{role:'assistant',content:'Injected'});
    f.items.slice(1).forEach((m,i)=>m.identifier='chatHistory-'+(i+1));
    assert.ok(!previewSlots(f.chat,f.items).has(0));
    const g=fixture();
    g.items.splice(1,3);
    const data=g.event();await updatePreview(data,g.api);
    assert.deepEqual(data.chat.slice(2,-1),[system(history('Note 4')),...recent(5)]);
});

test('原生隐藏后预览仅在紧邻的可见楼层前补入摘要，不能跨过已被裁掉的正文',async()=>{
    for(const [users,cropped] of [[false,false],[true,false],[false,true]]){
        const f=fixture();f.prefs.users=users;
        syncVisibility();
        const visible=f.items.slice(1).filter((m,i)=>!f.chat[i].is_system);
        visible.forEach((m,j)=>m.identifier='chatHistory-'+(j+1));
        f.items.splice(1,15,...visible.slice(cropped?2:0));
        const data=f.event();
        await updatePreview(data,f.api);
        assert.deepEqual(data.chat.slice(2,-1),cropped?recent(7):[...notes(users),...recent(5)]);
    }
});
