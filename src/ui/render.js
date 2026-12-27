// 用经过校验的页面数据渲染列表和设置。动态文本须转义，图标均为内联图形。
import { ruleName } from './picker.js';

const paths={
    'sliders':'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
    'book':'M5 3h14v18H5zM8 3v18M11 8h5',
    'book-open':'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    'download':'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
};
export const icon=name=>'<svg class="gf-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const button=(act,label,attrs='')=>'<button type="button" data-act="'+act+'" '+attrs+'>'+label+'</button>';
const input=(k,label,val,min,max)=>'<label>'+label+'<input type="number" data-k="'+k+'" min="'+min+'" max="'+max+'" value="'+val+'"></label>';
export const check=(k,label,val)=>'<label>'+label+'<input type="checkbox" data-k="'+k+'" '+(val?'checked':'')+'></label>';
const options=(items,value)=>items.map(([id,label,disabled])=>'<option value="'+esc(id)+'" '+
    (id===value?'selected ':'')+(disabled?'disabled':'')+'>'+esc(label)+'</option>').join('');
const select=(k,label,val,opts,groups=[])=>'<label>'+label+'<select data-k="'+k+'">'+options(opts,val)+
    groups.map(([name,items])=>'<optgroup label="'+esc(name)+'">'+options(items,val)+'</optgroup>').join('')+'</select></label>';

export const canUseSummary=p=>!!p.profile && (!p.profile.startsWith('@editor:')||
    p.editors.some(e=>e.id===p.profile&&!e.error));

function summaryPicker(p) {
    const items=[['','请选择总结连接'],['@current','酒馆当前连接']];
    const groups=new Map();
    for(const plan of p.editors) {
        const group='预设更新编辑器'+(plan.group?' · '+plan.group:'');
        if(!groups.has(group)) groups.set(group,[]);
        groups.get(group).push([plan.id,plan.name+' · '+(plan.error||plan.model),!!plan.error]);
    }
    if(p.channels.length) groups.set('副 API',p.channels.map(c=>[c.id,'副 API · '+c.name]));
    if(p.profiles.length) groups.set('酒馆连接档',p.profiles.map(c=>[c.id,c.name]));
    if(!items.some(([id])=>id===p.profile) && ![...groups.values()].some(g=>g.some(([id])=>id===p.profile)))
        items.push([p.profile,'原连接不可用，请重新选择',true]);
    return select('profile','总结使用',p.profile,items,[...groups]);
}

function sourceHint(p) {
    if(p.profile==='@current') return p.currentName?'跟随酒馆 · '+p.currentName:'当前没有可用的聊天补全模型，请先在酒馆选择。';
    if(p.profile.startsWith('@editor:')) {
        const plan=p.editors.find(e=>e.id===p.profile);
        if(!plan || plan.error) return '编辑器方案已更改或不可用。总结已暂停，请重新选择。';
        return ['预设更新编辑器',plan.group,plan.source,plan.model].filter(Boolean).join(' · ')+'。仅用于总结，不切换正文连接。';
    }
    const channel=p.channels.find(c=>c.id===p.profile);
    if(channel) return '副 API · '+channel.model;
    if(p.profile) return p.profiles.some(o=>o.id===p.profile)?'使用酒馆连接管理器保存的配置。':'原连接不可用，请重新选择。';
    return p.editors.length?'可直接选用预设更新编辑器中的 API 方案，无需重复填写密钥。':
        '可跟随酒馆当前的聊天补全，选择已保存的连接档，或添加独立的副 API。';
}

