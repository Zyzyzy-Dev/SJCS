import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,KEY,emptyBook,capture,project,nextBatch,source,stripExtracted,migrateCounts} from '../src/features/core.js';
import { state } from '../src/host/session.js';
import { outputLimit } from '../src/host/summary.js';
import { intercept } from '../src/host/generation.js';
import { cleanReply, editLeaf } from '../src/host/notes.js';
import {summarize,makeNode,clockPrompt} from '../src/features/model.js';
import {start,end,history} from './history-expected.mjs';
const tags={note:'meow_FM',body:'content'};
function setup(n=34) {
 const chat=Array.from({length:n+1},(_,i)=>({name:i%2?'U':'A',is_user:!!(i%2),send_date:i,
   mes:i%2?'问'+i:'<content>正文['+i+']</content><meow_FM>摘要['+i+']</meow_FM>'}));
 const book=emptyBook(),cfg={...defaults(),keep:4,clock:'off',auto:false};
 const ctx={chat,chatId:'test',characterId:0,characters:[{avatar:'a'}],chatMetadata:{[KEY]:book},extensionSettings:{[KEY]:cfg},
  saveMetadataDebounced(){},async saveChat(){},getRequestHeaders(){return {}}};
 globalThis.SillyTavern={getContext:()=>ctx};
 cfg.chats[state().id]=true;book.enabled=true;
 for(let i=0;i<=n;i+=2) capture(book,chat,i,tags);
 const view=()=>project(chat,book,cfg.keep);
 const batch=level=>nextBatch(view(),chat,cfg,async()=>1,level);
 const send=async(type='normal')=>{
   const core=chat.map((m,index)=>({...m,index}));
   if(type==='swipe')core.pop();
   await intercept(core,8192,null,type);
   if(!book.enabled || type==='continue')return core.map(m=>m.mes);
   assert.equal(core.at(-2).mes,clockPrompt(tags));
   assert.equal(core.at(-2).extra?.type,'narrator');
   return core.toSpliced(-2,1).map(m=>m.mes);
 };
 return {cfg,chat,ctx,book,view,batch,send};
}
test('旧设置只换一次，保留自定义层级和 Token 模式',()=>{
 for(const mode of ['tokens','floors']){
  const prefs={mode,floors:[19,7,6,3],tokens:[101,102,103]};
  migrateCounts(prefs);
  assert.deepEqual(prefs.counts,[10,7,6,3]);
  assert.equal(prefs.mode,mode==='tokens'?'tokens':'counts');
  assert.deepEqual(prefs.tokens,[101,102,103]);
  prefs.counts[0]=12;migrateCounts(prefs);assert.equal(prefs.counts[0],12);
 }
});
test('连续玩家发言不增加条数，连续 AI 摘要每条算一次，第二批没有开场白',async()=>{
 const f=setup(44);f.cfg.keep=1;f.cfg.reserve=0;
 f.chat.splice(1,0,{mes:'多说一句',is_user:true,send_date:-1});
 f.chat.splice(22,1);
 const first=await f.batch();
 assert.equal(first.length,11);assert.equal(first.at(-1).text,'摘要[20]');
 const a=summarize(first,f.view().rows,f.chat,f.cfg);
 f.book.nodes.push(makeNode(first,a.inputs,'{"segments":[{"end":11,"text":"首批"}]}'));
 const second=await f.batch();
 assert.equal(second.length,10);assert.equal(second[0].text,'摘要[22]');assert.equal(second.at(-1).text,'摘要[40]');
});
test('清理后状态栏改变或末尾空白变化，手填内容取代旧摘要，正文改写与其他版本隔离',async()=>{
 const f=setup(4),m=f.chat[4];f.cfg.stripNote=true;
 m.swipe_id=0;m.swipes=[m.mes,'另一个版本'];
 let renders=0;f.ctx.updateMessageBlock=()=>renders++;
 const old=globalThis.fetch;
 try{
  globalThis.fetch=async()=>Response.json([{chat_metadata:f.ctx.chatMetadata},...f.chat]);
  assert.ok(await cleanReply(state(),4));assert.equal(renders,0);
  const cleaned=m.mes;
  m.mes+='\n<state>另一种状态</state>\n';m.swipes[0]=m.mes;
  assert.equal(capture(f.book,f.chat,4,tags),false);
  const r=f.view().rows.at(-1);
  assert.equal(r.text,'摘要[4]');
  editLeaf(r.key,'heart');editLeaf(r.key,'save','手填内容');
  assert.equal(project(f.chat,structuredClone(f.book),0).rows.at(-1).text,'手填内容');
  assert.equal(f.view().rows.at(-1).leaf.stripped,true);
  assert.ok(!JSON.stringify(f.book.leaves[r.key]).includes('摘要[4]'));
  editLeaf(r.key,'retry');assert.equal(f.view().rows.at(-1).text,'手填内容');
  assert.equal(f.view().rows.at(-1).leaf.heart,true);
  m.swipe_id=1;assert.equal(f.view().rows.at(-1).text,undefined);
  m.swipe_id=0;m.mes='<content>已改正文</content>';capture(f.book,f.chat,4,tags);
  assert.equal(f.view().rows.at(-1).text,'手填内容');
  m.mes=cleaned+'<meow_FM>新内容</meow_FM>';capture(f.book,f.chat,4,tags);
  assert.equal(f.view().rows.at(-1).text,'手填内容');
 }finally{globalThis.fetch=old}
});
test('正文4 + 留3，32楼未触发，34楼仅合并0-20，L0与正文不重叠',async()=>{
 assert.equal(await setup(32).batch(),null);
 const f=setup(),b=await f.batch();
 assert.deepEqual(b.map(n=>n.end),[0,2,4,6,8,10,12,14,16,18,20]);
 const a=summarize(b,f.view().rows,f.chat,f.cfg);
 f.book.nodes.push(makeNode(b,a.inputs,'{"segments":[{"end":11,"text":"合并0120"}]}'));
 assert.equal(await f.batch(1),null);
 const msg=await f.send();
 assert.deepEqual(msg,[history('合并0120','摘要[22]','摘要[24]','摘要[26]'),...f.chat.slice(27).map(m=>m.mes)]);
 assert.equal(f.view().covered.length,11);
 f.cfg.users=true;
 assert.deepEqual(await f.send(),[start+'合并0120','问21','摘要[22]','问23','摘要[24]','问25','摘要[26]'+end,...f.chat.slice(27).map(m=>m.mes)]);
 assert.equal((await f.send('swipe')).filter(s=>s.includes('正文[')).length,4);
 f.cfg.reserve=0;
 assert.equal((await f.batch(1)).length,3);
});
test('保留3条同样适用于Token门槛，0恢复原行为，L2不留',async()=>{
 const f=setup(32);
 Object.assign(f.cfg,{mode:'tokens',tokens:[11,2,2]});
 assert.equal(await f.batch(),null);
 f.cfg.reserve=0;
 assert.equal((await f.batch()).length,11);
 f.cfg.reserve=3;
 const run=Array.from({length:2},(_,j)=>({start:j,end:j,level:1,text:'前情'}));
 assert.equal((await nextBatch({roots:run},[],f.cfg,async()=>1)).length,2);
});
test('未到阈值也发L0，缺失的回合整体保留，未启用时不替换',async()=>{
 const f=setup(16);
 delete f.book.leaves[source(f.chat[4])];
 const out=await f.send();
 assert.deepEqual(out,[history('摘要[0]','摘要[2]'),'问3',f.chat[4].mes,history('摘要[6]','摘要[8]'),...f.chat.slice(9).map(m=>m.mes)]);
 f.book.enabled=false;assert.deepEqual(await f.send(),f.chat.map(m=>m.mes));
});
test('总结最大6万，扣除输入和余量后不溢出',()=>{
 assert.equal(outputLimit(131072,20000),60000);
 assert.equal(outputLimit(8192,2064),6000);
 assert.equal(outputLimit(4096,5000),0);
});
test('仅删除唯一匹配的独立摘要块，保护示例、空块、未闭合、嵌套、正文及其他标签',()=>{
 const x='<meow_FM>甲</meow_FM>',y='<content>乙</content>',z='<其他>丙</其他>';
 const code='<!-- '+x+' -->'+y+'<think>'+x+'</think>';
 assert.equal(stripExtracted(code+x+z,tags,'甲'),code+z);
 for(const raw of [x,y+x+x,y+'<meow_FM>',y+'<meow_FM>...</meow_FM>','<content>乙'+x+'</content>','<content>乙'+x,code])
   assert.equal(stripExtracted(raw,tags,'甲'),null);
 assert.equal(stripExtracted(y+x,tags,'别的'),null);
 assert.equal(stripExtracted('普通文字'+x,tags,'甲'),'普通文字');
});
test('默认关闭，保存后清理、保留原键，切换版本不串摘要',async()=>{
 const f=setup(4),m=f.chat[4],orig=m.mes,key=source(m);
 assert.equal(await cleanReply(state(),4),false);
 m.swipe_id=0;m.swipes=[orig,'另一个版本'];
 f.cfg.stripNote=true;f.book.leaves[key].heart=true;
 const old=globalThis.fetch;
 try{
   globalThis.fetch=async()=>Response.json([{chat_metadata:f.ctx.chatMetadata},...f.chat]);
   assert.ok(await cleanReply(state(),4));
   assert.equal(m.mes,'<content>正文[4]</content>');
   assert.deepEqual(m.swipes,[m.mes,'另一个版本']);
   const k=f.view().rows.at(-1).key;assert.equal(k,key);
   assert.equal(f.book.leaves[k].heart,true);
   editLeaf(k,'save','编辑');editLeaf(k,'retry');
   assert.equal(f.book.leaves[k].text,'编辑');
   m.swipe_id=1;m.mes=m.swipes[1];assert.equal(f.view().rows.at(-1).text,undefined);
   m.swipe_id=0;m.mes=m.swipes[0];assert.equal(f.view().rows.at(-1).text,'编辑');
 }finally{globalThis.fetch=old}
});
test('两阶段任一存档失败、途中换聊天或编辑时都不误删',async()=>{
 const old=globalThis.fetch;
 try{
  for(const change of ['first','second','switch','edit']){
   const f=setup(4),m=f.chat[4],orig=m.mes;f.cfg.stripNote=true;
   let n=0;
   globalThis.fetch=async()=>{
    n++;
    if(change==='edit')m.mes='编辑内容';
    if(change==='switch')f.ctx.chatId='else';
    if((n===1&&change==='first')||(n===2&&change==='second'))return Response.json([]);
    return Response.json([{chat_metadata:f.ctx.chatMetadata},...f.chat]);
   };
   assert.equal(await cleanReply(state(),4),false);
   assert.equal(m.mes,change==='edit'?'编辑内容':orig);
   if(change!=='edit')assert.equal(f.book.leaves[source(m)].text,'摘要[4]');
  }
 }finally{globalThis.fetch=old}
});
