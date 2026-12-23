import test from 'node:test';
import assert from 'node:assert/strict';
import {KEY,defaults,emptyBook,project,capture,source,prepareAnchors,backup} from '../src/features/core.js';
import { state, currentView } from '../src/host/session.js';
import { editLeaf, cleanReply } from '../src/host/notes.js';
import { installClockRegex } from '../src/host/events.js';
import {summarize,makeNode} from '../src/features/model.js';

const tags={note:'meow_FM',body:'content'};
const body='<story_time>昨夜|今晨</story_time><content>灯<!--注释\n第二行-->灭了</content>';
const note='<meow_FM>**灯灭了**</meow_FM>';
function setup() {
    const book=emptyBook(),prefs={...defaults(),auto:false,stripNote:true};
    const msg={name:'主角',send_date:'t',gen_started:'g',swipe_id:0,mes:body+note};
    const chat=[{name:'玩家',is_user:true,mes:'走吧',send_date:0},msg];
    const ctx={chat,chatId:'test',characters:[{avatar:'a'}],characterId:0,extensionSettings:{[KEY]:prefs},chatMetadata:{[KEY]:book},
        saveChat:async()=>{},saveMetadataDebounced(){},getRequestHeaders(){return {}}};
    globalThis.SillyTavern={getContext:()=>ctx};
    prefs.chats[state().id]=true;book.enabled=true;
    capture(book,chat,1,tags);
    const key=source(msg);
    const view=()=>project(chat,book,0);
    const reply=()=>Response.json([{chat_metadata:ctx.chatMetadata},...chat]);
    return {ctx,msg,book,chat,key,view,reply,prefs};
}
test('内置时间戳规则只装一次，不覆盖同名规则，尊重用户停用和删除',()=>{
    let writes=0;
    const ctx={extensionSettings:{regex:[{id:'abc'}]},saveSettingsDebounced(){writes++}};
    installClockRegex(ctx);installClockRegex(ctx);
    const scripts=ctx.extensionSettings.regex,r=scripts[1];
    assert.equal(writes,1);assert.equal(scripts.length,2);
    assert.deepEqual(r.placement,[2]);assert.ok(r.markdownOnly && !r.promptOnly);
    const re=new RegExp(r.findRegex.slice(1,-3),'gi');
    assert.equal('<STORY_TIME>甲|乙</STORY_TIME>剧情<story_start>早</story_start>后来<story_end>晚</story_end>'.replace(re,''),'剧情后来');
    const bad='<story_start>错误<content>不可删除</content></story_end>';
    assert.equal(bad.replace(re,''),bad);
    r.disabled=true;r.findRegex='自定义';delete ctx.extensionSettings[KEY];installClockRegex(ctx);
    assert.equal(scripts.length,2);assert.equal(scripts[1].findRegex,'自定义');assert.equal(scripts[1].disabled,true);
    scripts.pop();installClockRegex(ctx);assert.equal(scripts.length,1);
});
// test.6 stored a second body fingerprint in addition to generation identity.
// These two fingerprints were recorded from the synthetic fixture above.
const originalAnchor=()=>({generation:'ob9jv4-1wkoms8-22',body:'1jqarcm-ts7p1a-19'});
test('旧版已清理，楼层管理器删除正文注释后待补，更新后恢复并保留爱心及已有 L1',()=>{
    const f=setup();
    f.msg.mes=body;
    const k=source(f.msg);
    f.book.leaves[k]={...f.book.leaves[f.key],anchor:originalAnchor(),extracted:'**灯灭了**',heart:true};
    delete f.book.leaves[f.key];
    const v=f.view(), spec=summarize(v.roots,v.rows,f.chat,f.prefs);
    const node=makeNode(v.roots,spec.inputs,'{"segments":[{"end":1,"text":"夜间灯灭。"}]}');
    f.book.nodes.push(node);
    f.msg.mes=body.replace(/<!--.*?-->/gs,'');
    f.book.leaves['1iphz6d-11cttxh-73']={text:'',error:'未找到 <meow_FM>',kind:'预设',tags,heart:false,time:'昨夜 — 今晨',conflict:false};
    assert.match(f.book.leaves[source(f.msg)].error,/未找到/);
    prepareAnchors(f.book,f.chat);
    for(const raw of ['全部换掉', '', '<meow_FM>另一份摘要</meow_FM>', '...']){
        f.msg.mes=raw; capture(f.book,f.chat,1,tags);
        const view=project(f.chat,structuredClone(f.book),0);
        assert.equal(view.rows[0].text,'**灯灭了**');assert.ok(view.rows[0].leaf.heart);
        assert.equal(view.archives[0].id,node.id);
        assert.equal(backup(view).leaves.length,1);
    }
    editLeaf(k,'save','改动摘要');assert.equal(f.view().archives[0].id,node.id);
    f.msg.mes=body+note;assert.equal(f.view().rows[0].text,'改动摘要');
});
test('旧版同一候选有数份记录时沿用升级前可见的那份手填摘要',()=>{
    const f=setup();
    f.book.leaves[f.key].anchor=originalAnchor();
    f.book.leaves['1gfzbh5-1emrhk9-69']={text:'第二版手填',kind:'手填',tags,time:'',error:'',heart:false,conflict:false,
        anchor:{generation:'ob9jv4-1wkoms8-22',body:'b4ghzv-1y9auk3-5'},presetText:'**灯灭了**'};
    f.msg.mes='<content>改写后</content>';
    assert.equal(Object.values(f.book.leaves).filter(l=>l.anchor?.generation===originalAnchor().generation).length,2);
    assert.equal(currentView().rows[0].text,'第二版手填');
    f.msg.mes=body+note;
    assert.equal(currentView().rows[0].text,'第二版手填');
    f.ctx.chatMetadata[KEY]=structuredClone(f.book);
    assert.equal(currentView().rows[0].text,'第二版手填');
});
test('候选回复生成完成但尚未同步 swipes 时清理，正文替换不触发重提',async()=>{
    const f=setup(),saved=globalThis.fetch;
    f.msg.swipes=[undefined,'另一条'];let count=0;
    globalThis.fetch=async()=>{count++;return f.reply()};
    try {
        assert.ok(await cleanReply(state(),1,'swipe'));
        assert.equal(count,2);assert.deepEqual(f.msg.swipes,[body,'另一条']);
        f.msg.mes='新剧情'+note;
        assert.equal(capture(f.book,f.chat,1,tags),false);
        assert.equal(f.view().rows[0].key,f.key);
        f.msg.swipe_id=1;assert.equal(f.view().rows[0].text,undefined);
    }finally{globalThis.fetch=saved}
});
test('手填缺失摘要也不随正文被改，生成时间改变的重刷与原候选隔离',()=>{
    const f=setup();
    f.msg.gen_started='new';f.msg.mes='没有摘要';
    capture(f.book,f.chat,1,tags);const key=f.view().rows[0].key;
    editLeaf(key,'save','补填');f.msg.mes=body+note;capture(f.book,f.chat,1,tags);
    assert.equal(f.view().rows[0].text,'补填');
    f.msg.gen_started='g';assert.equal(f.view().rows[0].text,'**灯灭了**');
});
test('保存等待期间切换同楼生成版本、关闭选项、手动改摘要时都保留原文',async()=>{
    const oldFetch=globalThis.fetch;
    try{
        for(const change of ['regenerate','disable','edit']){
            const f=setup();
            globalThis.fetch=async()=>{
                const snapshot=f.reply();
                if(change==='regenerate')f.msg.gen_started='另一生成时间';
                if(change==='disable')f.prefs.stripNote=false;
                if(change==='edit')editLeaf(f.key,'save','新摘要');
                return snapshot;
            };
            assert.equal(await cleanReply(state(),1),false);
            assert.equal(f.msg.mes,body+note);
        }
    }finally{globalThis.fetch=oldFetch}
});
