// 题头贴纸只使用本地图形，不引用文档中的 ID，缩略图与大图可同时出现。
const sparkle=(x,y,size)=>`<path transform="translate(${x} ${y}) scale(${size})"
    d="M0-10Q1-1 8 0Q1 1 0 10Q-1 1-8 0Q-1-1 0-10Z" fill="#ffdb74" stroke="#d89648" stroke-width="1.5"/>`;
const flower=(x,y,size,color)=>`<g transform="translate(${x} ${y}) scale(${size})">
    <path d="M-3-4C-4-11 5-11 4-4C11-6 12 3 5 3C9 9 0 12 0 5C-4 12-11 6-5 2C-12 1-10-7-3-4Z"
        fill="${color}" stroke="#b57961" stroke-width="1.5"/>
    <circle r="2.7" fill="#ffd16c"/></g>`;
const bunny='M108 40C93 15 108 1 120 15Q125 21 127 30Q137 28 146 30C149 4 167 1 170 15Q172 24 162 38Q177 49 175 68Q174 89 140 89Q99 91 97 69Q95 51 108 40Z';
const bean='M169 71C173 43 208 40 216 64Q225 88 194 88Q165 89 169 71Z';
export const mochi=`<svg viewBox="0 0 300 100" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 62Q40 74 59 50T102 44M206 43Q222 54 248 41T290 47"
        stroke="#eaa4a7" stroke-width="1.8" stroke-dasharray="2 5" fill="none"/>
    ${flower(39,40,.77,'#fffdf9')}${sparkle(76,26,1.08)}${sparkle(23,72,.52)}
    ${sparkle(235,62,1.15)}${sparkle(271,34,.62)}${flower(261,70,.67,'#ffb6c4')}
    <g fill="#f48c9d">
        <path d="M66 73C48 67 59 57 64 64C68 54 78 61 66 73Z"/>
        <path d="M199 33C176 27 188 13 195 22C198 10 213 17 199 33Z"/>
        <circle cx="51" cy="22" r="2.2"/><circle cx="243" cy="26" r="2.4"/>
    </g>
    <ellipse cx="155" cy="88" rx="74" ry="6" fill="#e19c9d" opacity=".28"/>
    <g fill="#fff" stroke="#fff" stroke-width="8">
        <path d="${bunny}"/><path d="${bean}"/>
    </g>
    <g stroke="#754c45" stroke-width="2.6" fill="#fffef9">
        <path d="${bunny}"/>
        <path d="M103 59Q99 84 137 82Q168 82 172 58Q178 86 139 87Q95 89 100 60Z" fill="#ffe4d9" stroke="none"/>
        <path d="M112 36C101 18 112 10 119 32ZM153 32C158 10 170 14 158 35Z" fill="#ffbbc6" stroke="none"/>
        ${flower(160,35,.89,'#ffe494')}
        <g fill="#ffb1bc" stroke="none">
            <ellipse cx="113" cy="59" rx="7.6" ry="4.5"/><ellipse cx="157" cy="59" rx="7.6" ry="4.5"/>
        </g>
        <path d="M111 58l-1 2m5-2-1 2m41-2-1 2m5-2-1 2" stroke="#eb7f8a" stroke-width="1.5"/>
        <g fill="#593631" stroke="none">
            <ellipse cx="121" cy="52" rx="3.6" ry="4.3"/><ellipse cx="149" cy="52" rx="3.6" ry="4.3"/>
            <circle cx="120" cy="50.6" r="1.3" fill="#fff"/><circle cx="148" cy="50.6" r="1.3" fill="#fff"/>
        </g>
        <path d="M130 55q1 5 5 1q4 4 5-1" fill="none" stroke-width="2.1"/>
        <g transform="rotate(-5 136 76)" stroke="#a35c59" stroke-width="1.9">
            <rect x="115" y="63" width="43" height="26" rx="3" fill="#ffadbd"/>
            <path d="M116 87l17-13h6l18 13" fill="#ffd2d4"/>
            <path d="M116 65l18 12q2 2 5 0l18-12" fill="#ffe2e5"/>
            <path d="M137 82C122 74 133 67 137 73C141 66 152 74 137 82Z" fill="#f96280" stroke="none"/>
        </g>
        <path d="M109 70c13-8 20 10 6 10q-6 0-9-4M162 68c-13-7-19 11-5 10q6-1 8-5" stroke-width="2.3"/>
        <path d="${bean}" fill="#ffccd5"/>
        <path d="M171 71Q177 84 193 82Q211 82 215 70Q218 86 193 86Q170 87 171 71" fill="#fea9b8" stroke="none"/>
        <path d="M194 48q-2-12-14-10q1 9 14 10q12-2 13-12q-12-2-13 12Z" fill="#abd995" stroke-width="2"/>
        <path d="M179 58q3-4 9-5" stroke="#fff1ed" stroke-width="3"/>
        <circle cx="184" cy="67" r="2.4" fill="#603838" stroke="none"/>
        <path d="M200 65l-4 2l4 2M188 70q3 5 6 0" fill="none" stroke-width="2.1"/>
        <path d="M179 73h3m19-1h3" stroke="#f38897" stroke-width="4.5"/>
    </g>
</svg>`;

