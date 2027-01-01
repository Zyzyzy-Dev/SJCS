// 题头与外观小样共用的本地矢量图。
import {mochi,pixel} from './stickers.js';

function blossom(x,y,scale) {
    return `<g transform="translate(${x} ${y}) scale(${scale})">
        ${['#f7ada1','#f4b2ae','#f6c0b5','#ef9e99','#f6b5a3'].map((c,i)=>`<path transform="rotate(${72*i})" fill="${c}" d="M0 2C-5-1-11-8-6-11Q-2-14 0-12Q8-15 8-8Q8-4 0 2"/>`).join('')}
        <circle r="4" fill="#c95954"/>
        ${[0,60,120,180,240,300].map(a=>`<circle transform="rotate(${a})" cy="4" r="1.2" fill="#fff5b3"/>`).join('')}
    </g>`;
}
const paper=`<svg viewBox="0 0 300 100" aria-hidden="true">
    <circle cx="100" cy="49" r="36" fill="#efb174" opacity=".36"/>
    <g fill="#8fafa1"><path opacity=".16" d="M1 81Q22 80 44 68L54 69L78 45L87 49L100 44L148 79L183 68L203 71L239 43L261 66L299 79Q160 96 1 81"/>
        <path opacity=".26" d="M1 82L54 76L88 65L110 78L142 62L158 70L172 62L196 77L222 70L248 81Z"/></g>
    <path fill="none" stroke="#a68f60" opacity=".6" stroke-linecap="round" d="M45 47h39m-17-4h22M99 25h42M72 89h53m6 0h10M31 85h78"/>
    <path fill="#665446" d="M2 77Q34 68 67 70Q101 70 132 74Q162 77 194 65Q215 60 228 46Q256 21 296 19Q254 27 230 50L219 61Q249 51 277 62Q248 57 221 64Q180 78 157 79Q125 79 105 75Q48 68 2 77"/>
    <path d="M34 72Q47 65 56 47M185 69Q214 45 213 17M213 29L202 19M238 41Q256 38 277 44M246 35L261 14M82 71Q57 84 41 86" fill="none" stroke="#72614c" stroke-width="1.7"/>
    <g fill="#5d8972">
        <path d="M62 69Q34 64 32 48Q52 54 62 69M214 47Q226 21 241 17Q237 34 214 47M236 58Q260 64 266 81Q243 75 236 58"/>
        <path fill="#91ad84" d="M195 64Q186 51 194 36Q203 53 195 64M251 59Q266 48 282 52Q268 61 251 59M80 72Q94 76 103 86Q87 85 80 72"/>
    </g>
    ${blossom(56,52,.63)}${blossom(41,72,.48)}${blossom(76,69,.82)}
    ${blossom(211,21,.74)}${blossom(229,49,.82)}${blossom(208,57,1.02)}${blossom(266,25,.52)}
    <g fill="#d97672"><circle cx="276" cy="44" r="3.1"/><circle cx="259" cy="15" r="3.5"/><circle cx="26" cy="61" r="3"/>
        <path d="M185 25Q171 29 182 34Q188 32 185 25M18 34Q23 45 26 39Q30 34 18 34M257 84Q269 84 265 88Q261 94 257 84"/></g>
    <path d="M139 62L143 75M154 60L157 74M138 75L147 74M152 75L160 73" fill="none" stroke="#4b473a" stroke-width="1.8"/>
    <path d="M167 50L200 80L184 76L191 85L151 62" fill="#31534e"/>
    <path d="M126 44Q119 55 130 64Q138 73 158 65L174 59Q164 43 151 34Z" fill="#baa57a"/>
    <path d="M125 44Q118 54 127 62Q136 73 155 63Q133 57 143 42" fill="#fffef3"/>
    <path d="M118 40C121 17 151 18 153 41L133 51L124 46Z" fill="#234a45"/>
    <path d="M126 43Q136 30 146 40Q143 54 126 43" fill="#fffdf2"/>
    <path d="M141 47Q155 32 169 50L184 68Q162 66 146 56Z" fill="#648c76"/>
    <path d="M145 50Q163 59 169 51L184 68Q161 65 145 50" fill="#254a48"/>
    <path d="M152 49L172 60M163 59L178 65" stroke="#fbebce" stroke-width="1.4"/>
    <circle cx="126" cy="36" r="3.2" fill="#102423" stroke="#eee2b9"/>
    <circle cx="125" cy="35" r=".95" fill="white"/>
    <path d="M119 37L108 41L121 43Z" fill="#814f34"/>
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
