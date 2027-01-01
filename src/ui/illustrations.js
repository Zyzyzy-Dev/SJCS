// 题头与外观小样共用的本地矢量图。
import {mochi,pixel} from './stickers.js';

// 花间笺 · 折梅。枝干用两道枯笔，浅瓣、朱蕊和未开的花苞分开绘制。
function plum(x,y,size,angle) {
    const stamens=[5,47,91,130,176,222,271,306,331].map((a,i)=>
        `<path transform="rotate(${a})" d="M0 .4 Q-.6 -1 0 -${3+i%3}m0 0h.35"/>`).join('');
    return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${size})">
        <path fill="#fffaf0" stroke="#896845" stroke-width=".95" d="M-.7-4.8C-1-8.2 1.5-10.8 4.1-10.5Q6-10.8 6.5-9
            C9-8.7 8.6-5.1 6.1-3.1C9.4-4.1 12.6-2.9 12-.4Q13 2.3 11 3.3Q9 6 4 3.4
            C6.4 6 5.6 10.4 3 10.4Q1 12.4-.9 10.9C-4 10.4-4.5 7-3 4.5
            Q-6 8-9.7 6.3Q-12.6 5.3-11.5 2.4C-12.4.2-10.3-2.4-6.3-1.7
            Q-10.7-4.4-8.8-7.5Q-8.4-10.3-5.6-9.7C-3.6-10.6-.6-8.4-.7-4.8Z"/>
        <path fill="none" stroke="#ca9465" stroke-width=".65" d="M-1-6v2.6m7.2.2L3-1M4 3.4l-2-2M-3 4.5l1-3M-6-1.6l3 .8"/>
        <g stroke="#ad573a" fill="none" stroke-width=".76">${stamens}</g>
        <circle r="1.6" fill="#a64a31"/>
    </g>`;
}
const paper=`<svg viewBox="0 0 300 100" aria-hidden="true" fill="none" stroke-linejoin="round" stroke-linecap="round">
    <path fill="#54593e" d="M293 0h6l-10 7-3 6-5 1-3 4-12 1-6 4-13 2-10 8-6 1-5 6-6 1-2 5-6 2-4 6-7 2-6 5-13 1-6 3-13 1-10 4-7-2-21 1-12-3-13 1-13 4-8 5-9 1-4 3-16 2-13 6-14 1L6 97l5-3 21-7 9-2 7-4 17-3 5-3 9-1 7-5 13-4 15-2 12 3 14-1 9 1 14-4 9 .2 11-4 10-1 10-6 4-1 3-5 6-3 7-8 5-1 3-4 9-3 5-6 14-1 6-5 10 .2 5-5 5-1Z"/>
    <g stroke="#a2946b" stroke-width=".93">
        <path d="M292 4l-7 7-3 1-7 5m-7 0-7 4-13 1M235 30l-6 2-7 6-3 .4m-3 5-9 8-10 5m-8 3-12 2-6 2m-14 2-5 2-10-1.5M82 73l-6 2"/>
    </g>
    <g stroke="#565637" stroke-width="1.12">
        <path d="M266 17q-10-2-13-6l-8-2m11 4-3 2-3-.5M238 29l-11-.5-7 4-6 .7-6 3m18-7-4-3
            M219 41l-1 10-4 4 1 8-5 4-2 9-6 5-1 6m14-24 5-4 2-5m-14 18-5-4m8-21-8 2-4-4-12-3-6-4
            M182 60l-5-5-9-1-11-5-8 1m22 13-7 5-8 1-6 5-12 1m14-2-4 5-5 1M128 66l-8-6-1-5-8-5-2-10-4-5m6 15-5 2-8-2m-15 21-8 10-10 4-5 6m15-10-4 7
            M58 81l-6-4-11-1-6-5-5 1m18 4-2-4M28 89l-7-2-7 1M22 91l-3 2-4-2"/>
        <path stroke-width=".7" d="M288 6l-3-1 1-3m-4 11-2 6-6 1m-21 3-2 5-4 1m-38 20-3-6m12 8 4-7 7-1m-50 17-2 7m-39 .5-2 4M41 84l-2 6m49-20-1-6-5-1"/>
    </g>
    <g fill="#b25137" stroke="#8b442e" stroke-width=".5">
        <circle cx="104.6" cy="34.8" r="2.3"/><circle cx="201" cy="87" r="2.1"/><circle cx="30" cy="72" r="1.8"/>
        <circle cx="246" cy="9" r="1.3"/><circle cx="188" cy="43" r="1.9"/><circle cx="60" cy="91" r="1.2"/>
    </g>
    <g stroke="#8f603e" fill="#fff8eb" stroke-width=".92">
        <path d="M108 45q-5-5-.8-6 3 0 .8 6M249 12q-4-3-1-5 5 1 1 5M71 87q-6 1-4 4 4 2 4-4M202 68q-1-6-4-4-3 4 4 4M43 76q-6-1-4-5 3-1 4 5M147 74q-5 0-4-3 4-2 4 3"/>
        <path d="M216 60q-.4-7 3-6 2-5 5 0 5-.5 3 4 2 4-4 4-4 1-7-2Z"/>
    </g>
    ${plum(102,54,.92,16)}${plum(132,64,1.05,39)}${plum(174,41,.74,-8)}
    ${plum(52,76,.49,67)}${plum(91,58,.51,5)}${plum(221,34,.42,0)}
