import test from 'node:test';
import assert from 'node:assert/strict';
import {capture,defaults,emptyBook,project,stripExtracted} from '../src/features/core.js';
import {historyPlan} from '../src/features/history.js';
import {clockPrompt,summarize,makeNode} from '../src/features/model.js';

const tags={body:'story-body',note:'摘要'};
function story(turns) {
    const book=emptyBook(),chat=turns.map(([start,end=start],i)=>({
        name:'甲',send_date:1766000000000+i,
        mes:'<story_start>'+start+'</story_start>\n<story-body>正文'+i+'</story-body>\n<story_end>'+end+'</story_end>\n<摘要>情节'+i+'</摘要>'
    }));
    for(const [i,m] of chat.entries()) {
        assert.ok(capture(book,chat,i,tags));
        m.mes=stripExtracted(m.mes,tags,'情节'+i);
        assert.match(m.mes,/^<story_start>.+<\/story_start>\n<story-body>.+<\/story-body>\n<story_end>.+<\/story_end>/);
    }
    const view=()=>project(chat,book,1);
    const render=()=>{
        const v=view();
        return historyPlan(v.roots,false,new Map(chat.map((m,i)=>[i,i])),v.rows.at(-1))[0].text;
    };
    return {book,chat,render,view};
}

test('固定双标签规则跟随自定义正文标签，保留历法要求，不指示叙事节奏',()=>{
    const prompt=clockPrompt(tags);
    for(const tag of ['<story_start>','</story_start>','<story_end>','</story_end>','<story-body>','</story-body>'])
        assert.equal(prompt.split(tag).length,2,tag);
    assert.ok(prompt.indexOf('<story_start>')<prompt.indexOf('<story_end>'));
    assert.doesNotMatch(prompt,/story_time|<content>/);
    for(const cue of ['现代','古代','辰时','架空','精度']) assert.ok(prompt.includes(cue),cue);
    assert.equal(prompt.split('\n')[2],'以上文已有的故事时间为参考，依据本轮剧情自然确定起止时间。');
    assert.doesNotMatch(prompt,/承接上一轮|时间推进|剧情明确跳转|时间跳跃|场景切换|蒙太奇|留白|非线性叙事|逐时|补写/);
    assert.equal(Object.hasOwn(defaults(),'clock'),false);
});

test('年号同月按日序判断今天、昨天、前天和天数，旧时间不按公历计算周几',()=>{
    const f=story([['庆历四年三月初七·卯时','庆历四年三月初七·辰时三刻'],
        ['庆历四年三月初八·午时'],['庆历四年三月初九·申时'],['庆历四年三月初十·辰时'],['庆历四年三月初十·巳时']]);
    const before=structuredClone(f.book);
    const text=f.render();
    for(const [i,relative] of ['3天前','前天','昨天','今天'].entries())
        assert.ok(text.includes('【（'+relative+'）'+f.view().rows[i].time+'】情节'+i),text);
    assert.doesNotMatch(text,/周[一二三四五六日]|星期/);
    assert.deepEqual(f.book,before);
});

test('古风时间按来源顺序保留跨日两端，L1 和 L0 都可计算相对日期',()=>{
    const a='景和三年正月廿九·亥时',b='景和三年正月三十·卯时';
    const f=story([[a,b],['景和三年正月三十·巳时'],['景和三年正月三十·午时']]);
    assert.ok(f.render().includes('【'+a+'（昨天） — '+b+'（今天）】情节0'));
    const {rows,roots}=f.view(),{inputs}=summarize(roots,rows,f.chat,defaults());
    assert.equal(inputs[0].time,a+' — '+b);
    f.book.nodes.push(makeNode(roots,inputs,'{"segments":[{"end":2,"text":"风雪止歇。"}]}'));
    assert.ok(f.render().includes('【'+a+'（昨天） — 景和三年正月三十·巳时（今天）】风雪止歇。'));
});

test('同一闰月可比较，跨月、跨年、异年号、缺日期和未来时间不猜天数',()=>{
    const now='庆历四年闰三月初八·巳时';
    assert.match(story([['庆历四年闰三月初七·子时'],[now]]).render(),/（昨天）/);
    for(const at of ['庆历四年三月初七·子时','庆历四年二月初七','庆历三年闰三月初七','永安四年闰三月初七',
        '庆历四年暮春·卯时','三月初七','辰时','庆历四年闰三月初九','庆历四年闰三月初','庆历四年闰三月初七十']) {
        assert.ok(story([[at],[now]]).render().includes('【'+at+'】情节0'),at);
    }
});
