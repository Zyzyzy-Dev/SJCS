import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyBook,capture,defaults,project,backup,preserveLeaf,removeArchive,clearHold,mergeable,nextBatch} from '../src/features/core.js';
import {summarize,makeNode} from '../src/features/model.js';

const tags={note:'摘要',body:'content'};
const msg=i=>({name:i%2?'我':'甲',is_user:!!(i%2),send_date:i,gen_started:i,
    mes:i%2?'交代'+i:'<content>正文'+i+'</content><摘要>一条原摘要'+i+'。</摘要>'});
const reload=book=>JSON.parse(JSON.stringify(book));
function fixture(end=18){
    const chat=Array.from({length:end+1},(_,i)=>msg(i));
    const book=emptyBook();
    for(let i=0;i<=end;i+=2) capture(book,chat,i,tags);
    return {chat,book,cfg:{...defaults(),keep:1,reserve:0,counts:[2,2],tokens:[2,2]}};
}
const view=(f,keep=f.cfg.keep)=>project(f.chat,f.book,keep);
const batch=(f,level=null)=>nextBatch(view(f),f.chat,f.cfg,async()=>1,level);
function make(f,v,items,text) {
    const {inputs}=summarize(items,v.rows,f.chat,f.cfg);
    return makeNode(items,inputs,JSON.stringify({segments:[{end:inputs.length,text}]}));
}
async function test8(f) {
    for(let i=0;i<7;i++) {
        const v=view(f), items=await batch(f);
        f.book.nodes.push(make(f,v,items,'旧版总结 '+i));
    }
    // Fixed IDs recorded for the synthetic conversation above in test.8.
    // Regenerating the same IDs checks both the chosen groups and the links.
    assert.deepEqual(f.book.nodes.map(n=>n.id),[
        's3kfb3y-hs84qy-139','s1tawp3h-efgpnx-117','s6k2kjq-1xwly82-119',
        'sd3yrs9-1hn5n6l-121','s2fhy6u-5khmx6-119','s96t5hp-1u5z3xh-121','srj8vcy-1uqavxu-121'
    ]);
    f.book=reload(f.book);
    assert.deepEqual(view(f).archives.map(n=>n.level),[3]);
}
function edit(f,end,text,keep) {
    const row=view(f,keep).rows.find(r=>r.end===end);
    preserveLeaf(f.book,row.key,row);
    row.leaf.text=text;
    f.book=reload(f.book);
}

test('test.8 的 L1 至 L3 在缩小可见窗口后编辑、反复修改、改回与重载都保持旧 ID，旧摘要不备份',async()=>{
    const f=fixture();await test8(f);
    const a=view(f),id=a.rows[2].id;
    const original=f.book.nodes.map(n=>n.id);
    for(const text of ['手改一次','手改两次','一条原摘要4。','新文字']) {
        edit(f,4,text,9);
        const v=view(f);
        assert.equal(v.rows[2].id,id);
        assert.equal(v.covered[2].text,text);
        assert.deepEqual(v.archives.map(n=>n.id),[original.at(-1)]);
        assert.deepEqual(v.archives[0].text,'旧版总结 6');
        assert.equal(await batch(f),null);
        assert.deepEqual(backup(v).summaries.map(n=>n.id),original);
    }
    assert.doesNotMatch(JSON.stringify(f.book),/一条原摘要4。|手改一次|手改两次/);
});

test('新合并的爱心核对使用已编辑的 L0，旧 L1 的正文不变',async()=>{
    const f=fixture();await test8(f);
    const v=view(f), first=v.archives[0];
    assert.ok(removeArchive(f.book,v,first.id));
    v.rows[3].leaf.heart=true;
    edit(f,6,'画上藏着一只鹭。');
    const next=view(f), items=await batch(f,3);
    const data=summarize(items,next.rows,f.chat,f.cfg).data;
    assert.match(JSON.stringify(data),/画上藏着一只鹭/);
    assert.equal(next.archives[0].parts[1].text,'旧版总结 1');
});

test('用户发言、重刷、候选回复、隐藏或删除改变时仍局部回退，撤销后恢复',async()=>{
    const f=fixture();await test8(f);
    edit(f,4,'新的摘要');
    const id=view(f).archives[0].id;
    for(const [i,fields] of [[3,{mes:'另一问法'}],[4,{swipe_id:2}],[4,{gen_started:'重刷'}],[4,{is_system:true}]]){
        const message=f.chat[i];
        f.chat[i]={...message,...fields};
        assert.ok(view(f).archives.every(n=>n.id!==id));
        assert.ok(view(f).archives.some(n=>n.level===2));
        f.chat[i]=message;
        assert.equal(view(f).archives[0].id,id);
    }
    const oldUser=f.chat[3];
    f.chat[3]={...oldUser,mes:'新的话'};
    edit(f,4,'换问题后又编辑');
    assert.ok(!view(f).archives.some(n=>n.id===id));
    f.chat[3]=oldUser;
    assert.equal(view(f).archives[0].id,id);
    f.chat.splice(4,1);
    assert.ok(!view(f).archives.some(n=>n.id===id));
});

