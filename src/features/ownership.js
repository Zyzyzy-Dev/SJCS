// 标记由拾笺隐藏的原始楼层，避免接管其他来源已隐藏的消息。
// ST swaps "extra" when a swipe changes. Visibility belongs to the message
// itself, so keep ownership beside is_system, independent of the selected swipe.
export const marked=m=>m?.sjcs_hidden===1 || m?.sjcs_hidden===2;
export const managed=m=>!!m?.is_system && marked(m) && !m.extra?.bbs_hidden;
