// 拾笺双向消息协议。按窗口用途和方向分别校验字段，拒绝未知命令和多余数据。
export const themeKeys=['--SmartThemeBorderColor','--SmartThemeBlurTintColor','--SmartThemeBodyColor','--mainFontFamily','--monoFontFamily'];
export const skins=['paper','auto','mochi','glass','pixel'];
const record=o=>!!o && typeof o==='object' && !Array.isArray(o) && Object.getPrototypeOf(o)===Object.prototype;
const text=x=>typeof x==='string';
const short=x=>text(x) && x.length<=512;
const key=x=>short(x) && /^[a-zA-Z0-9.-]+$/.test(x);
const bool=x=>typeof x==='boolean';
const int=(min,max=Number.MAX_SAFE_INTEGER)=>x=>Number.isSafeInteger(x) && x>=min && x<=max;
const list=(test,max=Number.MAX_SAFE_INTEGER)=>arr=>Array.isArray(arr) && arr.length<=max &&
    Object.keys(arr).length===arr.length && Object.keys(arr).every((k,i)=>k===String(i) && test(arr[i]));
const shape=fields=>o=>record(o) && Object.keys(o).length===Object.keys(fields).length &&
    Object.entries(fields).every(([k,test])=>Object.hasOwn(o,k) && test(o[k]));