export function config(s,openDetails) {
    const p=s.data,tags=p;
    const opts=[['','请选择连接配置'],...p.profiles.map(o=>[o.id,o.name])];
    const selected=p.channels.find(c=>c.id===p.profile);
    const levels=p.limits.map((n,i)=>input('limit.'+i,
        'L'+(i+1)+(p.mode==='tokens'?' · 输入 Token':i?' · L'+i+' 条数':'（小总结）· 摘要数'),n,
        p.mode==='tokens'?1:i?2:1,10000000)).join('');
    const prompt=(k,title,base)=>'<div class="gf-prompt-head"><h4>'+title+'</h4>'+button('reset','恢复默认','data-prompt="'+k+'"')+'</div><textarea aria-label="'+title+'" data-k="'+k+'" rows="6">'+esc(p[k]||base)+'</textarea>';
    const fold=(id,title,content)=>'<details data-fold="'+id+'" '+(openDetails.has(id)?'open':'')+'><summary>'+title+'</summary>'+content+'</details>';
    return '<div class="gf-config"><section><h3>提取 · '+esc(p.preset)+'</h3>'+
        '<label>摘要标签<input data-k="note" value="'+esc(tags.note)+'"></label>'+
        fold('fields','高级 · 提取范围　<small>当前'+esc(ruleName(p.rule))+'</small>','<div class="gf-picker"></div>')+
        '<label>正文标签<input data-k="body" value="'+esc(tags.body)+'"></label>'+
        '<small>拾笺会提示 AI 在正文前后分别写下起止时间。想在聊天中查看时间，可停用酒馆全局正则「拾笺 · 隐藏故事时间戳」。</small>'+
        check('stripNote','提取成功后移除回复中的摘要',p.stripNote)+'<small>仅处理新回复。确认摘要已保存后，删除回复中的摘要和标签，关闭后不会自动还原。编辑正文不会改动已保存的摘要。</small>'+
        check('floorPanel','启用楼层界面',p.floorPanel)+'<small>在已启用的聊天里，可直接在 AI 回复下方查看、编辑或补填摘要，点爱心标记重点。</small></section>'+
        '<section><h3>归档</h3>'+check('auto','自动总结',p.auto)+input('keep','保留 AI 正文回复数',p.keep,1,9999)+
        '<small>启用本聊天后，已用摘要或总结替代的楼层会自动隐藏。暂停本聊天即可恢复拾笺隐藏的楼层。卸载前请先逐个暂停。</small>'+
        input('reserve','总结时保留摘要数',p.reserve,0,9999)+
        '<small>近期正文之外，再留下这么多条最新摘要，暂不合并。设为 0 不额外保留。</small>'+
        check('users','小总结带上我的发言',p.users)+'<small>不抢话预设建议开启。发送 L0 时保留你的发言，合并时只在 L1 加入。</small>'+
        check('reference','总结时参考角色设定',p.reference)+
        '<small>'+(p.group?'群聊暂不支持此项。':!s.available||!p.profile?'请先打开单人聊天，在下方「总结 API 设置」中选择连接。':'仅对本聊天和所选连接生效。每层总结会发送角色描述、性格、场景、U 人设，以及角色世界书的常驻和关键词命中条目。可能增加费用。')+'</small>'+
        select('mode','触发方式',p.mode,[['counts','按条数'],['tokens','按 Token']])+levels+
        '<div class="gf-tools">'+button('add','＋ 添加层级')+(p.limits.length>2?button('minus','移除末层'):'')+'</div>'+
        '<small>更高层沿用末项。'+(p.mode==='tokens'?'使用酒馆当前分词器估算，可能与总结模型不同。':'首次合并带上开场白，不占摘要数。玩家发言不计数。')+'</small></section>'+
        '<section class="gf-summary-api"><h3>总结 API 设置</h3>'+summaryPicker(p)+
        '<small>'+esc(sourceHint(p))+'</small><div class="gf-tools">'+
        button('test-summary','测试连接',canUseSummary(p)?'':'disabled')+'<small class="gf-summary-status" aria-live="polite"></small></div>'+
        '<small>测试只发送固定短消息。合并时会发送本批材料，可能产生费用。失败时不会切换渠道。</small>'+
        '<div class="gf-prompt-head"><h4>副 API</h4>'+button('channel','＋ 添加渠道')+'</div>'+
        p.channels.map(c=>'<div class="gf-route"><div><b>'+esc(c.name)+'</b>'+(selected===c?' · 使用中':'')+
            '<small>'+esc(c.model)+'</small></div>'+button('channel','编辑','data-key="'+esc(c.id)+'"')+'</div>').join('')+
        fold('prompts','编辑总结提示词',
            '<div class="gf-prompt-head"><h4>破限提示词 · 可选</h4>'+button('reset','清空','data-prompt="preamble"')+'</div><textarea aria-label="破限提示词" data-k="preamble" rows="3" placeholder="留空不发送。填写后作为总结请求的第一条系统消息。">'+esc(p.preamble)+'</textarea>'+
            '<small>当前账号共用，仅用于各层总结。</small>'+
            prompt('small','小总结',p.small)+
            '<small>还会附加通用规则、输出格式和适用的爱心要求。默认另有缩写示例与字数建议，自定义后不附加这两项。</small>'+
            fold('preview','查看完整小总结示例','<small>以下用虚构的三楼材料演示，第二楼已点心。不会读取真实设定或发起请求。</small><pre class="gf-preview">'+esc(p.example)+'</pre>')+
            prompt('large','大总结',p.large)+
            '<small>默认从 L3 起，无爱心的批次会多留些篇幅，保留重要往来的缘由与回应。自定义大总结提示词后，L2 及以上都按自定义要求写。</small>')+'</section>'+
        '<section>'+check('recall','决策召回 · 实验',p.recall)+(p.decision?
            select('judge','决策连接',p.decision.judge,opts)+input('limit','最多召回条数',p.decision.limit,1,20)+
            input('timeout','超时秒数',p.decision.timeout,1,120)+check('full','允许召回完整正文',p.decision.full)+
            '<small>使用能返回 JSON 的模型。本轮发言、近期剧情和已压缩的完整逐楼摘要将发送到决策连接。完整正文会额外占用上下文。</small>'+
            button('test','测试决策连接')+'<p>上次召回 · '+esc(p.decision.last||'尚无记录')+'</p>':'')+'</section></div>';
}
const range=r=>'#'+r.start+(r.start===r.end?'':' – '+r.end);
function leafCard(r,s,editing) {
    const l=r;
    const disabled=s.on?'':'disabled';
    const attrs='data-key="'+esc(r.key)+'" '+disabled;
    const saved=l.restore;
    const title=l.error?'待补':esc(l.kind)+(l.stripped?' · 已移除标签':r.detached?' · 已保留摘要':'')+
        (r.eligible?' · '+(r.merged?'已合并':r.held?'已释放':'L0 前情'):' · 保留正文');
    return '<article class="'+(l.error?'gf-gap':'')+'"><header><b>#'+r.end+'</b><small>'+title+
        (l.conflict?' · 时间待核对':'')+'</small><span></span>'+
        button('heart',l.heart?'♥':'♡',attrs+' aria-label="标为重点" title="下次合并时详细记录" aria-pressed="'+!!l.heart+'"')+'</header>'+
        (l.time?'<small>'+esc(l.time)+'</small>':'')+
        (editing===r.key?'<textarea id="gf-note" rows="5" placeholder="手动填写这一楼的摘要">'+esc(l.text)+'</textarea><footer>'+
            button('finish','保存摘要',attrs)+button('back','取消') :
            '<p>'+esc(l.text||l.error)+'</p>'+(l.review?'<small class="gf-warning">已完整提取，请核对摘要格式。</small>':'')+
            '<footer>'+button('jump','定位','data-index="'+r.end+'"')+
            (l.kind==='预设'&&l.text?button('choose',l.review?'重新选择':'提取范围',attrs):'')+
            (!l.text || saved?button('retry',saved?'恢复提取值':'重新提取',attrs):'')+button('edit',l.text?'编辑':'补填',attrs))+'</footer></article>';
}
export function list(s,editing) {
    const v=s.data,{tab,levels}=v;
    const missing=v.missing?button('gap',v.missing+' 条待补','data-key="'+esc(v.gap)+'"'):'';
    const cards=v.rows.map(n=>tab?
        '<article><header><b>L'+n.level+' · '+range(n)+'</b><span></span><small>'+(n.held?'已释放':n.root?'使用中':'已合并')+'</small></header>'+
        '<p>'+esc(n.text)+'</p><footer>'+button('jump','定位起始楼','data-index="'+n.start+'"')+
        button('locate','查看来源','data-index="'+n.end+'"')+
        (s.on && n.root?button('delete-summary','删除总结','data-key="'+esc(n.id)+'" '+(s.busy?'disabled':'')):'')+
        '</footer></article>':leafCard(n,s,editing)).join('');
    return '<nav>'+['逐楼摘要','小总结','大总结'].map((t,i)=>button('tab',t,'data-index="'+i+'" aria-pressed="'+(tab===i)+'"')).join('')+'</nav>'+
        '<div class="gf-tools"><small>'+v.count+' 条</small>'+missing+'<span></span>'+
        button('export',icon('download')+' 导出 JSON','title="仅导出当前有效记录"')+'</div>'+
        (s.on?'<div class="gf-tools">'+(s.busy?button('stop','停止合并'):levels.map(n=>button('merge','合并到 L'+n,'data-index="'+n+'" title="提前合并一批已离开保留窗口的连续材料"')).join(''))+'</div>':'')+
        (v.held?'<small>已释放的记录不会自动重建。点「合并到」可从低到高按原范围重建，优先处理最早可用的一组。</small>':'')+
        (v.nested?'<small>要删除已合并的总结，请先在「大总结」删除包含它的上层总结。</small>':'')+
        (cards||'<div class="gf-empty">'+icon('book-open')+'<h3>'+(tab?'暂无这一层的总结':s.on?'等下一条故事':'在当前聊天开启记录')+'</h3><p>'+
        (tab?'已提取的旧楼会先用逐楼摘要，近期保留正文。':s.on?'新回复中的摘要会出现在这里。':'先核对预设标签和总结连接。已有长档不会自动批量处理。')+'</p>'+button('config','查看设置')+'</div>')+
        (v.count>v.rows.length?button('more','显示更早记录'):'');
}
