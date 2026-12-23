import test from 'node:test';
import assert from 'node:assert/strict';
import { clockOf, emptyBook, project, capture, defaults } from '../src/features/core.js';
import { inspectFields } from '../src/features/fields.js';
import { makeNode,summarize } from '../src/features/model.js';
import { historyPlan,timeOf } from '../src/features/history.js';
import { history } from './history-expected.mjs';

function story(lines,chosen) {
    const chat=lines.map(([clock,note],i)=>({name:'角色',send_date:123+i,is_user:false,
        mes:clock+'<content>正文'+i+'</content><meow_FM>'+note+'</meow_FM>'}));
    const book=emptyBook();
    const options=chosen?{rule:{chosen,shape:inspectFields(lines[0][1]).shape}}:{};
    for(let i=0;i<chat.length;i++)capture(book,chat,i,{note:'meow_FM',body:'content'},undefined,false,options);
    const view=()=>project(chat,book,1);
    const render=()=>{
        const v=view();
        return historyPlan(v.roots,false,new Map(chat.map((m,i)=>[i,i])),v.rows.at(-1)).map(p=>p.text);
    };
    return {book,chat,view,render};
}
const tag=time=>'<story_time>'+time+'</story_time>';
const last=[tag('2026-01-19 00:15 | 2026-01-19 00:17'),'当前'];

test('单一绝对时间、两端、仅一端与时间字段回退，不把下一行剧情识别为时间',()=>{
    assert.equal(clockOf(tag('午时')).time,'午时');
    assert.equal(clockOf(tag('未知 | 天明')).time,'天明');
    assert.equal(clockOf('<story_start>清晨</story_start>').time,'清晨');
    assert.equal(clockOf('<story_end>傍晚</story_end>').time,'傍晚');
    assert.equal(clockOf(tag('未知|未知'),'time：今夜').time,'今夜');
    assert.equal(clockOf('','time: \nplot: 见面').time,'');
    assert.equal(clockOf(tag('未知|未知')).time,'');
    assert.equal(clockOf('','时间：卯时\n剧情：等船').time,'卯时');
});

test('连续摘要单一前情，跨夜两端各自标记，不读现实日期，旧存档不改写',()=>{
    const f=story([[tag('2026-01-18 23:58|2026-01-19 00:01'),'过桥'],
        [tag('2026-01-19 00:02|2026-01-19 00:05'),'上车'],['','等车'],last]);
    const before=structuredClone(f.book);
    const msg=history('【2026-01-18 23:58（昨天·周日） — 2026-01-19 00:01（今天·周一）】过桥',
        '【（今天·周一）2026-01-19 00:02 — 00:05】上车','等车');
    assert.deepEqual(f.render(),[msg]);
    assert.deepEqual(f.render(),[msg]);
    assert.deepEqual(f.book,before);
});

test('旧历、无效公历和冲突记录不生成推测的相对日期',()=>{
    const f=story([[tag('庆历四年冬至|次日'),'进城'],[tag('2026-02-30 08:05'),'落雪'],
        [tag('2026-01-18 00:35 | 2026-01-18 00:12'),'回信'], [tag('未知|未知'),'停船'],last]);
    assert.deepEqual(f.render(),[history('【庆历四年冬至 — 次日】进城','【2026-02-30 08:05】落雪','回信','停船')]);
});

test('完整摘要中保留的 time 只出现一次，选 time 和 plot 仍可归并，单选 plot 不找回已排除的时间',()=>{
    const note='time: 2026.01.18.星期日☆20:12-20:17\nplot: 还书';
    const f=story([['',note],last]);
    assert.deepEqual(f.render(),[history('【（昨天）2026.01.18.星期日☆20:12 — 20:17】plot: 还书')]);
    assert.equal(f.view().rows[0].text,note);
    const picked=story([['',note],last],['time','plot']);
    assert.equal(picked.view().rows[0].time,'2026.01.18.星期日☆20:12-20:17');
    assert.deepEqual(picked.render(),[history('【（昨天）2026.01.18.星期日☆20:12 — 20:17】还书')]);
    const excluded=story([['',note],last],['plot']);
    assert.deepEqual(excluded.render(),[history('还书')]);
    const separate=story([[tag('灯节|子时'),note],last],['plot']);
    assert.deepEqual(separate.render(),[history('【灯节 — 子时】还书')]);
    const xml=story([['','<time>今夜</time><plot>回家</plot>'],last]);
    assert.deepEqual(xml.render(),[history('【今夜】<plot>回家</plot>')]);
});

test('L3 使用有效来源的首尾已知时间，忽略旧节点的冗余时间串和被取消的字段，最高层只展示一次',()=>{
    const f=story([['','未标起时'],[tag('2026-01-16 15:00|2026-01-16 15:05'),'约见'],
        [tag('2026-01-17 10:00|2026-01-17 18:00'),'等候'],['','风雪'],
        ['','借宿'],[tag('2026-01-18 08:00 | 2026-01-18 08:05'),'遇见'],
        [tag('2026-01-19 00:00 | 2026-01-19 00:12'),'相认'],['','未标止时'],last]);
    for(let level=1;level<=3;level++){
        const v=f.view();
        for(let i=0;i<v.roots.length;i+=2){
            const batch=v.roots.slice(i,i+2);
            const {inputs}=summarize(batch,v.rows,f.chat,defaults());
            const n=makeNode(batch,inputs,JSON.stringify({segments:[{end:inputs.length,text:'第'+level+'层'}]}));
            assert.equal(n.level,level);
            if(level===3)assert.equal(n.time,'2026-01-16 15:00 — 2026-01-19 00:12');
            n.time='旧记录中已取消的时间';
            f.book.nodes.push(n);
        }
    }
    assert.deepEqual(f.render(),[history('【2026-01-16 15:00（3天前·周五） — 2026-01-19 00:12（今天·周一）】第3层')]);
    assert.equal(timeOf([{time:'未知'}, {time:'寅时 — 巳时'}, {time:'午时 — 申时'}, {time:''}]),'寅时 — 申时');
});
