// 处理新回复与楼层编辑，按需提供样例，存档核对成功后才移除正文中的摘要。
import { readBack } from './storage.js';
import { KEY, capture, generation, usable, block, stripExtracted, preserveLeaf, clockOf } from '../features/core.js';
import { selectFields } from '../features/fields.js';
import { state, runtime, cleaning, status, cancel, savePrefs, currentView, syncVisibility } from './session.js';
import { schedule } from './summary.js';

export function editLeaf(key,action,text) {
    const s=state(), {ctx,book}=s;
    const row=currentView(s).rows.find(r=>r.key===key);
    const i=row?.end ?? -1;
    if(!s.on || i<0 || !book.leaves[key]) return status('楼层已变化或未启用');
    cancel();
    const leaf=book.leaves[key];
    const wasEmpty=!leaf.text;
    if(action==='heart') leaf.heart=!leaf.heart;
    else if(leaf.text) {
        preserveLeaf(book,key,row);
        if(action==='retry') {
            const original=leaf.extracted||leaf.presetText;
            if(!original) return status('没有可恢复的提取值');
            leaf.text=original;
            leaf.kind='预设';
        } else {
            leaf.text=text;
            leaf.kind='手填';
        }
        delete leaf.review;
    } else capture(book,ctx.chat,i,s.tags,text,true,s);
    if(wasEmpty) syncVisibility(s);
    ctx.saveMetadataDebounced();
    status(action==='heart'?'已更新，下次合并时生效':'已更新逐楼摘要');
    if(action!=='heart') runtime.recount();
    if(wasEmpty && action!=='heart' && book.leaves[key].text) schedule();
}

// Read a sample on demand. An already filtered L0 is not a substitute for its
// source format, and the player may have independently edited the visible reply.
export function sampleFor(s,key) {
    if(!s.on) return;
    const rows=currentView(s).rows;
    for(let i=rows.length-1;i>=0;i--) {
        const r=rows[i], l=r.leaf;
        if(key && r.key!==key) continue;
        if(!l?.text || l.kind!=='预设' || l.tags?.note!==s.tags.note || (l.preset && l.preset!==s.tagId)) continue;
        if(!key && !l.preset) continue;
        const raw=l.filtered ? (!r.detached && block(s.ctx.chat[r.end].mes,s.tags.note).text) : l.text;
        if(!raw || (!key && s.rule?.shape && !l.review && selectFields(raw,s.rule).mismatch)) continue;
        return {raw,key:r.key,end:r.end,text:l.text,review:!!l.review};
    }
}

export function saveRule(previous,rule,sample,apply) {
    const s=state();
    if(s.tagId!==previous.tagId || s.tags.note!==previous.tags.note || previous.id!==s.id ||
        s.rule!==previous.rule) throw Error('预设或设置已变化，请重新打开提取范围');
    if(apply && (rule?.waiting || !sample)) throw Error('请先选择实际摘要');
    if(sample && (apply || sample.review)) {
        const fresh=sampleFor(s,sample.key);
        if(cleaning.size || s.book!==previous.book || !fresh || fresh.end!==sample.end ||
           fresh.raw!==sample.raw || fresh.text!==sample.text) throw Error('这一楼正在保存或已变化，请重新选择');
        const leaf=s.book.leaves[sample.key];
        if(apply) {
            const result=selectFields(fresh.raw,rule);
            if(result.mismatch) throw Error('所选内容无效，请核对这一楼');
            const row=currentView(s).rows.find(r=>r.key===sample.key);
            preserveLeaf(s.book,sample.key,row);
            const msg=s.ctx.chat[row.end];
            const clock=clockOf(msg.mes,result.text,result.time);
            // Keep the independent story clock, even if the player removed
            // that tag after extraction. Drop a deselected inline time field.
            if(!leaf.time || leaf.time===clockOf('',fresh.raw).time || clock.time)
                Object.assign(leaf,clock);
            leaf.text=result.text;
            if(rule) leaf.filtered=true;
            else delete leaf.filtered;
            // Applying to a legacy record replaces its text, including its old backup.
            if(leaf.extracted) leaf.stripped=true;
            delete leaf.extracted;
            delete leaf.presetText;
            leaf.preset=s.tagId;
        }
        delete leaf.review;
        s.ctx.saveMetadataDebounced();
    }
    const rules=s.prefs.rules??={};
    if(rule) rules[s.tagId]=rule;
    else delete rules[s.tagId];
    savePrefs();
    status(rule?.waiting?'下一条将完整提取，收到后可重新选择':apply?'已应用到第 '+sample.end+' 楼和新摘要':'已保存，从下一条摘要生效');
    if(apply) runtime.recount();
}

