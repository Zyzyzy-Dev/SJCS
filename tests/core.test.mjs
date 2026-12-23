import test from 'node:test';
import assert from 'node:assert/strict';
import {KEY, defaults, emptyBook, capture, project, backup, tagName, clockOf, block, nextBatch, source} from '../src/features/core.js';
import {clockPrompt,summarize,makeNode,recall} from '../src/features/model.js';
import {bounded} from '../src/host/requests.js';
import { state, runtime, cancel } from '../src/host/session.js';
import { merge } from '../src/host/summary.js';
import { intercept } from '../src/host/generation.js';

const tags={note:'摘要',body:'content'};
const msg=(i,is_user=!!(i%2))=>({name:is_user?'玩家':'阿宁',is_user,is_system:false,send_date:i,
    mes:is_user?'发言'+i:'<story_time>庆历四年 | 辰时</story_time><content>原文'+i+'</content><摘要>摘要'+i+'</摘要>'});
function fixture(end=30) {
    const book=emptyBook(),cfg={...defaults(),reserve:0},chat=Array.from({length:end+1},(_,i)=>msg(i));
    for(let i=0;i<=end;i+=2) capture(book,chat,i,tags);
    return {book,cfg,chat};
}
const encode=(end,text='这段前情')=>JSON.stringify({segments:[{end,text}]});
async function step(f,level=null) {
    const {chat,book,cfg}=f,view=project(chat,book,cfg.keep);
    const batch=await nextBatch(view,chat,cfg,s=>s.length,level);
    if(!batch) return;
    const spec=summarize(batch,view.rows,chat,cfg);
    const n=makeNode(batch,spec.inputs,encode(spec.inputs.length));
    book.nodes.push(n);
    return n;
}
for (const value of ['摘要','<摘要>','<摘要></摘要>']) test('标签 '+value,()=>assert.equal(tagName(value),'摘要'));
for (const value of ['<>','<摘要>','<摘要>  </摘要>','<摘要>…</摘要>','<摘要>1</摘要><摘要>2</摘要>',
    '<!-- <摘要>伪</摘要> -->','<think><摘要>伪</摘要></think>','~~~\n<摘要>伪</摘要>\n~~~'])
    test('不采集 '+value,()=>assert.ok(block(value,tags.note).error));
