import test from 'node:test';
import assert from 'node:assert/strict';
import {KEY,defaults,capture,emptyBook} from '../src/features/core.js';
import {readReference,fitReference,usesReference} from '../src/host/reference.js';
import { state, runtime } from '../src/host/session.js';
import { merge } from '../src/host/summary.js';
import { intercept } from '../src/host/generation.js';
import {messagesFor} from '../src/features/model.js';

function sample(){
 const prefs={...defaults(),keep:1,reserve:0,counts:[1,2,2],profile:'sum',preamble:'开头指令'};
 const book=emptyBook(),calls=[],loads=[];
 const chat=Array.from({length:11},(_,i)=>({mes:i%2?'私聊正文':'<content>勿发原文</content><meow_FM>鹤楼'+i+'</meow_FM>',is_user:!!(i%2),send_date:i,name:i%2?'甲':'乙'}));
 const c={chat,chatId:'虚构',characterId:0,name1:'甲',name2:'乙',maxContext:8192,
  characters:[{avatar:'乙.2.png',name:'乙',description:'{{char}}的描述',personality:'谨慎',scenario:'相遇',first_mes:'开场不能发',data:{extensions:{world:'主书'},system_prompt:'不要发卡指令'}}],
  powerUserSettings:{persona_description:'{{user}}的档案'},chatMetadata:{[KEY]:book},extensionSettings:{[KEY]:prefs},
  getTokenCountAsync:async t=>t.length,saveChat:async()=>{},getRequestHeaders:()=>({}),
  loadWorldInfo:async name=>{loads.push(name);return {entries:{0:{constant:true,content:'常驻'+name},1:{key:['鹤楼'],content:'城外茶楼'},
    2:{key:['私聊正文'],content:'无关词'},3:{disable:true,constant:true,content:'已禁用'},4:{key:['鹤楼'],selective:true,keysecondary:['龙'],content:'副词失败'},
    5:{constant:true,content:'<% 模板 %>'},6:{constant:true,characterFilter:{names:['其他']},content:'他人条目'},
    7:{key:['鹤楼'],selective:true,keysecondary:['龙'],selectiveLogic:2,content:'副词通过'}}};},
  ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sum'}],sendRequest:async(id,ms)=>{
   calls.push(ms);const data=JSON.parse(ms.at(-1).content);
   if(data.query)return {content:'{"picks":[]}'};
   return {content:JSON.stringify({segments:[{end:(data.本批材料||data).length,text:'鹤楼小记'}]})};
  }}};
 globalThis.SillyTavern={getContext:()=>c};
 const id=state().id;prefs.chats[id]=true;book.enabled=true;
 for(let i=0;i<chat.length;i+=2)capture(book,chat,i,state().tags);
 return {c,book,prefs,id,calls,loads};
}
test('旧设置不自动开启，按聊天、连接隔离，群聊不发送',()=>{
 const {c,prefs,id}=sample();delete prefs.refs;delete prefs.preamble;
 assert.equal(usesReference(state()),false);assert.equal(prefs.preamble,'');
 prefs.refs[id]='sum';assert.equal(usesReference(state()),true);
 prefs.profile='other';assert.equal(usesReference(state()),false);prefs.profile='sum';
 c.chatId='另聊';assert.equal(usesReference(state()),false);
 c.chatId='虚构';c.groupId=1;assert.equal(usesReference(state()),false);
});
test('只读卡绑定的主书与附加书，支持常驻、主副词、去重、动态人名',async()=>{
 const {c,loads}=sample();
 const wi=async()=>({world_info:{charLore:[{name:'乙.2',extraBooks:['主书','附加']},{name:'甲',extraBooks:['无关']}]}}); 
 const {parts}=await readReference(c,[{prose:'前情',checks:[{text:'鹤楼'}]}],wi);
 assert.deepEqual(loads,['主书','附加']);
 const raw=JSON.stringify(parts);
 for(const x of ['乙的描述','谨慎','相遇','甲的档案','常驻主书','常驻附加','副词通过'])assert.ok(raw.includes(x));
 assert.doesNotMatch(raw,/已禁用|无关词|副词失败|他人条目|模板|开场不能发|不要发卡指令/);
 assert.equal(raw.split('城外茶楼').length,2);
});
test('世界书不存在时保留人设，预算不足先缩减背景',async()=>{
 const {c}=sample();c.loadWorldInfo=async()=>null;
 const refs=await readReference(c,[]);assert.equal(refs.warnings.length,1);
 refs.parts.push(['角色世界书','大'.repeat(10000)]);
 const batch={system:'规则',data:[{内容:'不可截断'}]};
 const fit=await fitReference(batch,refs,async t=>t.length,500);
 assert.equal(fit.spec.data.本批材料,batch.data);
 assert.ok(JSON.stringify(fit.spec.data).includes('甲的档案'));assert.doesNotMatch(JSON.stringify(fit.spec.data),/大大大/);
 assert.equal((await fitReference(batch,refs,async t=>t.length,30)).spec,batch);
});
test('酒馆全词模式可以识别中文与括号，英文独立单词仍然受限',async()=>{
 const {c}=sample();
 c.loadWorldInfo=async()=>({entries:[{key:['鹤楼'],content:'地名'},{key:['摘记[20]'],content:'方括号'},{key:['cat'],content:'英文'}]});
 const data=await readReference(c,[{prose:'经过鹤楼时的摘记[20] catalog'}],async()=>({world_info_match_whole_words:true}));
 assert.deepEqual(data.parts.filter(x=>x[0]==='角色世界书').map(x=>x[1]),['地名','方括号']);
});
test('全部层级真实走合并函数，先发自定义系统消息，资料不进存档、正文替换或决策请求',async()=>{
 const {c,prefs,id,calls,book}=sample();prefs.refs[id]='sum';
 const saved=globalThis.fetch;
 globalThis.fetch=async()=>Response.json([{chat_metadata:c.chatMetadata}]);
 try{await merge();}finally{globalThis.fetch=saved;}
 assert.equal(calls.length,7,runtime.status);
 assert.equal(book.nodes.at(-1).level,3);
 for(const ms of calls){
  assert.equal(ms[0].content,'开头指令');assert.deepEqual(ms.map(m=>m.role),['system','system','user']);
  const raw=JSON.stringify(ms);
  for(const v of ['乙的描述','甲的档案','城外茶楼','常驻主书','本批材料'])assert.ok(raw.includes(v));
  assert.doesNotMatch(raw,/私聊正文|勿发原文|无关词|不要发卡指令/);
 }
 assert.doesNotMatch(JSON.stringify(book),/甲的档案|城外茶楼|开头指令/);
 prefs.recall=true;prefs.judge='sum';c.chat.push({is_user:true,mes:'谁来了？',name:'甲',send_date:12});
 const core=c.chat.filter(m=>!m.is_system).map((m,index)=>({...m,index}));await intercept(core,8192,null,'normal');
 assert.equal(calls.length,8);
 assert.doesNotMatch(JSON.stringify([core,calls.at(-1)]),/甲的档案|城外茶楼|开头指令/);
});
test('读取中换人设或切会话不发送，空前置不占消息位',async()=>{
 for(const field of ['chat','persona']){
  const {c,prefs,id,calls}=sample();prefs.refs[id]='sum';
  c.loadWorldInfo=async()=>{if(field==='chat')c.chatId='变更';else c.powerUserSettings.persona_description='更新';return {entries:{}};};
  await merge();assert.equal(calls.length,0);
 }
 assert.equal(messagesFor('提示',[], '  ').length,2);
});