// MESSAGE_RECEIVED is awaited before ST's final render. Finish the transaction
// here, before other renderers attach their widgets to CHARACTER_MESSAGE_RENDERED.
export async function cleanReply(s,index,type='normal') {
    const {ctx,book,tags}=s, msg=ctx.chat[index];
    if(!msg || !s.on || !s.prefs.stripNote || !usable(msg) || msg.is_user || cleaning.has(msg)) return false;
    const key=currentView(s).rows.find(r=>r.end===index)?.key, leaf=book.leaves[key];
    if(leaf?.kind!=='预设' || !leaf.text || leaf.extracted || leaf.stripped) return false;
    const original=leaf.text, raw=msg.mes, note=block(raw,tags.note).text;
    if(!note || (leaf.filtered ? (!s.rule || selectFields(note,s.rule).text!==original) : note!==original)) return false;
    const clean=stripExtracted(raw,tags,note);
    if(clean===null) return false;
    const swipe=msg.swipe_id??0, previous=msg.swipes?.[swipe], versionId=generation(msg);
    // A non-streaming swipe has no text yet, and a continuation still has the old text.
    const appending=['continue','append','appendFinal'].includes(type);
    if(previous!=null && previous!==raw && !appending) return false;
    const active=()=> {
        const now=state();
        return now.id===s.id && now.book===book && now.ctx.chat[index]===msg &&
            generation(msg)===versionId && book.leaves[key]===leaf;
    };
    const intact=text=>active() && msg.mes===text &&
        (!msg.swipes || msg.swipes[swipe]===text || (text===raw && msg.swipes[swipe]===previous));
    const replace=(before,after)=>{
        msg.mes=after;
        if(msg.swipes) msg.swipes[swipe]=after;
        if(msg.extra?.display_text===before) msg.extra.display_text=after;
        const info=msg.swipe_info?.[swipe]?.extra;
        if(info?.display_text===before) info.display_text=after;
    };
    cleaning.add(msg);
    try {
        const saved=await readBack(s);
        if(!intact(raw) || !state().on || !state().prefs.stripNote || !usable(msg) ||
            leaf.text!==original || leaf.kind!=='预设') return false;
        if(saved?.[0]?.chat_metadata?.[KEY]?.leaves?.[key]?.text!==original ||
            saved[index+1]?.mes!==raw) {
            status('未确认摘要保存，已保留原回复');
            return false;
        }
        // Keep the original leaf and its key: prose edits must not break L1+.
        leaf.stripped=true;
        replace(raw,clean);
        let ok=false;
        try {
            const data=await readBack(s);
            const stored=data?.[index+1];
            ok=stored?.mes===clean && (!stored.swipes || stored.swipes[swipe]===clean) &&
                data[0]?.chat_metadata?.[KEY]?.leaves?.[key]?.stripped===true &&
                data[0]?.chat_metadata?.[KEY]?.leaves?.[key]?.text===original;
        } catch { /* restore below if still current */ }
        if(!ok && intact(clean)) {
            delete leaf.stripped;
            replace(clean,raw);
            ctx.saveMetadataDebounced();
            status('未确认清理结果，已恢复当前消息，请核对存档');
        }
        if(ok && intact(clean) && ctx.streamingProcessor) {
            // Streaming has already displayed the last chunk. Use ST's own
            // Markdown/regex pipeline once, before the render event, even for
            // notes containing HTML, Markdown or text repeated in the body.
            try {ctx.updateMessageBlock?.(index,msg);} catch {status('摘要已移除，显示未刷新，请重载聊天');}
        }
        return ok;
    } catch {
        if(active()) status('未确认摘要保存，未清理对应回复');
        return false;
    } finally {
        cleaning.delete(msg);
        if(active()) runtime.refresh();
    }
}
export async function afterResponse(index,newReply=false,type) {
    const s=state();
    if(!s.on || !Number.isInteger(index)) return;
    const captured=capture(s.book,s.ctx.chat,index,s.tags,undefined,false,s);
    syncVisibility(s);
    if(captured) s.ctx.saveMetadataDebounced();
    if(newReply && s.prefs.stripNote && type!=='first_message') {
        await cleanReply(s,index,type);
    }
    if(captured && s.rule && currentView(s).rows.find(r=>r.end===index)?.leaf?.review && state().book===s.book)
        status('第 '+index+' 楼已完整提取，请核对提取范围');
    else runtime.refresh();
    schedule();
}
