// 注册酒馆事件、生成拦截器及只影响显示的时间戳正则。
import { KEY, defaults } from '../features/core.js';
import { get, state, runtime, tasks, cancel, changedChat, syncVisibility } from './session.js';
import { schedule } from './summary.js';
import { afterResponse } from './notes.js';
import { intercept } from './generation.js';

export function installClockRegex(ctx=get()) {
    const prefs=ctx.extensionSettings[KEY]??=defaults();
    if(prefs.clockRegexInstalled) return;
    const scripts=ctx.extensionSettings.regex??=[];
    if(!Array.isArray(scripts)) return;
    const id='79086a9a-2b39-42c4-b29a-51f179f1df2a';
    const scriptName='拾笺 · 隐藏故事时间戳';
    const findRegex=/<(story_time|story_start|story_end)\s*>[^<>]*<\/\1\s*>/gi.toString();
    if(!scripts.some(r=>r?.id===id || r?.scriptName===scriptName ||
        (r?.findRegex===findRegex && r.markdownOnly && r.placement?.includes(2) && r.replaceString===''))) {
        scripts.push({id,scriptName,findRegex,replaceString:'',trimStrings:[],placement:[2],
            disabled:false,markdownOnly:true,promptOnly:false,runOnEdit:true,substituteRegex:0,
            minDepth:null,maxDepth:null});
    }
    prefs.clockRegexInstalled=true;
    ctx.saveSettingsDebounced();
}

export function bind() {
    const {eventSource:bus,eventTypes:ev}=get();
    const on=(name,fn)=>{ if(ev[name]) bus.on(ev[name],fn); };
    on('CHAT_CHANGED',changedChat);
    on('APP_READY',()=>syncVisibility());
    on('GENERATION_AFTER_COMMANDS',(type,options,dryRun)=>{
        if(dryRun) return;
        const s=state();
        // ST drops the last assistant on swipe. Let ST format the additional
        // recent turn itself, before it filters the chat by is_system.
        syncVisibility(s,s.prefs.keep+(type==='swipe'?1:0));
    });
    on('GENERATION_STOPPED',()=>{tasks.lookup?.abort();syncVisibility();});
    on('MESSAGE_RECEIVED',(i,type)=>afterResponse(Number(i),true,type));
    for(const name of ['MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPE_DELETED']) on(name,i=>{
        cancel();
        return afterResponse(Number(i?.messageId??i));
    });
    for(const name of ['MESSAGE_DELETED','MESSAGE_SENT']) on(name,()=>{cancel();syncVisibility();runtime.refresh();});
    on('GENERATION_ENDED',()=>{if(state().on) {syncVisibility();schedule();}});
    for(const name of ['PRESET_CHANGED','OAI_PRESET_CHANGED_AFTER']) on(name,()=>runtime.refresh());
    globalThis.gufaBeforeGeneration=intercept;
}
