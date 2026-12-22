import { backup, tagName, mergeable } from './core.js';
import { small,large,request,bounded,summarize,messagesFor } from './model.js';
import {usesReference,referenceRule} from './reference.js';
import { bind,state,get,enable,editLeaf,currentView,merge,runtime,savePrefs,cancel,installClockRegex,deleteSummary,syncVisibility } from './host.js';
import { mountPicker,ruleName } from './picker.js';
import { refreshFloors } from './floor.js';
import { bindPreview } from './preview.js';

const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>'<i aria-hidden="true" class="fa-solid fa-'+name+'"></i>';
const button=(act,label,attrs='')=>'<button type="button" data-act="'+act+'" '+attrs+'>'+label+'</button>';
const input=(k,label,val,min,max)=>'<label>'+label+'<input type="number" data-k="'+k+'" min="'+min+'" max="'+max+'" value="'+val+'"></label>';
const check=(k,label,val)=>'<label>'+label+'<input type="checkbox" data-k="'+k+'" '+(val?'checked':'')+'></label>';
const select=(k,label,val,opts)=>'<label>'+label+'<select data-k="'+k+'">'+opts.map(([v,t])=>'<option value="'+esc(v)+'" '+(v===val?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';
const panel=document.createElement('dialog');
const launch=document.createElement('div');
panel.id='gufa';
panel.setAttribute('aria-label','拾笺');
launch.id='gufa-entry';
let page='list',tab=0,limit=40,editing='',editingId='',openDetails=new Set(),sampleKey='',presetId='';
const body=()=>panel.querySelector('.gf-body');

function preview(s){
    const lines=[
        '傍晚，南桥因涨水封闭。她借店里的电话给同行的朋友留话，请他明早改到北站碰面，若仍下雨就等她来接。',
        '入夜后她收到回信，他说已记下新地点，问她是否带伞。她这才发现，背包里多了一把他留下的折伞，伞柄上系着蓝绳。',
        '次日清晨雨停，桥仍未开放。他依约到了北站，才知道她昨夜没能买到票。两人决定先退掉原定的车票，改坐午后的班车。'
    ];
    const batch=lines.map((text,i)=>({id:'sample'+i,level:0,text,leaf:{heart:i===1},users:[i]}));
    const chat=['换个地方吧。','我带了伞。','改签吧。'].map(mes=>({mes}));
    let {system,data}=summarize(batch,batch,chat,s.prefs);
    if(usesReference(s)){
        system+='\n'+referenceRule;
        data={参考设定:[['角色描述','示例角色'],['玩家人设','示例人设'],['角色世界书','示例条目']],本批材料:data};
    }
    return messagesFor(system,data,s.prefs.preamble).map(m=>'【'+m.role+'】\n'+(m.role==='user'?JSON.stringify(data,null,2):m.content)).join('\n\n');
}
function config(s) {
    const {prefs:p,tags}=s;
    const opts=[['','请选择连接配置']];
    try {for(const profile of get().ConnectionManagerRequestService.getSupportedProfiles()) opts.push([profile.id,profile.name]);} catch {}
    const levels=p[p.mode].map((n,i)=>input('limit.'+i,
        'L'+(i+1)+(p.mode==='tokens'?' · 输入 Token':i?' · L'+i+' 条数':'（小总结）· 摘要数'),n,
        p.mode==='tokens'?1:i?2:1,10000000)).join('');
    const prompt=(k,title,base)=>'<div class="gf-prompt-head"><h4>'+title+'</h4>'+button('reset','恢复默认','data-prompt="'+k+'"')+'</div><textarea aria-label="'+title+'" data-k="'+k+'" rows="6">'+esc(p[k]||base)+'</textarea>';
    const fold=(id,title,content)=>'<details data-fold="'+id+'" '+(openDetails.has(id)?'open':'')+'><summary>'+title+'</summary>'+content+'</details>';
    return '<div class="gf-config"><section><h3>提取 · '+esc(s.preset)+'</h3>'+
        '<label>摘要标签<input data-k="note" value="'+esc(tags.note)+'"></label>'+
        fold('fields','高级 · 提取范围　<small>当前'+esc(ruleName(s.rule))+'</small>','<div class="gf-picker"></div>')+
        '<label>正文标签<input data-k="body" value="'+esc(tags.body)+'"></label>'+
        select('clock','故事时间',p.clock,[['single','正文前写起止'],['split','前后分写'],['off','不添加提示']])+
        '<small>时间可选。在酒馆全局正则中停用「拾笺 · 隐藏故事时间戳」即可显示时间。</small>'+
        check('stripNote','提取成功后移除回复中的摘要',p.stripNote)+'<small>仅处理新回复。确认摘要已保存后，删除回复中的摘要和标签，关闭后不会自动还原。编辑正文不会改动已保存的摘要。</small>'+
        check('floorPanel','启用楼层界面',p.floorPanel)+'<small>在已启用的聊天里，可直接在 AI 回复下方查看、编辑或补填摘要，点爱心标记重点。</small></section>'+
        '<section><h3>归档</h3>'+check('auto','自动总结',p.auto)+input('keep','保留 AI 正文回复数',p.keep,1,9999)+
        '<small>启用本聊天后，已用摘要或总结替代的楼层会自动隐藏。暂停本聊天即可恢复拾笺隐藏的楼层。卸载前请先逐个暂停。</small>'+
        input('reserve','总结时保留摘要数',p.reserve,0,9999)+
        '<small>近期正文之外，再留下这么多条最新摘要，暂不合并。设为 0 不额外保留。</small>'+
        check('users','小总结带上我的发言',p.users)+'<small>不抢话预设建议开启。发送 L0 时保留你的发言，合并时只在 L1 加入。</small>'+
        select('mode','触发方式',p.mode,[['counts','按条数'],['tokens','按 Token']])+levels+
        '<div class="gf-tools">'+button('add','＋ 添加层级')+(p[p.mode].length>2?button('minus','移除末层'):'')+'</div>'+
        '<small>更高层沿用末项。'+(p.mode==='tokens'?'使用酒馆当前分词器估算，可能与总结模型不同。':'首次合并带上开场白，不占摘要数。玩家发言不计数。')+'</small></section>'+
        '<section><h3>总结连接</h3>'+select('profile','酒馆连接',p.profile,opts)+
        '<small>请在酒馆连接管理器保存可用配置。选择后，待总结材料会发送至对应服务，可能产生费用。</small>'+
        check('reference','总结时参考角色设定',usesReference(s))+
        '<small>'+(s.ctx.groupId?'群聊暂不支持此项。':!s.id||!p.profile?'请先打开单人聊天并选择总结连接。':'仅对本聊天和所选连接生效。每层总结会发送角色描述、性格、场景、U 人设，以及角色世界书的常驻和关键词命中条目。可能增加费用。')+'</small>'+
        fold('prompts','编辑总结提示词',
            '<div class="gf-prompt-head"><h4>破限提示词 · 可选</h4>'+button('reset','清空','data-prompt="preamble"')+'</div><textarea aria-label="破限提示词" data-k="preamble" rows="3" placeholder="留空不发送。填写后作为总结请求的第一条系统消息。">'+esc(p.preamble)+'</textarea>'+
            '<small>当前账号共用，仅用于各层总结。</small>'+
            prompt('small','小总结',small)+
            '<small>还会附加通用规则、输出格式和适用的爱心要求。默认另有缩写示例与字数建议，自定义后不附加这两项。</small>'+
            fold('preview','查看完整小总结示例','<small>以下用虚构的三楼材料演示，第二楼已点心。不会读取真实设定或发起请求。</small><pre class="gf-preview">'+esc(preview(s))+'</pre>')+
            prompt('large','大总结',large)+
            '<small>默认从 L3 起，无爱心的批次会多留些篇幅，保留重要往来的缘由与回应。自定义大总结提示词后，L2 及以上都按自定义要求写。</small>')+'</section>'+
        '<section>'+check('recall','决策召回 · 实验',p.recall)+(p.recall?
            select('judge','决策连接',p.judge,opts)+input('limit','最多召回条数',p.limit,1,20)+
            input('timeout','超时秒数',p.timeout,1,120)+check('full','允许召回完整正文',p.full)+
            '<small>使用能返回 JSON 的模型。本轮发言、近期剧情和已压缩的完整逐楼摘要将发送到决策连接。完整正文会额外占用上下文。</small>'+
            button('test','测试决策连接')+'<p>上次召回 · '+esc(runtime.last||'尚无记录')+'</p>':'')+'</section></div>';
}
const range=r=>'#'+r.start+(r.start===r.end?'':' – '+r.end);
function leafCard(r,s) {
    const l=r.leaf;
    const disabled=s.on?'':'disabled';
    const attrs='data-key="'+r.key+'" '+disabled;
    const saved=l.extracted || l.presetText;
    const title=l.error?'待补':esc(l.kind)+(l.extracted||l.stripped?' · 已移除标签':r.detached?' · 已保留摘要':'')+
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
            (!l.text || (saved && saved!==l.text)?button('retry',saved?'恢复提取值':'重新提取',attrs):'')+button('edit',l.text?'编辑':'补填',attrs))+'</footer></article>';
}
function list(s) {
    const v=currentView(s), rows=v.rows.filter(r=>r.leaf);
    const merged=new Set(v.covered);
    for(const row of rows) row.merged=merged.has(row);
    const all=tab===0?rows:[...v.byId.values()].filter(n=>tab===1?n.level===1:n.level>=2).sort((a,b)=>a.end-b.end||a.level-b.level);
    const gaps=rows.filter(r=>r.leaf.error);
    const ready=mergeable(v.roots,s.prefs.reserve);
    const levels=[...new Set(ready.filter((n,i)=>!n.level ||
        (ready[i+1]?.level===n.level && ready[i+1].start===n.end+1)).map(n=>n.level+1))].sort((a,b)=>a-b);
    const missing=gaps.length?button('gap',gaps.length+' 条待补','data-key="'+gaps[0].key+'"'):'';
    const cards=all.slice(-limit).reverse().map(n=>tab?
        '<article><header><b>L'+n.level+' · '+range(n)+'</b><span></span><small>'+(n.held?'已释放':v.roots.includes(n)?'使用中':'已合并')+'</small></header>'+
        '<p>'+esc(n.text)+'</p><footer>'+button('jump','定位起始楼','data-index="'+n.start+'"')+
        button('locate','查看来源','data-index="'+n.end+'"')+
        (s.on && v.roots.includes(n)?button('delete-summary','删除总结','data-key="'+esc(n.id)+'" '+(runtime.busy?'disabled':'')):'')+
        '</footer></article>':leafCard(n,s)).join('');
    return '<nav>'+['逐楼摘要','小总结','大总结'].map((t,i)=>button('tab',t,'data-index="'+i+'" aria-pressed="'+(tab===i)+'"')).join('')+'</nav>'+
        '<div class="gf-tools"><small>'+all.length+' 条</small>'+missing+'<span></span>'+
        button('export',icon('download')+' 导出 JSON','title="仅导出当前有效记录"')+'</div>'+
        (s.on?'<div class="gf-tools">'+(runtime.busy?button('stop','停止合并'):levels.map(n=>button('merge','合并到 L'+n,'data-index="'+n+'" title="提前合并一批已离开保留窗口的连续材料"')).join(''))+'</div>':'')+
        (v.roots.some(n=>n.held)?'<small>已释放的记录不会自动重建。点「合并到」可从低到高按原范围重建，优先处理最早可用的一组。</small>':'')+
        (tab && all.some(n=>!v.roots.includes(n))?'<small>要删除已合并的总结，请先在「大总结」删除包含它的上层总结。</small>':'')+
        (cards||'<div class="gf-empty">'+icon('book-open')+'<h3>'+(tab?'暂无这一层的总结':s.on?'等下一条故事':'在当前聊天开启记录')+'</h3><p>'+
        (tab?'已提取的旧楼会先用逐楼摘要，近期保留正文。':s.on?'新回复中的摘要会出现在这里。':'先核对预设标签和总结连接。已有长档不会自动批量处理。')+'</p>'+button('config','查看设置')+'</div>')+
        (all.length>limit?button('more','显示更早记录'):'');
}
function showPicker() {
    const root=body().querySelector('details[open] .gf-picker');
    if(!root || root.firstChild) return;
    mountPicker(root,state(),sampleKey,()=>{
        sampleKey='';
        openDetails.delete('fields');
        refresh(true);
    });
}
function choose(key) {
    const s=state();
    if(!s.on || !currentView(s).rows.some(r=>r.key===key)) return;
    editingId=s.id;presetId=s.tagId;editing='';page='config';sampleKey=key;
    openDetails.add('fields');
    if(!panel.open) panel.showModal();
    refresh(true);
    body().querySelector('[data-fold=fields]').scrollIntoView({block:'start'});
}
function refresh(reset=false) {
    const s=state();
    refreshFloors();
    launch.title=s.on?'拾笺 · 已启用':'拾笺 · 未启用';
    if(!panel.open) return;
    if(editingId!==s.id) {
        editingId=s.id; editing=''; sampleKey=''; limit=40; reset=true; page='list';tab=0;
    }
    if(presetId!==s.tagId) {presetId=s.tagId;sampleKey='';reset=true;}
    const status=panel.querySelector('[role=status]');
    status.textContent=runtime.status || (!s.id?'请先打开聊天':s.on&&!s.prefs.profile?'已记录新回复 · 选择总结连接后才能合并':s.on?'已替换的楼层自动隐藏':'当前聊天已暂停');
    const wrap=body(), scroll=reset?0:wrap.scrollTop;
    if(!reset && (editing || (page==='config' && wrap.contains(document.activeElement)))) return;
    panel.querySelector('.gf-desc').textContent=s.ctx.chatId || '未选聊天';
    panel.querySelector('.gf-page').innerHTML=button(page==='list'?'config':'list',page==='list'?icon('sliders')+' 设置':icon('book')+' 总结管理');
    panel.querySelector('.gf-switch').innerHTML=check('enabled','本聊天启用',s.on);
    wrap.innerHTML=page==='list'?list(s):config(s);
    showPicker();
    const ref=wrap.querySelector('[data-k="reference"]');
    if(ref)ref.disabled=!!s.ctx.groupId||!s.id||!s.prefs.profile;
    wrap.scrollTop=scroll;
}
function notify(msg) {
    runtime.status=msg;
    panel.querySelector('[role=status]').textContent=msg;
}
function download() {
    const blob=new Blob([JSON.stringify(backup(currentView()),null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url;a.download='拾笺-'+Date.now()+'.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
}

function init() {
    if(document.getElementById(launch.id)) return;
    const mount=document.getElementById('extensionsMenu');
    if(!mount) return;
    launch.className='list-group-item flex-container flexGap5 interactable';
    launch.setAttribute('role','button');
    launch.tabIndex=0;
    launch.innerHTML='<div aria-hidden="true" class="fa-solid fa-book-open extensionsMenuExtensionButton"></div><span>拾笺</span>';
    mount.append(launch);
    panel.innerHTML='<div class="gf-frame"><header><div><strong>拾笺</strong><small class="gf-desc"></small></div><span></span><div class="gf-page"></div>'+button('close',icon('xmark'),'aria-label="关闭"')+'</header>'+
        '<div class="gf-strip"><div class="gf-switch"></div><small role="status"></small></div><div class="gf-body"></div></div>';
    document.body.append(panel);
    launch.onclick=()=>{panel.showModal();refresh(true);};
    panel.onclose=()=>{editing='';sampleKey='';body().querySelector('.gf-picker')?.replaceChildren();};
    runtime.choose=choose;
    panel.addEventListener('toggle',e=>{
        const id=e.target.dataset.fold;
        if(!panel.contains(e.target)) return;
        if(id) {if(e.target.open) openDetails.add(id); else openDetails.delete(id);}
        if(id==='fields') {
            if(e.target.open) showPicker();
            else {sampleKey='';e.target.querySelector('.gf-picker').replaceChildren();}
        }
    },true);
    panel.addEventListener('change',event=>{
        const el=event.target,k=el.dataset.k;
        if(!k) return;
        const s=state(),p=s.prefs;
        if(k==='enabled') {editing='';enable(el.checked);refresh(true);return;}
        let value=el.type==='checkbox'?el.checked:el.value;
        if(el.type==='number') {
            value=Math.min(+el.max,Math.max(+el.min,Math.trunc(Number(value))));
            el.value=value;
        }
        if(k==='reference'){
            if(!s.id||!p.profile||s.ctx.groupId)return;
            if(value)p.refs[s.id]=p.profile;
            else delete p.refs[s.id];
        } else if(k==='note'||k==='body') {
            value=tagName(value);
            if(!value || value===s.tags[k==='note'?'body':'note']) {
                el.value=s.tags[k];notify('请填写两个不同的有效标签名');return;
            }
            if(k==='note' && value!==s.tags.note) {
                if(p.rules) delete p.rules[s.tagId];
                sampleKey='';
            }
            p.tags[s.tagId]={...s.tags,[k]:value};
            el.value=value;
        } else if(k.startsWith('limit.')) p[p.mode][Number(k.slice(6))]=value;
        else p[k]=value;
        savePrefs();
        if(k==='keep'||k==='users') {syncVisibility(s);runtime.recount();refreshFloors();}
        if(k==='floorPanel') refreshFloors();
        if(k==='recall') runtime.last='';
        notify('设置已更新');
        if(k==='recall'||k==='mode'||k==='profile'||k==='note') {el.blur();refresh(true);}
        const sample=body().querySelector('.gf-preview');
        if(sample)sample.textContent=preview(s);
    });
    panel.addEventListener('click',async event=>{
        const b=event.target.closest('button[data-act]');
        if(!b) return;
        const {act,key,index,prompt}=b.dataset;
        const s=state(),p=s.prefs;
        if(act==='close') return panel.close();
        if(act==='export') return download();
        if(act==='jump') {
            panel.close();
            return s.ctx.executeSlashCommandsWithOptions('/chat-jump '+Number(index));
        }
        if(act==='merge') return merge(Number(index));
        if(act==='choose') return choose(key);
        if(act==='delete-summary') {
            const node=currentView(s).archives.find(n=>n.id===key);
            if(node && confirm('删除 L'+node.level+' 总结（'+range(node)+'）？\n将重新使用 '+node.children.length+
                ' 条'+(node.level===1?'逐楼摘要':'L'+(node.level-1)+' 总结')+'，下层内容会保留。删除后需手动合并才能重建。'))
                await deleteSummary(key,s.book);
            return;
        }
        if(act==='stop') {cancel();return;}
        if(act==='test') {
            if(!p.judge) return notify('请先选择决策连接');
            b.disabled=true;
            try {
                const reply=await bounded(new AbortController(),p.timeout*1000,signal=>request(s.ctx,p.judge,
                    '请只返回 JSON {"picks":[]}',{query:'你好',candidates:[]},128,signal));
                if(!Array.isArray(JSON.parse(reply).picks)) throw Error();
                notify('连接可用，返回了有效格式');
            } catch {notify('连接失败、超时或返回格式不符');}
            finally {b.disabled=false;}
            return;
        }
        if(act==='config'||act==='list') {page=act;editing='';sampleKey='';}
        if(act==='tab') {tab=Number(index);limit=40;editing='';}
        if(act==='more') limit+=40;
        if(act==='add') {p[p.mode].push(p[p.mode].at(-1));savePrefs();}
        if(act==='minus') {p[p.mode].pop();savePrefs();}
        if(act==='reset') {p[prompt]='';savePrefs();}
        if(act==='heart') return editLeaf(key,'heart');
        if(act==='retry') {
            if(s.book.leaves[key]?.text && !confirm('恢复旧版保存的提取值会替换当前摘要，已有总结保持不变。继续吗？')) return;
            return editLeaf(key,'retry');
        }
        if(act==='edit') editing=key;
        if(act==='back') editing='';
        if(act==='finish') {
            const value=panel.querySelector('#gf-note').value.trim();
            if(!value) return notify('请填写摘要');
            if(s.book.leaves[key]?.text===value) {editing='';refresh(true);return;}
            editing=''; editLeaf(key,'save',value);
        }
        if(act==='gap'||act==='locate') {
            tab=0;limit=Number.MAX_SAFE_INTEGER;
            const target=key||currentView(s).rows.find(r=>r.end===Number(index))?.key;
            editing=act==='gap'&&s.on?target:'';
            refresh(true);
            const node=body().querySelector('[data-key="'+target+'"]')?.closest('article');
            node?.scrollIntoView({block:'center'});node?.classList.add('gf-highlight');
            return;
        }
        if(page==='config') b.blur();
        const old=body().scrollTop;
        refresh(true);
        if(!['tab','config','list'].includes(act)) body().scrollTop=old;
        if(editing) panel.querySelector('#gf-note')?.focus();
    });
    runtime.refresh=refresh;
    refresh();
}
installClockRegex();
bind();
bindPreview();
init();
get().eventSource.on(get().eventTypes.APP_READY,init);