const oneOf=(...values)=>v=>values.includes(v);
const empty=shape({}),scope=int(1),depth=int(0),floor=int(0),level=int(1);
const command=fields=>shape({scope,...fields});
const active=command({}), item=command({key});
const number=int(1,10000000);
const promptKey=oneOf('small','large','preamble');
const settings={
    skin:oneOf(...skins),
    enabled:bool, stripNote:bool,floorPanel:bool, auto:bool,keep:int(1,9999),reserve:int(0,9999),users:bool,
    profile:short,reference:bool,small:text,large:text,largeStyle:oneOf('compact','detailed'),preamble:text,
    recall:bool,judge:short,limit:int(1,20),timeout:int(1,120),full:bool,note:short,body:short,
};
function setting(v) {
    if(!command({key:short,value:()=>true})(v)) return false;
    if(Object.hasOwn(settings,v.key)) return settings[v.key](v.value);
    return /^limit\.(0|[1-9]\d*)$/.test(v.key) && number(v.value);
}
function rule(r) {
    if(r===null || shape({waiting:oneOf(true)})(r)) return true;
    if(!shape({shape:text,chosen:list(short,64)})(r) || !r.chosen.length || r.shape.length>8192) return false;
    const [type,fields,extra]=r.shape.split(':');
    if(!fields || extra!==undefined) return false;
    let names;
    if(type==='hash' && /^(?:[2-9]|[1-5]\d|6[0-4])$/.test(fields))
        names=Array.from({length:Number(fields)},(_,i)=>'第 '+(i+1)+' 段');
    else if(type==='tags'||type==='lines') {
        names=fields.split('|');
        if(!names.every(n=>/^[\p{L}_][\p{L}\p{N}_.-]{0,63}$/u.test(n))) return false;
    } else return false;
    return names.length>=2 && names.length<=64 && new Set(names).size===names.length &&
        new Set(r.chosen).size===r.chosen.length && r.chosen.every(n=>names.includes(n));
}
const theme=o=>record(o) && Object.keys(o).every(k=>themeKeys.includes(k) && short(o[k]) &&
    !/[;{}\\<>@\x00-\x1f]|(?:url|image|var|env)\s*\(/i.test(o[k]));
const note=shape({text,error:text,kind:short,time:text,heart:bool,review:bool,merged:bool});
const row=shape({depth,key,end:floor,eligible:bool,held:bool,detached:bool,stripped:bool,restore:bool,
    conflict:bool,text,error:text,kind:short,time:text,heart:bool,review:bool,merged:bool});
const archive=shape({depth,id:key,level,start:floor,end:floor,text,held:bool,root:bool,children:int(1),expanded:bool});
const summary=shape({rows:list(r=>r?.id!==undefined?archive(r):row(r)),count:int(0),shown:int(0),missing:int(0),gap:short,
    levels:list(level),held:bool,focus:short,edit:bool});
const channelId=id=>text(id) && /^@side:[a-f0-9]{32}$/.test(id);
const draftId=id=>id===''||channelId(id);
const action=oneOf('models','test','save','delete');
const channelFields={ticket:scope,name:v=>text(v)&&v.length<=80,url:v=>text(v)&&v.length<=2048,
    model:short,maxTokens:int(1,60000),timeout:int(1,1800)};
const editor=shape({id:v=>short(v)&&/^@editor:[a-z0-9-]+:[a-z0-9-]+$/.test(v),
    name:short,group:short,source:short,model:short,error:short});
const config=shape({
    editors:list(editor),
    currentName:text,channels:list(shape({id:channelId,name:short,model:short})),
    preset:text, note:short,body:short,rule,profiles:list(shape({id:short,name:text})),
    auto:bool,keep:settings.keep,reserve:settings.reserve,users:bool,stripNote:bool,floorPanel:bool,
    limits:list(number),profile:short,reference:bool,group:bool,
    small:text,large:text,largeStyle:settings.largeStyle,preamble:text,
    recall:bool,decision:v=>v===null || shape({judge:short,limit:settings.limit,timeout:settings.timeout,full:bool,last:text})(v),
});
const screen=v=>shape({scope,on:bool,title:text,available:bool,busy:bool,status:text,reset:bool,pick:bool,
    page:oneOf('list','config'),data:v?.page==='list'?summary:config})(v);
const incoming={
    floor:{ready:empty,height:shape({height:int(1,100000)}),heart:empty,choose:empty,save:shape({text,base:text})},
    panel:{ready:empty,close:empty,list:active,config:active,more:active,export:active,
        editChannel:command({id:draftId}),endChannel:command({ticket:scope}),testSummary:active,
        setting,add:active,minus:active,reset:command({key:promptKey}),test:active,stop:active,
        jump:command({index:floor}),branch:item,merge:command({level}),
        delete:item,heart:item,retry:item,gap:item,choose:item,save:command({key,text,base:text}),
        sample:active,rule:command({ticket:scope,rule,apply:bool,fromSample:bool})},
};
// 只有从已验证的 channelDraft 获得的独立端口能提交新密钥。
const privateCommands={panel:{channelAction:command({...channelFields,action,secret:v=>text(v)&&v.length<=8192})}};
const outgoing={
    floor:{theme,skin:settings.skin,floor:note,result:shape({ok:bool,message:text})},
    panel:{theme,skin:settings.skin,screen,status:command({message:text}),sample:command({ticket:scope,target:bool,
        source:s=>s===null || shape({raw:text,end:floor,review:bool})(s)}),
        channelDraft:command({...channelFields,id:draftId,hasKey:bool}),
        channelResult:command({ticket:scope,action,ok:bool,message:text,models:list(short)}),
        summaryTested:command({message:text}),
        ruleResult:command({ticket:scope,ok:bool,message:text}),tested:command({message:text})},
};
const channel='sjcs.ui.1';
function valid(direction,frame,type,payload) {
    const table=direction==='host'?outgoing:direction==='ui'?incoming:direction==='private'?privateCommands:null;
    return !!table && Object.hasOwn(table,frame) && text(type) && Object.hasOwn(table[frame],type) && table[frame][type](payload);
}
export function packet(direction,frame,type,payload) {
    if(!valid(direction,frame,type,payload)) throw new TypeError('拾笺消息格式错误 '+type);
    return {channel,frame,type,payload};
}
export function receive(event,peer,origin,direction,frame) {
    if(!peer || !origin || origin==='null' || origin==='*' || event.source!==peer || event.origin!==origin) return;
    if(direction==='host'||direction==='ui') return unpack(event.data,direction,frame);
}
export function receivePrivate(data) {
    return unpack(data,'private','panel');
}
function unpack(m,direction,frame) {
    if(!record(m) || Object.keys(m).length!==4 || m.channel!==channel || m.frame!==frame) return;
    if(valid(direction,frame,m.type,m.payload)) return m;
}