// 像素图以 150 × 50 为画布，每个台阶落在整数网格上。
const cloud=`<path d="M0 11V8H3V5H8V2H11V0H18V2H21V6H25V8H29V11Z" fill="#fff"/>
    <path d="M0 11H29V13H3V12H0ZM14 8H22V10H14Z" fill="#c4e6f6"/>`;
const wing=`<path d="M56 21H51V19H45V16H39V22H41V27H44V31H48V34H56Z" fill="#243857"/>
    <path d="M54 23H50V21H44V18H41V21H43V23H47V25H43V26H46V28H50V30H47V31H50V32H54Z" fill="#fffdf0"/>
    <path d="M50 26H54V32H50V31H47V30H52V28H50Z" fill="#8ecdf8"/>`;
const hill=`<path d="M6 40H13V37H17V34H21V31H25V28H31V30H35V33H38V36H42V39H49V42H6Z" fill="#479d92"/>
    <path d="M16 38H19V35H23V32H27V30H30V33H28V36H24V39H16Z" fill="#a0db88"/>
    <path d="M25 42H31V39H36V36H42V38H47V40H54V38H64V40H76V48H43V46H32V44H25Z" fill="#286674"/>
    <path d="M30 42H34V40H38V38H41V40H46V42H56V40H62V42H76V46H44V44H34V43H30Z" fill="#75bf6c"/>
    <path d="M34 42H39V40H42V42H46V43H34ZM53 44H57V46H53Z" fill="#cae96d"/>
    <path d="M40 37H42V35H44V37H46V39H44V41H42V39H40Z" fill="#fffce5"/>
    <path d="M42 37H44V39H42Z" fill="#ff9846"/>`;
const star=`<path d="M0-5H2V-1H5V1H2V5H0V1H-3V-1H0Z" fill="#ffd14b" stroke="#94512f"/>`;
export const pixel=`<svg viewBox="0 0 300 100" aria-hidden="true" shape-rendering="crispEdges">
    <g transform="scale(2)">
        <g transform="translate(7 11)">${cloud}</g>
        <g transform="translate(142 10) scale(-1 1)">${cloud}</g>
        <g transform="translate(32 2) scale(.65)">${cloud}</g>
        ${hill}<g transform="translate(150 0) scale(-1 1)">${hill}</g>
        <path d="M60 44H90V46H60Z" fill="#398371"/>
        <g transform="translate(111 8)">${star}</g>
        <g transform="translate(9 29) scale(.75)">${star}</g>
        <g transform="translate(53 10) scale(.7)">${star}</g>
        <path d="M136 27h2v2h2v2h-2v2h-2v-2h-2v-2h2ZM25 4h2v4h-2ZM97 4h3v3h-3Z" fill="#fff"/>
        ${wing}<g transform="translate(150 0) scale(-1 1)">${wing}</g>
        <path d="M54 11H56V9H94V11H96V38H94V40H56V38H54Z" fill="#243857"/>
        <path d="M56 11H94V38H56Z" fill="#ffb640"/>
        <path d="M56 11H94V14H90V17H86V20H82V23H78V26H72V23H68V20H64V17H60V14H56Z" fill="#ffed95"/>
        <path d="M58 13H92V14H90V16H60V14H58Z" fill="#fffde0"/>
        <path d="M56 36H60V33H64V30H68V27H82V30H86V33H90V36H94V37H56Z" fill="#ffdb66"/>
        <g fill="#834235">
            <path d="M56 14H60V17H64V20H68V23H72V26H68V25H66V22H62V19H58V16H56ZM94 14H90V17H86V20H82V23H78V26H82V25H84V22H88V19H92V16H94Z"/>
            <path d="M56 34H59V31H63V28H67V30H65V33H61V36H56ZM94 34H91V31H87V28H83V30H85V33H89V36H94Z"/>
        </g>
        <path d="M66 19H68V17H74V19H76V17H82V19H84V26H82V28H80V30H78V32H76V34H74V32H72V30H70V28H68V26H66Z" fill="#253450"/>
        <path d="M68 19H73V21H77V19H82V25H80V27H78V29H76V31H74V29H72V27H70V25H68Z" fill="#d9434b"/>
        <path d="M68 19H73V21H77V19H82V23H80V25H78V27H76V29H74V27H72V25H70V23H68Z" fill="#ff6861"/>
        <path d="M69 20H72V22H69Z" fill="#fff1d6"/>
    </g>
</svg>`;