</svg>`;

const stars=[[22,35,2],[55,54,4],[88,19,3],[94,79,2],[199,21,4],[226,75,3],[256,44,3],[278,68,1],[16,74,1],[172,9,1],[61,83,1],[238,26,1]]
    .map(([x,y,r])=>`<path transform="translate(${x} ${y}) scale(${r/4})" d="M0-7Q0 0 5 0Q0 0 0 7Q0 0-5 0Q0 0 0-7" fill="currentColor"/>`).join('');
const glass=`<svg viewBox="0 0 300 100" aria-hidden="true" color="#e1f4ff">
    ${stars}
    <g transform="rotate(-17 150 50)">
        <g fill="none" stroke="#d7e4ff" opacity=".55">
            <ellipse cx="150" cy="50" rx="112" ry="19"/>
            <ellipse cx="150" cy="50" rx="86" ry="14"/>
        </g>
        <circle cx="150" cy="50" r="42" fill="#b6daff" opacity=".12"/>
        <circle cx="150" cy="50" r="36" fill="#c3d5ff"/>
        <path d="M125 24A36 36 0 1 0 175 76Q138 74 125 24" fill="#91b1ed"/>
        <path d="M144 15Q192 35 161 84A36 36 0 0 0 144 15" fill="#fefaff"/>
        <path d="M60 50A90 14 0 0 0 240 50" fill="none" stroke="#fff6ec" stroke-width="3"/>
        <path d="M35 50A115 19 0 0 0 265 50" fill="none" stroke="#a9bfff"/>
        <circle cx="71" cy="44" r="7" fill="#ecc8ff"/><circle cx="221" cy="65" r="4" fill="#fff0ce"/>
    </g>
</svg>`;
const auto=`<svg viewBox="0 0 300 100" aria-hidden="true">
    ${stars}
    <path fill="none" stroke="currentColor" stroke-dasharray="4 5" d="M10 57Q93 10 77 57T149 58"/>
    <g fill="currentColor" stroke="currentColor" stroke-linejoin="round" stroke-width="1.6">
        <path fill-opacity=".09" d="M99 38L212 12L162 88L145 56Z"/>
        <path fill-opacity=".32" d="M145 56L212 12L154 64L136 81Z"/>
        <path fill-opacity=".09" d="M136 81L158 75L154 64Z"/>
    </g>
</svg>`;
export const themes={
    paper:{name:'花间笺',art:paper},
    mochi:{name:'桃桃粘豆',art:mochi},
    glass:{name:'星海玻璃',art:glass},
    pixel:{name:'像素邮局',art:pixel},
    auto:{name:'跟随酒馆',art:auto},
};
