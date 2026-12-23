import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, defaults, emptyBook, capture } from '../src/features/core.js';
import { state, currentView, syncVisibility } from '../src/host/session.js';
import { intercept } from '../src/host/generation.js';
import { cleanReply } from '../src/host/notes.js';
import { updatePreview } from '../src/host/preview.js';
import { clockPrompt } from '../src/features/model.js';

test('test.11 已清理的单行故事时间戳，新版读旧档后在首次离开保留窗口时同步注入并提示前后分写',async t=>{
    const book=emptyBook(), prefs={...defaults(),keep:5,reserve:5,counts:[10,5,2],stripNote:true,auto:false};
    const ctx={mainApi:'openai',chatId:'clock-fixture',characterId:0,characters:[{avatar:'mock'}],chat:[],
        chatMetadata:{[KEY]:book},extensionSettings:{[KEY]:prefs},saveChat:async()=>{},saveMetadataDebounced(){},getRequestHeaders(){return {}}};
    const previous=globalThis.fetch;
    t.after(()=>{globalThis.fetch=previous;delete globalThis.SillyTavern;});
    globalThis.SillyTavern={getContext:()=>ctx};
    globalThis.fetch=async()=>Response.json([{chat_metadata:ctx.chatMetadata},...ctx.chat]);
    prefs.chats[state().id]=true;
    book.enabled=true;
    const stamp=m=>'2026-01-18 '+String(19+Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
    // No time field in any preset summary. Only the independent story tag has dates.
    for(let i=0;i<=26;i++) {
        const start=8+2*i;
        const tag='<story_time>'+stamp(start)+' | '+stamp(start+4)+'</story_time>';
        const mes=i%2?'Q'+i:tag+'<content>Body-'+i+'</content><meow_FM>Note-'+i+'</meow_FM>';
        ctx.chat.push({mes,name:i%2?'player':'ai',is_user:!!(i%2),send_date:1500000000000+i,is_system:false});
        if(i%2) continue;
        capture(book,ctx.chat,i,state().tags);
        assert.ok(await cleanReply(state(),i));
        syncVisibility();
        if(i===16 || i===24 || i===26) {
            const row=currentView().rows.find(r=>r.end===16);
            assert.equal(row.time,'2026-01-18 19:40 — 2026-01-18 19:44');
            assert.equal(row.leaf.stripped,true);
            assert.equal(row.eligible,i===26);
            assert.equal(ctx.chat[16].is_system,i===26);
        }
    }
    // Even removing the original timestamp from the body cannot break the saved copy.
    ctx.chat[16].mes='<content>Edited-16</content>';
    ctx.chatMetadata=JSON.parse(JSON.stringify(ctx.chatMetadata));
    ctx.chat=JSON.parse(JSON.stringify(ctx.chat));
    // Test.11 saved this synthetic leaf with the original message key,
    // even though the summary and then the timestamp were removed.
    const key='1yyivu4-n1x6ds-143';
    const legacy={text:'Note-16',error:'',kind:'预设',heart:false,tags:{note:'meow_FM',body:'content'},
        time:'2026-01-18 19:40 — 2026-01-18 19:44',conflict:false,
        anchor:{generation:'1bpl42u-1xhy1um-33'},stripped:true};
    assert.deepEqual(ctx.chatMetadata[KEY].leaves[key],legacy);
    ctx.chatMetadata[KEY].leaves[key]=legacy;
    const saved=structuredClone(ctx.chatMetadata);
    syncVisibility();
    const core=ctx.chat.filter(m=>!m.is_system).map((m,index)=>({...m,index}));
    const items=core.map((m,i)=>({identifier:'chatHistory-'+(i+1),role:m.is_user?'user':'assistant',content:m.mes}));
    const history={getCollection:()=>items,getChat:()=>items.map(({role,content})=>({role,content}))};
    const event={dryRun:true,chat:history.getChat()};
    const api={promptManager:{messages:{getItemByIdentifier:()=>history,flatten:()=>items},populateTokenCounts(){}},
        Message:{createAsync:async(role,content,identifier)=>({role,content,identifier})}};
    await updatePreview(event,api);
    await intercept(core,8192,null,'normal');
    const sent=core.filter(m=>m.mes.includes('Note-16'));
    assert.equal(sent.length,1);
    assert.deepEqual(event.chat.filter(m=>m.content.includes('Note-16')).map(m=>m.content),[sent[0].mes]);
    assert.match(sent[0].mes,/【（今天·周日）2026-01-18 19:40 — 19:44】Note-16/);
    assert.equal(core.at(-2).mes,clockPrompt(state().tags));
    assert.equal(core.at(-2).extra?.type,'narrator');
    assert.equal(core.filter(m=>m.mes.includes('<story_start>')).length,1);
    assert.doesNotMatch(JSON.stringify(event.chat),/story_start|story_end/);
    assert.deepEqual(ctx.chatMetadata,saved);
});