test('跨行原文保留代码与符号',()=>{
    const prose='甲\n~~~\nx\n~~~\n乙';
    assert.equal(block('<content>'+prose+'</content>',tags.body,true).text,prose);
    assert.equal(block('<摘要>甲\n乙</摘要>',tags.note).text,'甲\n乙');
});
test('时间、冲突、跨日和缺失',()=>{
    assert.ok(clockOf('<story_time>2026/3/2 20:10 | 2026/3/2 10:10</story_time>').conflict);
    assert.ok(!clockOf('<story_start>2026-03-02 23:50</story_start><story_end>2026-03-03 00:10</story_end>').conflict);
    assert.equal(clockOf('','time：冬至').time,'冬至');
    assert.equal(clockOf('').time,'');
});
test('分写提示使用实际正文标签，首尾各一对，保留古代与架空写法',()=>{
    const prompt=clockPrompt({body:'novel',note:'note'});
    for(const tag of ['story_start','story_end']) {
        assert.equal(prompt.split('<'+tag+'>').length-1,1);
        assert.equal(prompt.split('</'+tag+'>').length-1,1);
    }
    assert.match(prompt,/<novel>/);
    assert.match(prompt,/<\/novel>/);
    assert.match(prompt,/古风|古代/);
    assert.match(prompt,/架空|奇幻/);
    assert.match(prompt,/时辰|辰时/);
    assert.doesNotMatch(prompt,/story_time|<\/?content>/);
});
test('10 条摘要、5 个近期回合和不占名额的开场白',async()=>{
    const f=fixture(28);
    assert.equal(await step(f),undefined);
    f.chat.push(msg(29),msg(30));
    await step(f);
    const v=project(f.chat,f.book,5);
    assert.deepEqual(v.archives.map(n=>[n.start,n.end]),[[0,20]]);
    assert.equal(v.covered.length,11);
    assert.equal(project(f.chat,f.book,6).archives.length,0);
});
test('缺口不跨越、手填恢复、连续用户发言仅用于小总结',async()=>{
    const f=fixture(12),{chat,book,cfg}=f;
    chat.splice(1,0,msg(101));cfg.keep=1;cfg.counts=[5,2];
    chat[5].swipe_id=1;chat[5].mes='无摘要';
    capture(book,chat,5,tags);
    assert.equal(await step(f),undefined);
    capture(book,chat,5,tags,'补填');
    cfg.users=true;
    const view=project(chat,book,1),batch=await nextBatch(view,chat,cfg);
    const arg=summarize(batch,view.rows,chat,cfg);
    assert.match(JSON.stringify(arg.data),/发言101.*发言1.*摘要2.*补填/);
    cfg.users=false;
    assert.doesNotMatch(JSON.stringify(summarize(batch,view.rows,chat,cfg).data),/发言/);
});
test('Token 阈值逐级生效，单条不反复升层',async()=>{
    const f=fixture(10);
    Object.assign(f.cfg,{keep:1,tokens:[1,8,1,1],mode:'tokens'});
    for(let i=0;i<20;i++) if(!await step(f))break;
    assert.equal(Math.max(...f.book.nodes.map(n=>n.level)),3);
    assert.ok(f.book.nodes.filter(n=>n.level>1).every(n=>n.children.length>=2));
});
test('覆盖到 L4、爱心随段、单条编辑只回退受影响的部分',async()=>{
    const f=fixture(18),{chat,book,cfg}=f;
    Object.assign(cfg,{keep:1,counts:[1,2],users:true});
    book.leaves[source(chat[4])].heart=true;
    for(let i=0;i<14;i++) await step(f);
    const view=project(chat,book,1),batch=await nextBatch(view,chat,cfg);
    assert.equal(batch[0].level,3);
    const spec=summarize(batch,view.rows,chat,cfg);
    assert.match(JSON.stringify(spec.data[0]),/摘要4/);
    assert.doesNotMatch(JSON.stringify(spec.data[1]),/摘要4/);
    assert.doesNotMatch(JSON.stringify(spec.data),/发言/);
    await step(f);
    assert.deepEqual(project(chat,book,1).archives.map(n=>n.level),[4]);
    const persisted=JSON.parse(JSON.stringify(book));
    assert.equal(project(chat,persisted,1).archives[0].level,4);
    chat[4].swipe_id=1;
    const updated=project(chat,book,1);
    assert.deepEqual(updated.archives.map(n=>n.level),[1,2,3]);
    assert.equal(updated.covered.some(n=>n.end===4),false);
    assert.doesNotMatch(JSON.stringify(backup(updated)),/原文|发言|摘要4/);
    chat[4].swipe_id=0;
    assert.equal(project(chat,book,1).archives[0].level,4);
    chat.splice(4,1);
    assert.ok(project(chat,book,1).archives.every(n=>n.level<4));
});
test('分段要求完整且有序',()=>{
    const source=[{level:0,id:'x'}],inputs=[{from:'a',to:'a'},{from:'b',to:'b'}];
    for(const raw of ['{}','no',encode(1),encode(2,' '),encode(3),JSON.stringify({segments:[{end:2,text:'甲'},{end:1,text:'乙'}]})])
        assert.throws(()=>makeNode(source,inputs,raw));
    assert.equal(makeNode(source,inputs,encode(2)).segments[0].to,'b');
});
test('召回只在有效 L0 内选，完整、禁用全文、零命中、无效 ID 和上限',async()=>{
    const f=fixture();await step(f);
    const {chat,book,cfg}=f,view=project(chat,book,5);
    cfg.limit=1;
    const ask=async(prompt,data)=>{
        assert.equal(data.candidates.length,11);
        assert.doesNotMatch(JSON.stringify(data),/原文|这段前情/);
        return '{"picks":[{"id":1,"score":85,"full":false},{"id":2,"score":99,"full":true}]}';
    };
    const run=cb=>recall(view.covered,'口袋',[],chat,cfg,cb);
    assert.match((await run(ask)).text,/摘要2$/);
    cfg.full=true;
    assert.match((await run(ask)).text,/原文2$/);
    assert.equal((await run(async()=>'{"picks":[]}')).text,'');
    await assert.rejects(run(async()=>'{"picks":[{"id":888,"score":90,"full":true}]}'));
});
test('超时不会挂住',async()=>await assert.rejects(bounded(new AbortController(),10,()=>new Promise(()=>{})),/超时/));

