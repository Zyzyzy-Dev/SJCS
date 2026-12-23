import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {budgetFor,summarize,makeNode} from '../src/features/model.js';
const p='雨'.repeat(200);
const check=[{floor:8,text:p}];
const budget=(level,prose=p,checks=[])=>budgetFor([{level}],[{prose,checks}]);
test('标签、时间、核对副本不增加篇幅，L1 计入用户实际发言',()=>{
 assert.match(budget(0,'用户发言：'+p+'\n本楼摘要：time：明日\nplot：'+p),/约400字.*最多216/);
 assert.match(budget(1,p,check),/约200字.*最多96字.*1处♥/s);
 assert.doesNotMatch(budget(1),/♥/);
 assert.match(budget(1),/最多96/);
 assert.match(budget(2),/最多140/);
 assert.match(budget(5),/最多140/);
});
// Fixed fingerprints from the pre-tuning request builder, for the synthetic
// "雨" inputs below. Preserve byte-for-byte regression checks without a
// second copy of the implementation. Compare only inputs for intentionally
// changed high-level ordinary batches. All other cases include system + data.
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const expected={
  L1:['ab5acff03a75a39ff8a5d1694b846c4c89754cde90973429daa14384b61b4aae','d58e5697506fcea4e3c2ca3ff7c7916e9c883f3ff0eff61df26f03aa48222bcd'],
  L2:['62c56eef81319e6a4cada776789a7cea2cac0bd9ef0e28582113de1b6919bc4a','c8f91296bedd4fca957dd114de8631c478c94d0271cb6bf88fdf37b40654f2b8'],
  L3plusHeart:'012c398cb15cd3f55d5d85afa702fab3770ae770a7aab18364e1ac98169788c7',
  smallCustom:['797ca613bbda4b4c420baa5bbe9bf0527af8523f842e3c86948dca4086c00bfb','d170012c2f8bb361268f4da52261276d939a80cf9948fc5f4d10a57784e3525c'],
  largeCustom:['0297227030f1500b6436e5a8a427430bcf568e7f1f85e9aa3966e5db7759746d','f2a67d47f2cc8887b680ed9789a9057a801bae15b5e709a1d2b0f19dce0f1f31'],
  short:'29be00f48c7948664544b59189e1130d502070131d24a608f067db4f78605096',
  ordinaryInputs:'9a9669afd8c08a67dcb750b8f0f7655f0191146577b72e37f4136d1ba4755f1e',
};
test('只放宽普通 L3 及以上，L1、L2、混合爱心、短批和自定义请求逐项等于调优前版本',()=>{
 const rows=['a','b','c'].map((id,i)=>({id,level:0,users:[],end:2*i,text:p,leaf:{heart:false}}));
 for(const level of [0,1,2,3,7]){
  const batch=level?[{level,segments:rows.map(r=>({from:r.id,to:r.id,text:p}))}]:rows;
  for(const custom of [false,true])for(const heart of [false,true]){
    rows[1].leaf.heart=heart;
    const cfg=custom?{large:'自定义长',small:'自定义短'}:{};
    const actual=summarize(batch,rows,[],cfg);
    if(heart||custom||level<2) {
      const key=custom?(level?'largeCustom':'smallCustom'):(level?'L2':'L1');
      const marker=!custom&&level>=2?expected.L3plusHeart:expected[key][Number(heart)];
      assert.equal(fingerprint(actual),marker,JSON.stringify({level,custom,heart}));
    }
    else{
     assert.match(actual.system,/备选办法/);
     assert.doesNotMatch(actual.system,/sentences|♥/);
     assert.match(actual.data.at(-1).整批写作要求,/最多420字/);
     assert.equal(fingerprint(actual.inputs),expected.ordinaryInputs);
    }
  }
  rows[1].leaf.heart=false;
  if(level){
   batch[0].segments.forEach(x=>x.text='雨');
   assert.equal(fingerprint(summarize(batch,rows,[],{})),expected.short);
  }
 }
});
test('短批去重，长批保留整批预算',()=>{
 assert.match(budget(2,'小雨',check),/短材料/);
 for(const level of [0,1,2,3])for(let n=1;n<=55;n++){
  const request=budgetFor([{level}],Array.from({length:n},()=>({prose:p,checks:check})));
  assert.doesNotMatch(request,/end=|\d+段|每段约/);
  assert.ok(request.includes('最多'+(level?96:108)*n+'字'));
 }
});
test('高层提纲覆盖全部来源，合计预算守恒，爱心按时间范围分开',()=>{
 for (let l of [1,2,3,6])for(let n=1;n<72;n++){
  const inputs=Array.from({length:n},(_,i)=>({prose:p,checks:i%4===0?check:[]}));
  const lines=[...budgetFor([{level:l}],inputs).matchAll(/^(\d+)(?:–(\d+))? → end (\d+)，(?:最多\d+句，共)?约(\d+)字(，含1处♥)?$/gm)];
  let last=0,sum=0;
  for(const [,a,b,c,num,mark] of lines){
   assert.equal(+a,last+1);assert.equal(+(b||a),+c);
   assert.equal(inputs.slice(last,+c).flatMap(i=>i.checks).length,Number(!!mark));
   last=+c;sum+=+num;
  }
  assert.equal(last,n);assert.equal(sum,96*n);
 }
});
test('L3 及以上只在默认长批改用短句，拼接后保持来源，兼容原输出',()=>{
 const input=[{from:'a',to:'b',prose:p},{from:'c',to:'d',prose:p}];
 const raw=sentences=>JSON.stringify({segments:[{end:2,sentences}]});
 for(const level of [2,3,4,9]){
  const batch=[{id:'t',level}];
  const node=makeNode(batch,input,raw(['雨停了。',' 他没来。 ']));
  assert.deepEqual(node.segments,[{from:'a',to:'d',text:'雨停了。他没来。'}]);
  for(const v of [[],[null],[''],['好',' '],['<think>'],[1],{}])assert.throws(()=>makeNode(batch,input,raw(v)));
  assert.equal(makeNode(batch,input,'{"segments":[{"end":2,"text":"正常"}]}').text,'正常');
 }
 assert.throws(()=>makeNode([{id:'t',level:1}],input,raw(['一句。'])));
});
test('只清除模型抄进高层总结的标记，保留材料中原有的心形',()=>{
 const b=[{id:'t',level:1}],r=[{from:'a',to:'b',prose:'往事',checks:check}];
 const raw=JSON.stringify({segments:[{end:1,text:'♥雨夜。'}]});
 assert.equal(makeNode(b,r,raw).text,'雨夜。');
 r[0].prose='纸条上有♥';assert.equal(makeNode(b,r,raw).text,'♥雨夜。');
});
test('高层自定义提示词不带默认分组，保留爱心与返回协议',()=>{
 const row={id:'a',end:2,text:p,leaf:{heart:true}};
 const b=[{level:1,segments:[{from:'a',to:'a',text:p}]}];
 const custom=summarize(b,[row],[],{large:'按季节合并'});
 assert.match(custom.system,/按季节合并/);
 assert.match(custom.system,/特有的动作/);
 assert.match(custom.system,/segments/);
 assert.doesNotMatch(custom.system+JSON.stringify(custom.data),/写作提纲|整批写作要求/);
});
test('自定义指令保留协议，跳过默认示例与字数要求',()=>{
 const batch=[{level:0,id:'a',users:[],text:p,leaf:{heart:true}}];
 const custom=summarize(batch,[],[],{small:'保留雨声'});
 assert.match(custom.system,/保留雨声/);
 assert.match(custom.system,/segments/);
 assert.doesNotMatch(custom.system,/缩写示例/);
 assert.ok(!('整批写作要求' in custom.data[0]));
 assert.match(summarize(batch,[],[],{}).data[0].整批写作要求,/最多108/);
});
test('普通总结只写前情，有爱心才强调具体细节，L1 不读取聊天正文',()=>{
 const row={level:0,id:'a',end:2,users:[],text:p,leaf:{heart:false}};
 const chat=[{}, {}, {mes:'另存的聊天正文'}];
 for(const level of [0,1,2,3]){
   const group=level?[{level,segments:[{from:'a',to:'a',text:p}]}]:[row];
   row.leaf.heart=false;
   const normal=summarize(group,[row],chat,{});
   assert.doesNotMatch(normal.system+JSON.stringify(normal.data),/♥|特有的动作|用一个动作|另存的聊天正文/);
   assert.match(normal.system,/简洁、自然、连贯/);
   row.leaf.heart=true;
   const marked=summarize(group,[row],chat,{});
   assert.match(marked.system,/特有的动作/);
   assert.doesNotMatch(JSON.stringify(marked.data),/另存的聊天正文/);
   if(level)assert.equal(marked.data[0]['♥本段核对'][0].text,p);
   else assert.equal(marked.data[0]['♥'],'重点');
 }
});
