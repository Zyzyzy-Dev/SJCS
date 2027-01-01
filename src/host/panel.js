// 主窗口的会话与命令处理。所有写入都以当前聊天、预设和仍有效的记录为准。
import { setWritingPrompt } from '../features/model.js';
import { tagName,backup,KEY } from '../features/core.js';
import { state, enable, currentView, runtime, savePrefs, cancel, syncVisibility } from './session.js';
import { merge, deleteSummary } from './summary.js';
import { editLeaf, sampleFor, saveRule } from './notes.js';
import { profilesFor,listView,settingsView } from './views.js';
import { bounded,request,probeSummary } from './requests.js';
import { EDITOR,editorTarget } from './editor-api.js';
import { CURRENT,findChannel,referenceTarget } from './connections.js';
import { channelDraft,readDraft,storeChannel,listModels } from './side-api.js';

function changeSetting(s,k,value) {
    const p=s.prefs;
    // 外观不影响请求，换肤时不要通过 savePrefs 取消正在进行的总结或召回。
    if(k==='skin') {
        p.skin=value;
        s.ctx.saveSettingsDebounced();
        return;
    }
    if(k==='small'||k==='large') setWritingPrompt(p,k,value);
    else if(k==='reference') {
        if(!s.id || !p.profile || s.ctx.groupId) throw Error('请先打开单人聊天并选择总结连接');
        if(value && !referenceTarget(s)) throw Error('当前连接尚未就绪，请先检查总结 API 设置');
        if(value) p.refs[s.id]=referenceTarget(s);
        else delete p.refs[s.id];
    } else if(k==='note'||k==='body') {
        value=tagName(value);
        if(!value || value===s.tags[k==='note'?'body':'note']) throw Error('请填写两个不同的有效标签名');
        if(k==='note' && value!==s.tags.note && p.rules) delete p.rules[s.tagId];
        p.tags[s.tagId]={...s.tags,[k]:value};
    } else if(k.startsWith('limit.')) {
        const i=Number(k.slice(6));
        if(i>=p.counts.length || (i>0 && value<2)) throw Error('请检查归档层级与数量');
        p.counts[i]=value;
    } else {
        // Keys and types are allowlisted in the message schema.
        const special=k==='profile' && (value===CURRENT || (value.startsWith(EDITOR)?!!editorTarget(s.ctx,value):!!findChannel(p,value)));
        if((k==='profile'||k==='judge') && value && !special && !profilesFor(s.ctx).some(o=>o.id===value))
            throw Error('连接已变化，请重新选择');
        p[k]=value;
    }
    savePrefs();
    if(k==='keep'||k==='users') {syncVisibility(s);runtime.recount();}
    if(k==='recall') runtime.last='';
}
function download(s) {
    const blob=new Blob([JSON.stringify(backup(currentView(s)),null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;
    a.download='拾笺-'+Date.now()+'.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
}
async function testJudge(s) {
    const p=s.prefs;
    if(!p.judge) return '请先选择决策连接';
    try {
        const text=await bounded(new AbortController(),p.timeout*1000,signal=>request(s.ctx,p.judge,
            '请只返回 JSON {"picks":[]}',{query:'你好',candidates:[]},128,signal));
        if(Array.isArray(JSON.parse(text).picks)) return '连接可用，返回了有效格式';
    } catch { /* Do not forward provider diagnostics. */ }
    return '连接失败、超时或返回格式不符';
}

// One controller per open dialog. A picker ticket is meaningful only here;
// raw samples for checking stale writes stay on this side of the channel.
export function createPanel(send,close,initialKey='') {
    const expanded=new Set(),visible=new Map();
    let page=initialKey?'config':'list',target=initialKey,limit=40,scope=1,ticket=0;
    let sample,testingScope,ready=false,editor,probe;
    function endEditor() {
        editor?.job?.abort();
        editor=undefined;
    }
    function dispose() {
        endEditor();
        probe?.abort();
        probe=undefined;
    }
    function identity(s) {return [s.id,s.tagId,s.ctx.chatMetadata?.[KEY]];}
    let context=identity(state());
    function changed(s) {return context.some((x,i)=>x!==identity(s)[i]);}
    function refresh(reset=false,focus='',edit=false) {
        if(!ready) return;
        const s=state();
        if(changed(s)) {
            dispose();
            context=identity(s);scope++;
            expanded.clear();
            page='list';target='';limit=40;sample=null;reset=true;focus='';edit=false;
        }
        const status=runtime.status || (!s.id?'请先打开聊天':!s.on?'当前聊天已暂停':
            !s.prefs.profile?'已记录新回复 · 选择总结连接后才能合并':'已替换的楼层自动隐藏');
        const data=page==='config'?settingsView(s):listView(s,{limit,expanded,focus,edit});
        visible.clear();
        if(page==='list') {
            limit=Math.max(limit,data.shown);
            for(const row of data.rows) if(row.id) visible.set(row.id,row.root);
        }
        send('screen',{page,scope,pick:page==='config' && !!focus,on:s.on,available:!!s.id,title:s.ctx.chatId||'未选聊天',
            busy:runtime.busy,status,reset,data});
    }
    function notify(message) {send('status',{scope,message});}
    function choose(key) {
        const s=state();
        if(!s.on || !currentView(s).rows.some(r=>r.key===key && r.leaf)) return;
        page='config';target=key;sample=null;
        refresh(true,key);
    }
    function showSample(s) {
        const source=sampleFor(s,target);
        sample={previous:s,source,ticket:++ticket};
        send('sample',{scope,ticket,target:!!target,source:source?
            {raw:source.raw,end:source.end,review:source.review}:null});
        target='';
    }
    function commit(p) {
        if(!sample || sample.ticket!==p.ticket || (p.apply && !p.fromSample)) return;
        const {previous,source}=sample;
        try {
            saveRule(previous,p.rule,p.fromSample?source:null,p.apply);
            sample=null;target='';
            send('ruleResult',{scope,ticket:p.ticket,ok:true,message:''});
            refresh(true);
        } catch(e) {
            send('ruleResult',{scope,ticket:p.ticket,ok:false,message:e.message});
        }
    }
    async function runChannel(s,p) {
        const active=editor;
        if(!active || active.ticket!==p.ticket || active.job) return;
        const {previous}=active;
        function reply(ok,message,models=[]) {
            if(editor===active && !changed(state()))
                send('channelResult',{scope,ticket:p.ticket,action:p.action,ok,message,models});
        }
        try {
            if(previous && findChannel(s.prefs,previous.id)!==previous)
                return reply(false,'渠道已变化，请重新打开');
            const value=p.action==='delete'?null:readDraft(p,previous);
            if(p.action==='save'||p.action==='delete') {
                storeChannel(s.prefs,previous,value);
                savePrefs();
                runtime.status=value?'已保存并选用副 API':'已删除副 API';
                reply(true,runtime.status);
                endEditor();
                refresh(true);
                return;
            }
            active.job=new AbortController();
            if(p.action==='models') {
                const models=await bounded(active.job,30000,signal=>listModels(s.ctx,value,signal));
                return reply(true,'已拉取 '+models.length+' 个模型',models);
            }
            const result=await probeSummary(s.ctx,'',value,active.job);
            reply(true,result);
        } catch(e) {
            reply(false,e.message||'副 API 操作失败');
        } finally {active.job=undefined;}
    }
    async function testSummary(s) {
        if(probe) return;
        const id=scope,target=referenceTarget(s),profile=s.prefs.profile;
        const controller=probe=new AbortController();
        let message;
        try {
            message=await probeSummary(s.ctx,profile,findChannel(s.prefs,profile),controller);
        } catch(e) { message=e.message||'连接测试失败'; }
        finally {
            if(probe===controller) {
                probe=undefined;
                const now=state();
                if(id===scope && page==='config' && !changed(now)) {
                    const same=target===referenceTarget(now);
                    if(!same || (profile.startsWith(EDITOR) && !target)) refresh(true);
                    send('summaryTested',{scope,message:same?message:'连接已变化，请重新测试'});
                }
            }
        }
    }
    async function handle({type,payload:p}) {
        if(type==='ready') {
            ready=true;
            refresh(true,target);
            return;
        }
        if(type==='close') {dispose();return close();}
        const s=state(),prefs=s.prefs;
        if(!ready || p.scope!==scope || changed(s)) return refresh(true);
        if(type==='setting' && p.key==='enabled') {
            const previousPage=page;
            enable(p.value);
            // Initial enable creates the metadata object and invalidates the old scope.
            // Keep the active page on this deliberate change only.
            const next=state();
            if(s.id===next.id && s.tagId===next.tagId) page=previousPage;
            refresh(true);
            return;
        }
        if(type==='list'||type==='config') {
            dispose();
            page=type;target='';sample=null;
            return refresh(true);
        }
        if(page==='config') {
            if(type==='testSummary') return testSummary(s);
            if(type==='editChannel') {
                endEditor();
                const previous=p.id?findChannel(prefs,p.id):undefined;
                if(p.id && !previous) return notify('渠道已被删除');
                editor={previous,ticket:++ticket};
                return send('channelDraft',{scope,...channelDraft(previous,ticket)});
            }
            if(type==='endChannel' && editor?.ticket===p.ticket) return endEditor();
            if(type==='channelAction') return runChannel(s,p);
            if(type==='sample') return showSample(s);
            if(type==='rule') return commit(p);
            if(type==='test' && prefs.recall && testingScope!==scope) {
                testingScope=scope;
                const id=scope,judge=prefs.judge;
                try {
                    const message=await testJudge(s);
                    const current=state();
                    if(scope===id && !changed(current)) send('tested',{scope,
                        message:current.prefs.judge===judge?message:'连接已更换，请重新测试'});
                } finally {
                    if(testingScope===id) testingScope=undefined;
                }
                return;
            }
            if(type==='setting') {
                try {changeSetting(s,p.key,p.value);}
                catch(e) {refresh(true);notify(e.message);return;}
                if(p.key==='note') {target='';sample=null;}
                runtime.status='设置已更新';
                runtime.refresh();
                if(['recall','profile','note','body'].includes(p.key)) refresh(true);
                return;
            }
            const limits=prefs.counts;
            if(type==='add') limits.push(limits.at(-1));
            else if(type==='minus' && limits.length>2) limits.pop();
            else if(type==='reset') {
                if(p.key==='small'||p.key==='large') setWritingPrompt(prefs,p.key,'');
                else prefs[p.key]='';
            }
            else return;
            savePrefs();
            refresh(true);
            return;
        }
        if(type==='export') return download(s);
        if(type==='more') {limit+=40;return refresh(true);}
        if(type==='branch') {
            if(!visible.has(p.key)) return;
            if(!expanded.delete(p.key)) expanded.add(p.key);
            return refresh(true);
        }
        if(type==='gap') return refresh(true,p.key,s.on);
        const view=currentView(s);
        if(type==='jump') {
            if(!view.rows.some(r=>r.end===p.index) && !view.archives.some(n=>n.start===p.index) &&
                ![...view.byId.values()].some(n=>n.level && n.start===p.index)) return;
            close();
            return s.ctx.executeSlashCommandsWithOptions('/chat-jump '+p.index);
        }
        if(!s.on) return;
        if(type==='stop') return cancel();
        if(type==='merge' && p.level<=view.rows.length) return merge(p.level);
        if(type==='choose') return choose(p.key);
        if(type==='delete') {
            if(visible.get(p.key) && view.archives.some(n=>n.id===p.key))
                await deleteSummary(p.key,s.book);
            return;
        }
        const leaf=view.rows.find(r=>r.key===p.key)?.leaf;
        if(!leaf) return notify('楼层已变化，请重新核对');
        if(type==='heart') return editLeaf(p.key,'heart');
        if(type==='retry') return editLeaf(p.key,'retry');
        if(type==='save') {
            if(!p.text.trim()) return notify('请填写摘要');
            if((leaf.text||'')!==p.base) return notify('摘要已在别处修改，请先核对');
            if(p.text.trim()!==leaf.text) editLeaf(p.key,'save',p.text.trim());
            refresh(true);
        }
    }
    return {handle,refresh,choose,dispose};
}
