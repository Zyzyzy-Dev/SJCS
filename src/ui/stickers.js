// 桃桃粘豆的题头与外观小样使用同一份原图。面板通过本地滤镜去除棋盘格。
export const mochi='<img class="gf-dog" src="./guitar-dog.png" width="277" height="281" alt="">';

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
