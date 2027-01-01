// 用经过校验的页面数据渲染列表和设置。动态文本须转义，图标均为内联图形。
import { summaryPicker } from './profile-picker.js';
import { ruleName } from './picker.js';
import { themes } from './illustrations.js';

const paths={
    'appearance':'M21 11a9 9 0 1 0-9 10c4 0-1-6 4-6q5 0 5-4ZM7 12h.4M9 8h.4M14 7h.4M17 10h.4',
    'extract':'M4 3h16v18H4zM8 7h8M8 12h5M8 17h4',
    'archive':'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
    'api':'M9 3v5m6-5v5M5 8h14M6 8v3a6 6 0 0 0 12 0V8m-6 9v4',
    'prompts':'m4 16 13-13 4 4L8 20l-5 1zM14 6l4 4M13 21h8',
    'recall':'M10 18a7 7 0 1 1 .01 0M15 16l6 6M7 11h6M10 8v6',
    'heart':'M12 21 3.5 12.6C-2 6 6-1 12 6c6-7 14 0 8.5 6.6Z',
    'delete':'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
    'jump':'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    'clock':'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
    'check':'m4 12 5 5L20 6',
    'plus':'M5 12h14M12 5v14',
    'minus':'M5 12h14',
    'sliders':'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
    'book-open':'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    'download':'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
};
export const icon=name=>'<svg class="gf-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const button=(act,label,attrs='')=>'<button type="button" data-act="'+act+'" '+attrs+'>'+label+'</button>';
const input=(k,label,val,min,max)=>'<label>'+label+'<input type="number" data-k="'+k+'" min="'+min+'" max="'+max+'" value="'+val+'"></label>';
export const check=(k,label,val)=>'<label>'+label+'<input type="checkbox" data-k="'+k+'" '+(val?'checked':'')+'></label>';
const select=(k,label,val,opts)=>'<label>'+label+'<select data-k="'+k+'">'+opts.map(([id,name])=>
    '<option value="'+esc(id)+'" '+(id===val?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>';

export const canUseSummary=p=>!!p.profile && (!p.profile.startsWith('@editor:')||
    p.editors.some(e=>e.id===p.profile&&!e.error));

function promptEditor(key,label,value) {
    const id='gf-'+key+'-hint', attr='data-prompt="'+key+'"';
    const hint=key==='small'?'L1 基础比例为 54%，爱心另计。':
        'L2 基础比例为 60%，L3 起为 70%，爱心另计。';
    return '<div class="gf-prompt-head gf-'+key+'-head"><h4>'+label+' <span>system</span></h4>'+
        button('reset','恢复默认',attr)+'</div>'+
        '<div class="gf-macro-row">'+button('insert-target','{{target}}',attr+' aria-label="插入'+label+'目标字数宏"')+
        '<small id="'+id+'">'+hint+'</small></div>'+
        '<textarea aria-label="'+label+'" aria-describedby="'+id+'" data-k="'+key+'" rows="'+(key==='small'?16:11)+'">'+esc(value)+'</textarea>';
}

function connection(p) {
    if(!p.profile) return '未选择';
    if(p.profile==='@current') return '跟随酒馆';
    const active=[...p.editors,...p.channels,...p.profiles].find(e=>e.id===p.profile);
    return active && !active.error?active.name:'连接不可用';
}
function sourceHint(p) {
    if(!p.profile) return '';
    if(p.profile==='@current') return p.currentName || '请先在酒馆选择聊天补全模型。';
    if(p.profile.startsWith('@editor:')) {
        const plan=p.editors.find(e=>e.id===p.profile);
        if(!plan || plan.error) return '编辑器方案已更改或不可用。总结已暂停，请重新选择。';
        return ['预设更新编辑器',plan.group,plan.source,plan.model].filter(Boolean).join(' · ');
    }
    const channel=p.channels.find(c=>c.id===p.profile);
    if(channel) return '副 API · '+channel.model;
    return p.profiles.some(o=>o.id===p.profile)?'酒馆连接档':'原连接不可用，请重新选择。';
}

export function config(s,openDetails,skin='paper') {
    const p=s.data;
    const opts=[['','请选择连接配置'],...p.profiles.map(o=>[o.id,o.name])];
    const levels=p.limits.map((n,i)=>input('limit.'+i,
        'L'+(i+1)+(i?' · L'+i+' 条数':'（小总结）· 摘要数'),n,i?2:1,10000000)).join('');
    const fold=(id,title,detail,content,cls='')=>
        `<details data-fold="${id}" class="${cls}" ${openDetails.has(id)?'open':''}>`+
        `<summary>${id==='fields'?'':icon(id)}<strong>${title}</strong><small>${esc(detail)}</small></summary>`+
        `<div class="gf-options">${content}</div></details>`;
    const skins=Object.entries(themes).map(([id,{art,name}])=>
        button('skin',`<span>${art}</span>${name}${icon('check')}`,`data-skin="${id}" aria-pressed="${id===skin}"`)).join('');
    const hint=sourceHint(p);
    return '<div class="gf-config">'+
        fold('appearance','界面外观',themes[skin].name,'<div class="gf-skins">'+skins+'</div>')+
        fold('extract','摘要提取',p.preset,
            '<label>摘要标签<input data-k="note" value="'+esc(p.note)+'"></label>'+
            fold('fields','提取范围',ruleName(p.rule),'<div class="gf-picker"></div>')+
            '<label>正文标签<input data-k="body" value="'+esc(p.body)+'"></label>'+
            check('floorPanel','启用楼层界面',p.floorPanel)+
            check('stripNote','提取成功后移除回复中的摘要',p.stripNote)+
            '<small>会修改新回复，移除后无法自动恢复原文和未选字段。</small>')+
        fold('archive','归档与合并',p.limits.join(' / '),
            check('auto','自动总结',p.auto)+
            input('keep','保留 AI 正文回复数',p.keep,1,9999)+
            input('reserve','总结时保留摘要数',p.reserve,0,9999)+
            '<small>正文以外，再保留这些摘要暂不合并。卸载前请逐个暂停聊天，恢复隐藏楼层。</small>'+
            check('users','小总结带上我的发言',p.users)+check('reference','总结时参考角色设定',p.reference)+
            '<small>'+(p.group?'群聊暂不支持此项。':!s.available||!p.profile?'需打开单人聊天并选择总结连接。':
                '会向当前连接发送角色描述、性格、场景、玩家人设和命中的角色世界书内容，可能增加费用。')+'</small>'+
            '<h4>每次合并条数</h4>'+levels+
            '<div class="gf-tools">'+button('add',icon('plus')+'添加层级')+(p.limits.length>2?button('minus','移除末层'):'')+'</div>'+
            '<small>开场白不占条数。更高层沿用末项。</small>')+
        fold('api','总结 API 设置',connection(p),
            summaryPicker(p,esc)+(hint?'<small>'+esc(hint)+'</small>':'')+
            '<div class="gf-tools">'+button('test-summary','测试连接',canUseSummary(p)?'':'disabled')+
            '<small class="gf-summary-status" aria-live="polite"></small></div>'+
            '<small>测试发送固定短消息，合并发送本批材料，可能产生费用。</small>'+
            '<div class="gf-prompt-head"><h4>副 API</h4>'+button('channel',icon('plus')+'添加渠道')+'</div>'+
            p.channels.map(c=>'<div class="gf-route"><div><b>'+esc(c.name)+'</b>'+(p.profile===c.id?' · 使用中':'')+
                '<small>'+esc(c.model)+'</small></div>'+button('channel','编辑','data-key="'+esc(c.id)+'"')+'</div>').join(''),
            'gf-summary-api')+
        fold('prompts','编辑总结提示词',p.largeStyle==='detailed'?'详细':'精简',
            '<div class="gf-prompt-head"><h4>破限提示词 · 可选</h4>'+button('reset','清空','data-prompt="preamble"')+'</div>'+
            '<textarea aria-label="破限提示词" data-k="preamble" rows="3" placeholder="账号共用，作为首条系统消息发送，留空跳过。">'+esc(p.preamble)+'</textarea>'+
            promptEditor('small','小总结',p.small)+
            select('largeStyle','大总结风格',p.largeStyle,[['compact','精简'],['detailed','详细']])+
            promptEditor('large','大总结',p.large))+
        fold('recall','决策召回',p.recall?'已开启':'关闭',
            check('recall','启用决策召回 · 实验',p.recall)+
            '<small>会把本轮发言、近期剧情和已合并的逐楼摘要发送给决策模型。</small>'+
            (p.decision?select('judge','决策连接',p.decision.judge,opts)+input('limit','最多召回条数',p.decision.limit,1,20)+
            input('timeout','超时秒数',p.decision.timeout,1,120)+check('full','允许召回完整正文',p.decision.full)+
            button('test','测试决策连接')+'<p>上次召回 · '+esc(p.decision.last||'尚无记录')+'</p>':''))+'</div>';
}
const range=r=>'#'+r.start+(r.start===r.end?'':' – '+r.end);
const tool=(act,name,label,attrs='')=>button(act,icon(name)+'<span>'+label+'</span>',attrs+' title="'+label+'" aria-label="'+label+'"');
function prose(r,full) {
    const id=r.id||r.key;
    const open=full.has(id);
    return `<p class="gf-text${open?' gf-full':''}">${esc(r.text||r.error)}</p>`+
        button('read',open?'收起全文':'展开全文',`data-key="${esc(id)}" aria-expanded="${open}" ${open?'':'hidden'}`);
}
function leafCard(r,s,editing,full) {
    const attrs='data-key="'+esc(r.key)+'" '+(s.on?'':'disabled');
    const state=r.error?'待补':r.merged?'已合并':r.held?'已释放':r.eligible?'前情':'保留正文';
    const tags=[r.kind,r.stripped?'已移除标签':r.detached?'已保留摘要':'',r.conflict?'时间待核对':''].filter(Boolean);
    return `<article data-level="0" class="${r.error?'gf-gap':''}"><header><b class="gf-level">L0</b><strong>#${r.end}</strong>`+
        '<small>'+esc(state)+'</small><span></span>'+
        button('heart',icon('heart'),attrs+' aria-label="标为重点" title="下次合并时详细记录" aria-pressed="'+r.heart+'"')+'</header>'+
        (r.time?'<small class="gf-time">'+icon('clock')+esc(r.time)+'</small>':'')+
        (editing===r.key?'<textarea id="gf-note" aria-label="摘要内容" rows="5" placeholder="手动填写这一楼的摘要">'+esc(r.text)+'</textarea><footer>'+
            button('finish','保存摘要',attrs)+button('back','取消') :
            prose(r,full)+(r.review?'<small class="gf-warning">已完整提取，请核对摘要格式。</small>':'')+
            '<footer><small>'+esc(tags.join(' · '))+'</small><span></span>'+tool('jump','jump','定位','data-index="'+r.end+'"')+
            (r.kind==='预设'&&r.text?button('choose',r.review?'重新选择':'提取范围',attrs):'')+
            (!r.text || r.restore?button('retry',r.restore?'恢复提取值':'重新提取',attrs):'')+
            tool('edit','prompts',r.text?'编辑':'补填',attrs))+'</footer></article>';
}
function archiveCard(n,s,full) {
    const key='data-key="'+esc(n.id)+'"';
    const label=(n.expanded?'收起':'展开')+' '+n.children+' 条 L'+(n.level-1)+(n.level===1?' 摘要':'');
    return `<article data-level="${n.level}"><header><b class="gf-level">L${n.level}</b>`+
        `<strong>${n.level===1?'小总结':'大总结'}</strong><small>${range(n)}</small><span></span>`+
        '<small class="gf-state">'+(n.held?'已释放':n.root?'使用中':'已合并')+'</small></header>'+
        prose(n,full)+'<footer>'+
        button('branch',icon(n.expanded?'minus':'plus')+label,key+' aria-expanded="'+n.expanded+'"')+'<span></span>'+
        tool('jump','jump','定位起始楼','data-index="'+n.start+'"')+
        (s.on && n.root?tool('delete-summary','delete','删除总结',key+(s.busy?' disabled':'')):'')+
        '</footer></article>';
}
export function list(s,editing,full=new Set()) {
    const v=s.data;
    const missing=v.missing?button('gap',v.missing+' 条待补','data-key="'+esc(v.gap)+'"'):'';
    const cards=[];
    let depth=0;
    for(const n of v.rows) {
        while(depth>n.depth) {cards.push('</div>');depth--;}
        if(n.depth>depth) {cards.push('<div class="gf-children">');depth++;}
        cards.push(n.level?archiveCard(n,s,full):leafCard(n,s,editing,full));
    }
    cards.push('</div>'.repeat(depth));
    const merge=s.busy?button('stop','停止合并'):v.levels.map(n=>button('merge','合并到 L'+n,
        'data-index="'+n+'" title="提前合并一批已离开保留窗口的连续材料"')).join('');
    return '<div class="gf-tools gf-index"><h3>前情记录</h3><small>'+v.count+' 条</small>'+missing+'<span></span>'+
        tool('export','download','导出 JSON','')+'</div>'+
        (s.on&&merge?'<div class="gf-tools gf-merges">'+merge+'</div>':'')+
        (v.held?'<small>已释放的记录需手动逐层合并，优先重建最早可用的一组。</small>':'')+
        (v.rows.length?cards.join(''):'<div class="gf-empty">'+icon('book-open')+'<h3>'+
            (s.on?'等下一条故事':'在当前聊天开启记录')+'</h3><p>'+
            (s.on?'新回复中的摘要会出现在这里。':'先核对预设标签和总结连接。已有长档不会自动批量处理。')+'</p>'+
            button('config','查看设置')+'</div>')+
        (v.count>v.shown?button('more','显示更早记录'):'');
}
