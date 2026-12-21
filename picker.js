import { inspectFields, selectFields } from './fields.js';
import { sampleFor, saveRule } from './host.js';

export function ruleName(rule) {
    if(rule?.waiting) return '等待新摘要';
    return rule?.chosen?.length?'保留 '+rule.chosen.join(' + '):'完整保留';
}

// When the original tag was stripped we still know the field names. Never
// synthesize the missing values or offer to rewrite a floor without a sample.
function fromRule(rule) {
    const shape=rule?.shape||'';
    const [type,names]=shape.split(':');
    if(!names) return {shape:'',parts:[]};
    const fields=type==='hash' ? Array.from({length:Math.min(64,+names)},(_,i)=>'第 '+(i+1)+' 段') : names.split('|');
    return {shape,parts:fields.map(name=>({name,value:''}))};
}

export function mountPicker(root,s,key,done) {
    const sample=sampleFor(s,key);
    root.innerHTML='<div class="gf-tools"><small class="gf-source"></small><span></span>'+
        '<button type="button" class="gf-paste">粘贴格式</button><button type="button" class="gf-wait">下条再选</button></div>'+
        '<textarea class="gf-template" hidden rows="5" aria-label="摘要格式或样例" placeholder="粘贴一条完整摘要或预设中的摘要格式，可带外层标签"></textarea>'+
        '<div class="gf-fields"></div><div class="gf-result" aria-live="polite"><b></b><div></div></div>'+
        '<label class="gf-apply"><span></span><input type="checkbox"></label>'+
        '<small class="gf-info">仅保存本预设的选择。移除正文中的摘要后，未选内容无法找回。格式不符时会完整保留。</small>'+
        '<small class="gf-problem" role="alert"></small><footer><button type="button" class="gf-all">完整保留</button>'+
        '<button type="button" class="gf-save-rule">保存选择</button></footer>';
    const q=x=>root.querySelector(x), area=q('textarea'), fields=q('.gf-fields'), apply=q('.gf-apply input');
    const problem=q('.gf-problem'), save=q('.gf-save-rule'), paste=q('.gf-paste'), all=q('.gf-all');
    let source,parsed,rule,raw;
    function preview(reset=false) {
        const chosen=parsed.parts.filter((_,i)=>fields.children[i].firstChild.checked).map(p=>p.name);
        rule=chosen.length?{shape:parsed.shape,chosen}:null;
        const selected=parsed.parts.filter(p=>chosen.includes(p.name));
        const result=source && rule?selectFields(raw,rule):null;
        const unknown=!parsed.parts.length;
        const value=result?.text??(rule?selected.map(p=>p.value).join('\n').trim():'');
        const changed=!!(s.rule?.shape && s.rule.shape!==parsed.shape);
        const headline=area.hidden?(source?'提取预览':'已保存的字段'):'格式示意';
        q('.gf-result b').textContent=headline+' · '+ruleName(rule);
        q('.gf-result div').textContent=value || (unknown ?
            (raw?'未识别出可靠的分段，将完整保留。':'可粘贴格式，或选「下条再选」等下一条回复。'):
            raw?'保留以上全部内容和原格式。':'没有可预览的原始摘要，仍可调整字段。');
        problem.textContent=result?.mismatch?'所选字段为空或内容无效，请重新选择。':
            !reset && changed && !rule && raw?'格式已变化。请选择字段，或点击「完整保留」。':'';
        save.disabled=!!result?.mismatch || (!reset && ((!rule && changed) || unknown));
        all.disabled=!s.rule && !rule && !source;
    }
    function render() {
        source=area.hidden?sample:null;
        raw=source?.raw||area.value.trim();
        if(area.hidden && !source) raw='';
        parsed=raw?inspectFields(raw,source?undefined:s.tags.note):area.hidden?fromRule(s.rule):{parts:[],shape:''};
        q('.gf-source').textContent=!area.hidden?'粘贴样例':source?
            (source.review?'已完整提取':'摘要样例')+' · #'+source.end:key?'本楼没有可用的完整样例':'当前预设';
        paste.textContent=area.hidden?'粘贴格式':'返回';
        q('.gf-apply').hidden=!source;
        apply.checked=false;
        if(source) q('.gf-apply span').textContent='同时应用到第 '+source.end+' 楼';
        fields.replaceChildren();
        for(const {name,value} of parsed.parts) {
            const label=document.createElement('label'),box=document.createElement('input');
            const title=document.createElement('b'),text=document.createElement('span');
            box.type='checkbox';
            box.checked=s.rule?.shape===parsed.shape && s.rule.chosen.includes(name);
            title.textContent=name;
            text.textContent=value;
            label.append(box,title,text);
            fields.append(label);
        }
        preview();
    }
    function commit(next) {
        try {
            saveRule(s,next,next?.waiting?null:source,!!(source && !next?.waiting && apply.checked));
            done();
        } catch(e) {problem.textContent=e.message;}
    }
    fields.onchange=()=>preview();
    paste.onclick=()=>{area.hidden=!area.hidden;render();if(!area.hidden) area.focus();};
    area.oninput=render;
    all.onclick=()=>{fields.querySelectorAll('input').forEach(el=>el.checked=false);preview(true);};
    q('.gf-wait').onclick=()=>{
        if(confirm('从下一条开始完整提取，直到你选好新的范围。已有摘要不变。继续吗？')) commit({waiting:true});
    };
    save.onclick=()=>commit(rule);
    render();
}