for(const mode of ['counts','tokens'])test(mode+' 删除 L3 → L2 → L1 依次重建，不抢先重建上层，也不带入额外来源',async()=>{
    const f=fixture();await test8(f);
    Object.assign(f.cfg,{mode,counts:[1,2],tokens:[1,2],reserve:12});
    const top=view(f).archives[0],mid=top.parts[0],low=mid.parts[0];
    const keep=top.parts[1].id;
    const saved=JSON.stringify(f.book);
    assert.equal(removeArchive(f.book,view(f),low.id),false);
    assert.equal(removeArchive(f.book,view(f),top.parts[0].parts[0].parts[0].id),false);
    assert.equal(removeArchive(f.book,view(f),'absent'),false);
    assert.equal(JSON.stringify(f.book),saved);
    for(const n of [top,mid,low]) {
        const v=view(f);
        assert.equal(removeArchive(f.book,v,n.id),true);
        assert.equal(removeArchive(f.book,v,n.id),false);
        f.book=reload(f.book);
        assert.equal(await batch(f),null);
        assert.deepEqual((await batch(f,n.level)).map(r=>r.id),n.children);
        assert.ok(view(f).roots.every(r=>r.held));
        assert.ok(mergeable(view(f).roots,12).every(r=>r.holdId===n.id));
        assert.equal(f.book.holds.length,4-n.level);
        for(let level=n.level+1;level<=3;level++)assert.equal(await batch(f,level),null);
    }
    assert.equal(view(f).rows.filter(r=>r.held).length,3);
    edit(f,4,'修改后重新合并');
    const alt=await batch(f,1);
    assert.ok(alt.find(r=>r.text==='修改后重新合并'));
    assert.equal(clearHold(f.book,alt.slice(1)),false);
    for(const n of [low,mid,top]) {
        const v=view(f),items=await batch(f,n.level);
        assert.deepEqual([items[0].start,items.at(-1).end],[n.start,n.end]);
        const rebuilt=make(f,v,items,'新总结 '+n.level);
        f.book.nodes.push(rebuilt);
        assert.ok(clearHold(f.book,items,rebuilt));
        assert.notEqual(n.id,rebuilt.id);
        f.book=reload(f.book);
        assert.equal(await batch(f),null);
    }
    assert.equal(view(f).archives[0].level,3);
    assert.equal(view(f).archives[0].parts[1].id,keep);
    assert.equal(f.book.holds,undefined);
});

test('删除一批不干扰后续自动归档，手动优先处理释放的范围，允许返回相同总结',async()=>{
    const f=fixture(32);
    const v=view(f),items=v.roots.slice(4,6),extra=v.roots.slice(6,8);
    const group=make(f,v,items,'手动选择的范围'), other=make(f,v,extra,'后一批');
    f.book.nodes.push(group,other);
    assert.ok(removeArchive(f.book,view(f),other.id));
    assert.ok(removeArchive(f.book,view(f),group.id));
    assert.deepEqual((await batch(f)).map(n=>n.end),[0,2,4]);
    const ready=await batch(f,1);
    assert.deepEqual(ready.map(r=>r.end),[8,10]);
    f.book.nodes.push(make(f,view(f),ready,group.text));
    assert.equal(f.book.nodes.at(-1).id,group.id);
    assert.ok(clearHold(f.book,ready));
    assert.deepEqual((await batch(f,1)).map(r=>r.end),[12,14]);
    assert.equal(view(f).archives[0].id,group.id);
    f.cfg.mode='tokens';
    for(let i=0;i<12;i++) {
        const work=await batch(f);
        if(!work)break;
        assert.ok(work.every(r=>r.end<11||r.start>14));
        f.book.nodes.push(make(f,view(f),work,'后续总结 '+i));
    }
    assert.ok(view(f).archives.some(n=>n.start>14));
    assert.deepEqual(view(f).roots.filter(r=>r.held).map(r=>r.end),[12,14]);
});

test('已释放批次的来源有缺损时不借邻楼补位，恢复后可重建',async()=>{
    const f=fixture(6);
    const v=view(f),items=v.roots;
    const node=make(f,v,items,'一批');
    f.book.nodes.push(node);
    assert.ok(removeArchive(f.book,view(f),node.id));
    f.chat[2].swipe_id=1;
    assert.equal(await batch(f,1),null);
    f.chat[2].swipe_id=0;
    assert.deepEqual((await batch(f,1)).map(n=>n.id),node.children);
    f.cfg.keep=2;
    assert.equal(await batch(f,1),null);
    f.cfg.keep=1;
    f.chat.push(msg(7),msg(8));
    capture(f.book,f.chat,8,tags);
    assert.deepEqual((await batch(f,1)).map(n=>n.id),node.children);
});
