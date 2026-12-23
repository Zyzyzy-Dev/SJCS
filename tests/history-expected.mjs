// Literal fixtures, independent of the extension's history renderer.
export const start='【前情提要】\n以下是已经发生的剧情，按原叙事顺序整理。人物只知各自经历或获悉的事。\n\n';
export const end='\n\n【前情结束】近况以最新正文为准。请自然续写，不要照搬这份记录的内容或文风。';
export const history=(...notes)=>start+notes.join('\n\n')+end;