function mock(f) {
    const ctx={chat:f.chat,chatId:'测试',characters:[{avatar:'阿宁'}],characterId:0,chatMetadata:{[KEY]:f.book},
        extensionSettings:{[KEY]:f.cfg},getTokenCountAsync:async t=>t.length,maxContext:8192,
        saveChat:async()=>{},getRequestHeaders:()=>({}),ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'model'}]}};
    globalThis.SillyTavern={getContext:()=>ctx};
    f.book.enabled=true;f.cfg.chats={[state().id]:true};f.cfg.profile='model';
    return ctx;
}
test('所有旧模式和新安装都在本轮玩家消息前只给一次分写提示，暂停和续写不添加',async()=>{
    for(const mode of [undefined,'single','split','off']) {
        const f=fixture(3);
        if(mode!==undefined) f.cfg.clock=mode;
        mock(f);
        const custom={note:'摘要',body:'novel'};
        f.cfg.tags[state().tagId]=custom;
        const before=structuredClone(f.chat);
        for(const [type,enabled,inject] of [['normal',true,true],['regenerate',true,true],['continue',true,false],['normal',false,false]]) {
            f.book.enabled=enabled;
            const core=f.chat.map((m,index)=>({...m,index}));
            const original=structuredClone(core);
            await intercept(core,8192,null,type);
            if(inject) {
                const prompt=core.at(-2);
                assert.equal(prompt.extra?.type,'narrator');
                assert.equal(prompt.mes,clockPrompt(custom));
                assert.equal(core.at(-1).is_user,true);
                assert.deepEqual(core.toSpliced(-2,1),original);
            } else assert.deepEqual(core,original);
        }
        assert.deepEqual(f.chat,before);
    }
});
test('只替换生成副本，手动隐藏后降级，不动原消息',async()=>{
    const f=fixture();await step(f);mock(f);
    const core=f.chat.map((m,index)=>({...m,index}));
    await intercept(core,8192,null,'normal');
    assert.equal(core.length,12);
    assert.equal(core.at(-2).mes,clockPrompt(tags));
    assert.equal(f.chat.length,31);
    assert.match(core[0].mes,/【前情提要】/);
    assert.match(core[0].mes,/这段前情/);
    f.chat[4].is_system=true;
    const hidden=f.chat.filter(m=>!m.is_system).map((m,index)=>({...m,index}));
    await intercept(hidden,8192,null,'normal');
    assert.ok(!hidden.some(m=>m.mes.includes('这段前情')));
    assert.equal(hidden.filter(m=>m.mes.startsWith('【前情提要】')).length,2);
    assert.ok(hidden.some(m=>m.mes.includes('摘要2')));
    assert.ok(!hidden.some(m=>m.mes.includes('摘要4')));
});
test('迟到请求遇到切聊天、修改、取消都不得写入',async()=>{
    for(const kind of ['chat','edit','cancel']) {
        const f=fixture(),ctx=mock(f);
        ctx.ConnectionManagerRequestService.sendRequest=async()=>{
            if(kind==='chat')ctx.chatId='另一聊天';
            if(kind==='edit')ctx.chat[1].mes='变化';
            if(kind==='cancel')cancel();
            return {content:encode(11)};
        };
        await merge();
        assert.equal(f.book.nodes.length,0);
    }
});
test('保存不能确认时不替换',async()=>{
    const f=fixture(),ctx=mock(f);
    ctx.ConnectionManagerRequestService.sendRequest=async()=>({content:encode(11)});
    const saved=globalThis.fetch;
    try {
        globalThis.fetch=async()=>Response.json([]);
        await merge();
        assert.equal(f.book.nodes.length,0);assert.match(runtime.status,/保存/);
    } finally {globalThis.fetch=saved;}
});
test('分批检查完整 L0，保留全局上限，不接受跨批编号',async()=>{
    const {chat,book,cfg}=fixture(140);
    const rows=project(chat,book,1).rows.slice(0,70);
    let calls=0;
    const answer=async(_,data)=>{
        calls++;
        const {id,summary}=data.candidates[0];
        assert.equal(summary,'摘要'+((id-1)*2));
        return JSON.stringify({picks:[{id,score:70+calls,full:false}]});
    };
    cfg.limit=1;
    const result=await recall(rows,'重逢',[],chat,cfg,answer);
    assert.equal(calls,2);
    assert.match(result.log,/#120 /);
    await assert.rejects(recall(rows,'重逢',[],chat,cfg,async()=>'{"picks":[{"id":1,"score":100,"full":false}]}'));
});
test('全文很长也不截断，缺正文标签有原因',async()=>{
    const {chat,book,cfg}=fixture(4);
    const prose='红薯'.repeat(9000)+'尾声';
    chat[2].swipe_id=1;chat[2].mes='<content>'+prose+'</content><摘要>小事</摘要>';
    capture(book,chat,2,tags);
    const rows=project(chat,book,1).rows;
    cfg.full=true;
    const go=()=>recall(rows,'原话',[],chat,cfg,async()=>'{"picks":[{"id":2,"score":99,"full":true}]}');
    assert.equal((await go()).text,prose);
    chat[2].mes='没有标签';
    const missing=await go();
    assert.equal(missing.text,'');assert.match(missing.log,/跳过/);
});
test('来源段落损坏时不接受整个上层',async()=>{
    const f=fixture();await step(f);
    f.book.nodes[0].segments[0].to='bad-id';
    assert.deepEqual(project(f.chat,f.book,5).archives,[]);
});
test('按条数的 240 楼样例、最近窗口、导出关联',async()=>{
    const f=fixture(240);
    while(await step(f)) assert.ok(f.book.nodes.length<25);
    const v=project(f.chat,f.book,5);
    assert.deepEqual(v.archives.map(n=>[n.level,n.start,n.end]),[[3,0,200],[1,201,220]]);
    assert.ok(v.covered.every(n=>n.end<=220));
    const exported=backup(v), ids=new Set([...exported.leaves,...exported.summaries].map(n=>n.id));
    for(const n of exported.summaries)assert.ok(n.children.every(id=>ids.has(id)));
});
test('关闭召回完全不发请求，坏结果不影响常规前情，不残留上次全文',async()=>{
    const f=fixture();
    await step(f); f.chat.push(msg(31));
    const ctx=mock(f);
    let calls=0;
    ctx.ConnectionManagerRequestService.sendRequest=async()=>{
        calls++;return {content:calls===1?'{"picks":[{"id":2,"score":90,"full":true}]}':'无效'};
    };
    const send=async()=>{
        const core=f.chat.map((m,index)=>({...m,index}));
        await intercept(core,8192,null,'normal');
        return core.map(m=>m.mes).join(' ');
    };
    assert.match(await send(),/前情/);
    assert.equal(calls,0);
    Object.assign(f.cfg,{recall:true,judge:'model',full:true});
    assert.match(await send(),/相关往事/);
    const failed=await send();
    assert.doesNotMatch(failed,/相关往事/);assert.match(failed,/前情/);
});
