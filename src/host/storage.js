// 保存聊天并读回校验，防止保存失败时误删正文或替换有效总结。
import { KEY, signature } from '../features/core.js';

export async function readBack(s) {
    // ST's saveChatConditional may swallow a write error. Confirm the saved header before use.
    const {ctx}=s;
    const group=!!ctx.groupId;
    const data=group?{id:ctx.chatId}:{file_name:ctx.chatId,avatar_url:ctx.characters[ctx.characterId].avatar};
    await ctx.saveChat();
    const response=await fetch(group?'/api/chats/group/get':'/api/chats/get',{
        method:'POST',headers:ctx.getRequestHeaders(),body:JSON.stringify(data),signal:AbortSignal.timeout(15000),
    });
    if(!response.ok) return false;
    return response.json();
}
export async function verify(s,node) {
    const saved=(await readBack(s))?.[0]?.chat_metadata?.[KEY];
    return saved?.nodes?.some(n=>n.id===node.id && n.text===node.text) &&
        signature(saved.holds??[])===signature(s.book.holds??[]);
}
