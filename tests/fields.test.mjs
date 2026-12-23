import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectFields,selectFields} from '../src/features/fields.js';

const lines=['serial: ❄️No.001','time: 今夜 19:30','scene: 屋檐下','plot: 雨落下来。','他把伞递了过去。','echo：他说：“明天见。”'];
const note=lines.join('\n');
const rule=(sample,...chosen)=>({shape:inspectFields(sample).shape,chosen});
const plot=rule(note,'plot');
const retained=(text,r)=>assert.deepEqual(selectFields(text,r),{text,mismatch:true});
const selected=(text,r,value)=>assert.deepEqual(selectFields(text,r),{text:value,mismatch:false});
const unknown=text=>assert.deepEqual(inspectFields(text),{parts:[],shape:''});

test('默认原样保留，未知或空选择保护原始内容，不误判为成功',()=>{
    for(const raw of [note,'  月色如水。 \n','甲：要一起走吗？\n乙：好。']) {
        selected(raw,undefined,raw);
        selected(raw,null,raw);
    }
    for(const bad of [{},true,rule(note),rule(note,'plot','plot'),rule(note,'不存在'),{...plot,chosen:'plot'}]) retained(note,bad);
});

test('小冰块首尾标签、换行末尾反斜线、全角冒号、大小写、跨行与模板均兼容',()=>{
    const wrapped=['\\<meow_FM>','serial: 编号','TIME: yyyy mm dd ☆ HH:mm','scene: 位置','Plot：本楼剧情','echo：对白','\\</meow_FM>'].join('\\\r\n');
    const {shape,parts}=inspectFields(wrapped,'meow_FM');
    assert.equal(shape,plot.shape);
    assert.equal(parts[3].value,'本楼剧情');
    assert.equal(inspectFields('<MEOW_fm>'+note+'</meow_FM>','meow_FM').shape,shape);
    assert.equal(inspectFields('<MEOW_fm>'+note+'</meow_FM>','另一个标签').shape,'');
    assert.equal(shape.includes('雨落'),false);
    selected(lines.join('\\\n'),plot,'雨落下来。\n他把伞递了过去。');
    selected(note.replaceAll('\n','\r\n'),plot,'雨落下来。\n他把伞递了过去。');
    selected(note,rule(note,'echo','plot'),'雨落下来。\n他把伞递了过去。\n他说：“明天见。”');
    selected([lines[5],...lines.slice(0,5)].join('\n'),rule(note,'echo','plot'),'他说：“明天见。”\n雨落下来。\n他把伞递了过去。');
});

test('中文行字段、混合字段、空值下一行的内容、行中冒号和数字时间',()=>{
    const raw='时间：子时\n  剧情总结 :\n她抬眼，墙上的钟显示：01:12。\n“我来接你。”\n印记：折伞';
    selected(raw,rule(raw,'剧情总结'),'她抬眼，墙上的钟显示：01:12。\n“我来接你。”');
    selected(raw,rule(raw,'印记'),'折伞');
    unknown('阿明：明天走吗？\n阿林：是。');
    unknown('Rose: Goodbye.\nBob: Wait.');
    // Unclear if a new character is speaking or if a new field was added.
    retained('时间：子时\n剧情总结：\n她看了眼钟：01:12。\n印记：折伞',rule(raw,'剧情总结'));
});

test('第 14 条换格式、增删字段、增添新说话人、重复、空或占位都保留全文',()=>{
    for(const text of [
        '标题 # 人物 # 新的剧情', '没有可识别结构的摘要', 'plot: 剧情',
        note.replace('scene: 屋檐下\n',''),note.replace('time: 今夜 19:30','time:   '),
        note.replace('他把伞递了过去。','李明：收下吧。'),note+'\nPLOT：又一段',
        note.replace('plot: 雨落下来。\n他把伞递了过去。','plot: ...'),
        note+'\n天气: 阴', '<plot>雨</plot><echo>伞</echo>', '其他文字\n'+note,
    ]) retained(text,plot);
});

test('按井号段数识别，不持有样例值；井号增减、混用或空段不盲选',()=>{
    const sample='错投 / 今夜 18:48 # 小银：坐在台边。小孟：靠近她。 # 雨声愈发响亮。';
    const {parts,shape}=inspectFields('<摘要>'+sample+'</摘要>','摘要');
    assert.equal(shape,'hash:3');
    assert.equal(parts.length,3);
    const third={shape,chosen:[parts[2].name]};
    selected(sample,third,'雨声愈发响亮。');
    selected('标题#人物#街角偶遇。',third,'街角偶遇。');
    selected('标题 ＃ 人物 ＃ 寒暄。',third,'寒暄。');
    for(const bad of [sample+' # 后记','标题 # 剧情','标题 #  # 剧情','标题 # 人物 #','标题 # 人物 # 剧情 #123','标题#22#23','标题#人物 # 剧情']) retained(bad,third);
});

test('只接受完整、唯一的并列子标签，多选输出按原始顺序拼接',()=>{
    const raw='<time>今夜</time>\n<剧情>风起。\n随后落雨。</剧情><echo>“拿着伞。”</echo>';
    const {shape}=inspectFields('<摘要>'+raw+'</摘要>','摘要');
    const r={shape,chosen:['echo','剧情']};
    selected(raw,r,'风起。\n随后落雨。\n“拿着伞。”');
    selected(raw.replace('echo','ECHO'),r,'风起。\n随后落雨。\n“拿着伞。”');
    for(const text of [raw+'<echo>“好。”</echo>',raw+'多余散文',raw.replace('今夜',' '),raw.replace('</剧情>',''),raw.replace('风起','<x>风起</x>'),raw.replace('<time>','<time id="1">')]) {
        retained(text,r);
        unknown(text);
    }
});

test('跨格式同名不匹配，模棱两可的混排不自动分段',()=>{
    const sample='plot: 吹风\necho: 走吧';
    const tagged='<plot>吹风</plot><echo>走吧</echo>';
    retained(sample,rule(tagged,'plot'));
    retained(tagged,rule(sample,'plot'));
    unknown('plot: 树下 # 位于山腰 # 转身\necho: “走吧。”');
    unknown('plot: 甲\nPLOT：乙');
    unknown('time: 子时\nplot:');
    unknown('内容未识别');
});
