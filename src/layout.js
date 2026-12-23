// Page shell: one layout for every view, readable on a phone, installable as an app.

import { html, raw, LEVEL_HINTS } from './util.js';
import { PALETTE_CSS } from './palettes.js';

const CSS = `
:root{--ink:#101a2b;--muted:#5b6678;--line:rgba(16,26,43,.1);--bg:#eef1f8;--card:rgba(255,255,255,.78);--solid:#fff;--accent:#3b5bfd;--accent2:#7c3aed;--deep:#2a3fb8;--g1:#7c9bff;--g2:#d9a8ff;--glow:rgba(59,91,253,.35);--good:#0f7a4b;--warn:#9a6700;--bad:#d92d3a;
--shadow:0 1px 0 rgba(255,255,255,.9) inset,0 10px 30px -12px rgba(16,26,43,.25),0 2px 6px -2px rgba(16,26,43,.08);--lift:0 1px 0 rgba(255,255,255,.9) inset,0 24px 50px -18px rgba(40,50,120,.4),0 6px 14px -6px rgba(16,26,43,.15);--r:16px;--rail:#1c2a78;--ease:cubic-bezier(.2,.9,.25,1.1)}
@media (prefers-color-scheme:dark){:root{--ink:#e9ecff;--muted:#9aa3c7;--line:rgba(255,255,255,.1);--bg:#0a0f24;--card:rgba(22,29,62,.72);--solid:#141b3d;--accent:#7c8cff;--accent2:#c084fc;--glow:rgba(124,140,255,.4);--good:#3ddc97;--bad:#ff6b7d;
--shadow:0 1px 0 rgba(255,255,255,.06) inset,0 12px 30px -12px rgba(0,0,0,.6);--lift:0 1px 0 rgba(255,255,255,.08) inset,0 26px 60px -20px rgba(0,0,0,.75),0 0 0 1px rgba(124,140,255,.25)}}
@view-transition{navigation:auto}::view-transition-old(root){animation:.25s ease both vt-out}::view-transition-new(root){animation:.35s var(--ease) both vt-in}
@keyframes vt-out{to{opacity:0;transform:translateY(-8px) scale(.99)}}@keyframes vt-in{from{opacity:0;transform:translateY(12px) scale(.99)}}
*{box-sizing:border-box}html{color-scheme:light dark}body{margin:0;min-height:100vh;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg);overflow-x:hidden}
body::before,body::after{content:"";position:fixed;z-index:-1;inset:-20vmax;pointer-events:none;filter:blur(60px);opacity:.55}
body::before{background:radial-gradient(35vmax 30vmax at 15% 10%,var(--g1),transparent 60%),radial-gradient(30vmax 28vmax at 90% 20%,var(--g2),transparent 60%);animation:drift 26s ease-in-out infinite alternate}
body::after{background:radial-gradient(30vmax 25vmax at 70% 95%,var(--g3,#7ff0e0),transparent 60%),radial-gradient(25vmax 22vmax at 5% 85%,var(--g4,#ffc2e0),transparent 60%);animation:drift 32s ease-in-out infinite alternate-reverse;opacity:.4}
@media (prefers-color-scheme:dark){:root{--g3:#2b3a8f;--g4:#5b2a86}body::before{opacity:.35}body::after{opacity:.25}}
@keyframes drift{to{transform:translate3d(4vmax,-3vmax,0) rotate(8deg) scale(1.08)}}
a{color:var(--accent);text-underline-offset:3px}
header{position:sticky;top:0;z-index:20;display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px 18px;background:var(--card);backdrop-filter:blur(18px) saturate(1.6);-webkit-backdrop-filter:blur(18px) saturate(1.6);border-bottom:1px solid var(--line)}
header .brand{display:inline-flex;align-items:center;gap:9px;font-weight:800;letter-spacing:-.02em;text-decoration:none;color:var(--ink);font-size:18px}
header .brand i{width:28px;height:28px;border-radius:9px;display:grid;place-items:center;font:800 15px/1 system-ui;font-style:normal;color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 6px 16px -4px var(--glow);transform:perspective(200px) rotateX(12deg) rotateY(-14deg);transition:transform .5s var(--ease)}
header .brand:hover i{transform:perspective(200px) rotateX(-10deg) rotateY(200deg)}
header .who{margin-left:auto;color:var(--muted);font-size:14px}
.wrap{display:flex;max-width:1160px;margin:0 auto;gap:8px}
body.wide .wrap{max-width:1640px}
nav.side{--on:#fff;--dim:rgba(255,255,255,.82);position:sticky;top:72px;align-self:start;width:230px;max-height:calc(100vh - 88px);overflow-y:auto;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.3) transparent;margin:16px 0 16px 10px;padding:12px 10px;flex:none;border-radius:20px;background-color:var(--rail);background-image:linear-gradient(165deg,rgba(255,255,255,.1),transparent 45%,rgba(0,0,0,.18));box-shadow:0 1px 0 rgba(255,255,255,.18) inset,0 24px 48px -20px rgba(8,14,45,.6)}
nav.side a,nav.side summary{position:relative;display:flex;align-items:center;gap:11px;min-height:42px;padding:8px 12px;margin:2px 0;border-radius:12px;text-decoration:none;color:var(--dim);font-weight:550;transition:background .2s,color .2s}
nav.side svg{width:19px;height:19px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
nav.side summary{cursor:pointer;list-style:none;user-select:none}nav.side summary::-webkit-details-marker{display:none}
nav.side summary::after{content:"";width:7px;height:7px;margin:0 3px 3px auto;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg);transition:transform .3s var(--ease)}nav.side details[open]>summary::after{transform:translateY(4px) rotate(-135deg)}
nav.side a:hover,nav.side summary:hover{color:var(--on);background:rgba(255,255,255,.12)}nav.side :focus-visible{outline:2px solid #fff;outline-offset:-2px}
nav.side details[open]>summary,nav.side details.here>summary{color:var(--on);font-weight:700}nav.side details[open]{padding-bottom:4px;border-radius:14px;background:rgba(255,255,255,.07)}
nav.side .sub{margin:0 6px 0 21px;padding-left:10px;border-left:1.5px solid rgba(255,255,255,.22)}nav.side .sub a{min-height:36px;padding:6px 12px;font-size:15px}
nav.side details[open] .sub{animation:subin .3s ease both}@keyframes subin{from{opacity:0;transform:translateY(-6px)}}
nav.side a.on{color:#10162f;font-weight:700;background:#fff;box-shadow:0 8px 18px -8px rgba(0,0,0,.55)}
.skip{position:absolute;left:12px;top:-60px;z-index:50;padding:10px 16px;border-radius:0 0 12px 12px;background:var(--solid);color:var(--accent);font-weight:700;box-shadow:var(--lift)}.skip:focus{top:0}main:focus{outline:0}
.team-line{display:flex;flex-wrap:wrap;gap:4px 22px;margin:0 0 12px;font-size:14px}.team-line div{display:flex;gap:6px}.team-line dt{color:var(--muted)}.team-line dd{margin:0;font-weight:600}
main{flex:1;padding:20px 18px 48px;min-width:0}
main>*{animation:enter .6s var(--ease) both}main>*:nth-child(2){animation-delay:.05s}main>*:nth-child(3){animation-delay:.1s}main>*:nth-child(4){animation-delay:.15s}main>*:nth-child(n+5){animation-delay:.2s}
@keyframes enter{from{opacity:0;transform:translateY(16px) rotateX(-8deg);transform-origin:top}}
@media (max-width:720px){.wrap{display:block}nav.side{position:static;width:auto;max-height:none;margin:10px;padding:8px;display:flex;flex-wrap:wrap;gap:4px}nav.side a,nav.side summary{margin:0;padding:8px 11px;gap:8px}nav.side summary::after{margin-left:4px}nav.side details[open]{flex-basis:100%;padding:0 6px 6px}nav.side .sub{display:flex;flex-wrap:wrap;gap:4px;margin:0;padding:4px 0 0;border:0}nav.side .sub a{background:rgba(255,255,255,.1)}nav.side .sub a.on{background:#fff}}
h1{font-size:clamp(24px,3vw,30px);letter-spacing:-.025em;margin:4px 0 14px}h2{font-size:18px;letter-spacing:-.01em;margin:28px 0 10px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin:14px 0;perspective:900px}
.card,[data-tilt]{--rx:0deg;--ry:0deg;--mx:50%;--my:50%;transform:rotateX(var(--rx)) rotateY(var(--ry));transform-style:preserve-3d;transition:transform .45s var(--ease),box-shadow .3s}
.card{position:relative;background:var(--card);backdrop-filter:blur(12px);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;box-shadow:var(--shadow);overflow:hidden}
.card::after{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(220px circle at var(--mx) var(--my),rgba(255,255,255,.35),transparent 60%);opacity:0;transition:opacity .3s}
.card:hover{box-shadow:var(--lift)}.card:hover::after{opacity:1}
.card .k{color:var(--muted);font-size:13px;transform:translateZ(10px)}.card .v{font-size:30px;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums;transform:translateZ(30px)}
table{width:100%;border-collapse:separate;border-spacing:0;background:var(--card);backdrop-filter:blur(12px);border:1px solid var(--line);border-radius:var(--r);overflow:hidden;box-shadow:var(--shadow)}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}tr:last-child>td{border-bottom:0}
th{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:650;background:rgba(127,140,200,.06)}
tr{transition:background .2s}tr:hover>td{background:rgba(59,91,253,.06)}
form.box{background:var(--card);backdrop-filter:blur(12px);border:1px solid var(--line);border-radius:var(--r);padding:18px;display:grid;gap:12px;max-width:560px;box-shadow:var(--shadow)}
label{display:grid;gap:5px;font-size:14px;color:var(--muted)}
input,select,textarea{font:inherit;min-width:0;max-width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--solid);color:var(--ink);transition:border-color .2s,box-shadow .2s,transform .2s}
input:focus,select:focus,textarea:focus{outline:0;border-color:var(--accent);box-shadow:0 0 0 4px var(--glow);transform:translateY(-1px)}
.row{display:flex;gap:10px;flex-wrap:wrap}.row>label{flex:1;min-width:140px}
button,.btn{position:relative;overflow:hidden;font:inherit;font-weight:600;padding:9px 16px;border-radius:12px;border:0;color:#fff;cursor:pointer;text-decoration:none;display:inline-block;vertical-align:middle;margin:2px 0;
background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 4px 0 var(--deep),0 10px 20px -6px var(--glow);transform:translateY(-2px);transition:transform .15s var(--ease),box-shadow .15s}
button:hover,.btn:hover{transform:translateY(-4px);box-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 6px 0 var(--deep),0 16px 26px -8px var(--glow)}
button:active,.btn:active{transform:translateY(2px);box-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 0 0 var(--deep),0 4px 10px -4px var(--glow)}
button.quiet,.btn.quiet{background:var(--solid);color:var(--accent);box-shadow:0 0 0 1px var(--line) inset,0 4px 0 rgba(16,26,43,.12),0 8px 16px -8px rgba(16,26,43,.25)}
button.quiet:hover,.btn.quiet:hover{box-shadow:0 0 0 1px var(--accent) inset,0 6px 0 rgba(16,26,43,.12),0 14px 22px -10px var(--glow)}
button.quiet:active,.btn.quiet:active{box-shadow:0 0 0 1px var(--accent) inset}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.ripple{position:absolute;border-radius:50%;transform:scale(0);background:rgba(255,255,255,.5);animation:ripple .6s ease-out;pointer-events:none}@keyframes ripple{to{transform:scale(4);opacity:0}}
form.inline{display:inline}
.note{background:rgba(255,196,60,.14);border:1px solid rgba(240,180,40,.45);border-radius:14px;padding:12px 14px;margin:14px 0;backdrop-filter:blur(10px)}.err{background:rgba(217,45,58,.1);border-color:rgba(217,45,58,.4)}.ok{background:rgba(20,145,90,.1);border-color:rgba(20,145,90,.4)}
.note a:not(.btn){color:color-mix(in srgb,var(--accent) 75%,var(--ink))}.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.muted{color:var(--muted)}.bad{color:var(--bad);font-weight:600}.good{color:var(--good)}.tag{font-size:12px;border:1px solid var(--line);border-radius:10px;padding:1px 8px;color:var(--muted);background:var(--card)}
.code{font:700 28px/1.2 ui-monospace,Menlo,monospace;letter-spacing:4px}
.reveal{opacity:0;transform:translateY(28px) rotateX(-12deg);transition:opacity .7s var(--ease),transform .7s var(--ease)}.reveal.in{opacity:1;transform:none}
/* landing: 3D hero */
.hero{position:relative;display:grid;grid-template-columns:1.05fr .95fr;gap:24px;align-items:center;min-height:min(78vh,640px);margin:-8px 0 12px}
.hero h1{font-size:clamp(40px,6.5vw,76px);line-height:.98;letter-spacing:-.045em;margin:10px 0 16px}
.hero h1 em{font-style:normal;background:linear-gradient(100deg,var(--accent),var(--accent2) 50%,#ec4899);-webkit-background-clip:text;background-clip:text;color:transparent;background-size:200% auto;animation:shine 6s linear infinite}
@keyframes shine{to{background-position:200% center}}
.hero .lead{font-size:clamp(16px,1.6vw,19px);color:var(--muted);max-width:52ch}
.eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:650;color:var(--accent);background:var(--card);border:1px solid var(--line);border-radius:99px;padding:5px 12px;box-shadow:var(--shadow)}
.nav-guide{margin-left:auto;font-size:14px;font-weight:650;text-decoration:none;color:var(--accent);padding:6px 11px;border-radius:10px;border:1px solid var(--line);background:var(--card);box-shadow:var(--shadow)}.nav-guide:hover{background:var(--solid)}.nav-guide+.theme-link{margin-left:0}
.yo{font-weight:650;color:var(--accent);font-feature-settings:"kern"}
.name-line{margin:-4px 0 18px;color:var(--muted);font-size:15px}
.cta .btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.about{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:28px;align-items:center;margin:34px 0 10px;scroll-margin-top:80px}
.about h2{font-size:clamp(26px,3.4vw,38px);line-height:1.08;letter-spacing:-.03em;margin:12px 0 14px}
.about h2 em{font-style:normal;background:linear-gradient(135deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent}
.about p{color:var(--muted);max-width:62ch}
.why{list-style:none;padding:0;margin:16px 0 0;display:grid;gap:10px}
.why li{position:relative;padding-left:30px;color:var(--muted)}.why li b{color:var(--ink)}
.why li::before{content:"✓";position:absolute;left:0;top:1px;width:21px;height:21px;border-radius:50%;display:grid;place-items:center;font-size:12px;color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2))}
.name-card{position:relative;padding:26px 24px;border-radius:24px;background:radial-gradient(circle at 20% 0%,rgba(255,255,255,.25),transparent 55%),linear-gradient(145deg,var(--accent),var(--accent2));color:#fff;box-shadow:0 10px 0 var(--deep),0 34px 70px -24px var(--glow);
  transform:perspective(900px) rotateX(var(--rx,0deg)) rotateY(var(--ry,-8deg));transition:transform .3s var(--ease)}
.name-card small{font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;opacity:.8}
.name-card .yo.big{color:#fff;font-size:clamp(40px,5vw,56px);line-height:1.15;margin:8px 0 2px;letter-spacing:-.01em;text-shadow:0 4px 18px rgba(0,0,0,.2)}
.about .name-card p{color:#fff}.name-card .gloss-line{margin:0 0 16px;opacity:.95}
.name-card dl{margin:0;display:grid;gap:8px}
.name-card dl div{display:flex;gap:12px;align-items:baseline;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.25)}
.name-card dt{font-size:22px;font-weight:700;min-width:62px}.name-card dd{margin:0;opacity:.95}
.about .name-card .muted{color:rgba(255,255,255,.88);margin:14px 0 0}.name-card .muted .yo{color:#fff}
.guide-band{display:grid!important;grid-template-columns:auto minmax(0,1fr) auto;gap:18px;align-items:center;margin:30px 0 6px;padding:20px 22px!important}
.guide-band h2{margin:0 0 4px}.guide-band p{margin:0;color:var(--muted)}
.gb-ico{width:56px;height:56px;border-radius:16px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 6px 0 var(--deep),0 16px 28px -10px var(--glow)}
.gb-ico svg{width:28px;height:28px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.gb-roles{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:8px!important;font-size:14px;font-weight:600}
.gb-cta{display:flex;flex-direction:column;gap:8px}
@media (max-width:820px){.about{grid-template-columns:1fr}.guide-band{grid-template-columns:1fr}.gb-cta{flex-direction:row;flex-wrap:wrap}}

.eyebrow::before{content:"";width:8px;height:8px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 0 rgba(34,197,94,.6);animation:ping 2s infinite}@keyframes ping{70%{box-shadow:0 0 0 8px rgba(34,197,94,0)}100%{box-shadow:0 0 0 0 rgba(34,197,94,0)}}
.cta{display:flex;gap:10px;flex-wrap:wrap;margin:22px 0 8px}
.scene{position:relative;height:min(62vh,520px);perspective:1100px;cursor:grab;touch-action:pan-y;user-select:none}.scene:active{cursor:grabbing}
.world{--rx:-14deg;--ry:-24deg;position:absolute;inset:0;transform-style:preserve-3d;transform:rotateX(var(--rx)) rotateY(var(--ry))}
.core{position:absolute;left:50%;top:50%;width:120px;height:120px;margin:-60px;border-radius:50%;transform-style:preserve-3d;
background:radial-gradient(circle at 35% 30%,#fff,#a5b4ff 25%,var(--accent) 55%,#2a1a7a);box-shadow:0 0 80px 10px var(--glow),inset -14px -18px 40px rgba(0,0,0,.35);animation:bob 6s ease-in-out infinite}
@keyframes bob{50%{translate:0 -12px}}
.orbit{position:absolute;left:50%;top:50%;width:380px;height:380px;margin:-190px;border-radius:50%;border:1px dashed rgba(124,140,255,.45);transform-style:preserve-3d;transform:rotateX(90deg);animation:orbit 28s linear infinite}
.orbit.o2{width:270px;height:270px;margin:-135px;border-style:solid;border-color:rgba(192,132,252,.35);animation-duration:20s;animation-direction:reverse;transform:rotateX(72deg) rotateY(20deg)}
@keyframes orbit{to{rotate:z 360deg}}
.moon{position:absolute;left:50%;top:0;width:18px;height:18px;margin:-9px;border-radius:50%;background:linear-gradient(135deg,#7ff0e0,var(--accent2));box-shadow:0 0 18px var(--glow)}
.bills{position:absolute;inset:0;perspective:1100px}.core{z-index:1000}
.panel{position:absolute;left:50%;top:50%;width:170px;margin:-58px -85px;padding:14px;border-radius:18px;will-change:transform,opacity;
background:var(--solid);border:1px solid rgba(255,255,255,.55);box-shadow:var(--lift);
animation:hover 5s ease-in-out infinite;animation-delay:var(--d)}
@keyframes hover{50%{translate:0 -10px}}
.panel b{display:flex;align-items:center;gap:8px;font-size:14px}.panel b span{width:26px;height:26px;border-radius:8px;display:grid;place-items:center;color:#fff;font-size:14px;background:var(--c)}
.panel small{display:block;color:var(--muted);font-size:12px;margin-top:6px;line-height:1.35}
.panel .bar{height:6px;border-radius:6px;margin-top:9px;background:rgba(127,140,200,.2);overflow:hidden}.panel .bar i{display:block;height:100%;width:var(--w);background:var(--c);border-radius:6px;animation:fill 2.4s var(--ease) both}
@keyframes fill{from{width:0}}
.scene-hint{position:absolute;bottom:0;left:0;right:0;text-align:center;font-size:12px;color:var(--muted)}
.features{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin:30px 0;perspective:1000px}
.feature{padding:20px}.feature .ico{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;font-size:22px;color:#fff;background:var(--c);box-shadow:0 10px 20px -8px var(--c);transform:translateZ(40px)}
.feature h3{margin:14px 0 6px;font-size:17px;transform:translateZ(24px)}.feature p{margin:0;color:var(--muted);font-size:14px;transform:translateZ(12px)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin:10px 0 26px}
.foot{display:flex;flex-wrap:wrap;gap:8px 18px;justify-content:space-between;border-top:1px solid var(--line);padding-top:16px;margin-top:30px}
@media (max-width:860px){.hero{grid-template-columns:1fr;min-height:0}.scene{height:380px;order:-1;margin-top:-10px}.panel{width:140px;margin:-50px -70px}.orbit{width:300px;height:300px;margin:-150px}}
/* shared bits */
.small{font-size:13px}button.small,.btn.small{padding:4px 10px;font-size:13px;border-radius:9px}.crumbs{margin:0 0 4px;font-size:14px;color:var(--muted)}
form.box.wide{max-width:820px}fieldset{border:0;padding:0;margin:0;min-width:0;display:grid;gap:12px}fieldset[disabled]{opacity:.7}
.check{display:flex!important;gap:8px;align-items:center;color:var(--ink)}
.seg{display:inline-flex;padding:4px;gap:2px;border-radius:12px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);flex-wrap:wrap}
.seg a{padding:6px 14px;border-radius:9px;text-decoration:none;color:var(--muted);font-weight:600;font-size:14px;transition:background .2s,color .2s}
.seg a.on{background:linear-gradient(135deg,var(--accent),var(--accent2));color:#fff;box-shadow:0 6px 14px -6px var(--glow)}
.seg.tabs{margin:0 0 16px}
.tag.ok-tag{color:var(--good);border-color:currentColor}.tag.warn-tag{color:color-mix(in srgb,#b7791f 60%,var(--ink));border-color:currentColor}.tag.bad-tag{color:var(--bad);border-color:currentColor}
details.addev{margin:16px 0}details.addev>summary{list-style:none;cursor:pointer}details.addev>summary::-webkit-details-marker{display:none}details.addev[open]>summary{margin-bottom:12px}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;margin:14px 0}.grid2 h3,.card h3{margin:0 0 10px;font-size:15px}
h3{font-size:16px;margin:22px 0 8px}
/* calendar */
.cal-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin-bottom:10px}.cal-bar h1{margin:0;flex:1 1 220px}.cal-bar .nav{display:flex;gap:6px;flex-wrap:wrap}
.lv a.on{font-weight:700}
.month{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;perspective:1200px}
.month .wd{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);font-weight:650;padding:0 6px}
.cell{position:relative;min-height:104px;display:flex;flex-direction:column;gap:3px;padding:8px;border-radius:14px;text-decoration:none;color:var(--ink);background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);overflow:hidden;transition:transform .35s var(--ease),box-shadow .3s}
.cell:hover{transform:translateY(-3px) rotateX(6deg);box-shadow:var(--lift);z-index:2}
.cell.out{background:transparent;box-shadow:none}.cell.out .n{font-weight:500;color:var(--muted)}.cell .n{font-weight:700;font-size:14px}
.cell.today{outline:2px solid var(--accent);outline-offset:-2px}.cell.today .n{color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2));border-radius:99px;width:26px;height:26px;display:grid;place-items:center;margin:-3px}
.ev{display:inline-block;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;font-weight:600;padding:2px 7px;border-radius:7px;background:rgba(59,91,253,.12);color:color-mix(in srgb,var(--accent) 75%,var(--ink))}
.ev small{font-weight:500;opacity:.8}.ev-key{background:rgba(139,92,246,.15);color:#6426cf}.ev-course{background:rgba(16,185,129,.14);color:#03624a}.ev-closure{background:rgba(239,68,68,.14);color:#b91c1c}
@media (prefers-color-scheme:dark){html:not([data-mode=light]) .ev-key{color:#c4b5fd}html:not([data-mode=light]) .ev-course{color:#6ee7b7}html:not([data-mode=light]) .ev-closure{color:#fca5a5}}html[data-mode=dark] .ev-key{color:#c4b5fd}html[data-mode=dark] .ev-course{color:#6ee7b7}html[data-mode=dark] .ev-closure{color:#fca5a5}
.cell .more{font-size:11px;color:var(--muted)}.cell .cnt{margin-top:auto;font-size:11px;font-weight:650;color:var(--muted)}.cell .cnt::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--accent2);margin-right:5px}
.legend{display:flex;gap:6px;flex-wrap:wrap;margin:14px 0}
.week{display:grid;grid-template-columns:52px repeat(7,minmax(0,1fr));gap:6px;--rowh:24px}
.week .hours-col .head{visibility:hidden}.week .track.hours{border:0;background:none;font-size:11px;color:var(--muted)}.week .track.hours span{position:absolute;right:6px;top:calc(var(--t) * 100%);transform:translateY(-50%)}
.week .col{display:flex;flex-direction:column;gap:4px;min-width:0}.week .head{display:block;text-align:center;padding:6px;border-radius:12px;text-decoration:none;color:var(--muted);font-size:13px;background:var(--card);border:1px solid var(--line)}
.week .head b{display:block;font-size:18px;color:var(--ink)}.week .col.today .head{background:linear-gradient(135deg,var(--accent),var(--accent2));color:#fff}.week .col.today .head b{color:#fff}
.week .alld{height:calc(var(--ad) * 24px);display:flex;flex-direction:column;gap:2px}
.week .track{position:relative;height:calc(var(--rows) * var(--rowh));border-radius:12px;background:repeating-linear-gradient(to bottom,transparent 0 calc(var(--rowh) * 2 - 1px),var(--line) calc(var(--rowh) * 2 - 1px) calc(var(--rowh) * 2));border:1px solid var(--line)}
.week .slot{position:absolute;left:calc(3px + (100% - 6px) * var(--lane) / var(--of));width:calc((100% - 6px) / var(--of) - 2px);top:calc(var(--t) * 100%);height:calc(var(--l) * 100% - 2px)}
.cl{display:flex;flex-direction:column;gap:1px;height:100%;padding:5px 7px;border-radius:10px;text-decoration:none;font-size:12px;line-height:1.3;color:#fff;overflow:hidden;
  background:linear-gradient(145deg,hsl(var(--h) 75% 55%),hsl(calc(var(--h) + 40) 70% 48%));box-shadow:0 8px 16px -8px hsl(var(--h) 70% 40%);transition:transform .3s var(--ease)}
.cl:hover{transform:translateZ(0) scale(1.03)}.cl span{opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dayv .alld{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.agenda{list-style:none;padding:0;margin:0;display:grid;gap:10px}.agenda .cl{font-size:15px;padding:12px 16px;border-radius:14px}.agenda .cl b{font-size:16px}
.upcoming{list-style:none;padding:0;margin:0;display:grid;gap:8px}.upcoming li{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.upcoming .when{min-width:140px;font-weight:600;font-size:14px}
@media (max-width:720px){.month{gap:3px}.cell{min-height:58px;padding:5px;border-radius:10px}.cell .ev{font-size:0;padding:0;width:8px;height:8px;border-radius:50%}.cell .ev small{display:none}.cell .more{display:none}.cell .cnt{font-size:0}.month .wd{padding:0;text-align:center;font-size:10px}
  .week{grid-template-columns:1fr}.week .hours-col{display:none}.week .alld{height:auto}.week .slot{width:auto}.week .track{height:auto;background:none;border:0;display:grid;gap:4px}.week .slot{position:static;height:auto}.week .col .head{text-align:left}}
/* the timetable grid, agenda, rooms and semester views */
.cal-bar h1 small{display:block;font-size:15px;font-weight:600;line-height:1.4;letter-spacing:0}.lv a:not(.on){text-decoration:underline;text-underline-offset:3px}
.tt,.rooms,.sem{overflow-x:auto;border-radius:14px;border:1px solid var(--line);box-shadow:var(--shadow);background:var(--solid);-webkit-overflow-scrolling:touch}
.tt-in{min-width:calc(132px + var(--hours) * 76px)}
.tt-row{display:grid;grid-template-columns:132px 1fr;border-bottom:1px solid var(--line)}.tt-row:last-child{border-bottom:0}
.tt-day{position:sticky;left:0;z-index:3;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:10px 8px;text-align:center;text-decoration:none;color:#fff;background:#0d1020}
.tt-day b{font-size:14px;letter-spacing:.04em;text-transform:uppercase}.tt-day small{font-size:12px;color:#c9cfe2}.tt-day .ev{background:#fff;color:#1b2438}
.tt-row.today .tt-day{background:var(--rail)}.tt-row.today .tt-day b{text-decoration:underline;text-underline-offset:4px}
.tt-hours{display:grid;grid-template-columns:repeat(var(--hours),1fr);border-bottom:6px solid #0d1020}
.tt-hours span{padding:10px 4px;text-align:center;font-size:12px;font-weight:700;color:var(--ink);background:color-mix(in srgb,#f2884b 20%,var(--solid));border-left:1px solid var(--line)}
.tt-track{position:relative;min-height:calc(var(--high) * 84px);background:repeating-linear-gradient(to right,var(--line) 0 1px,transparent 1px calc(100% / var(--hours)))}.tt-track::after{content:"";position:absolute;z-index:1;pointer-events:none;top:0;bottom:0;left:calc(var(--noon) * 100% - 3px);width:6px;background:#0d1020}
.tt-cl{position:absolute;left:calc(var(--t) * 100% + 1px);width:calc(var(--l) * 100% - 2px);top:calc(100% * var(--lane) / var(--of) + 1px);height:calc(100% / var(--of) - 2px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:4px;text-align:center;text-decoration:none;color:var(--ink);line-height:1.25;overflow:hidden;transition:box-shadow .2s}
.tt-cl,.tt-key,.rm{background:color-mix(in srgb,hsl(var(--h) 85% 55%) 32%,var(--solid));color:var(--ink)}
.tt-cl.over{z-index:2}.tt-cl:hover,.tt-cl:focus-visible{box-shadow:inset 0 0 0 2px var(--accent);z-index:2}.tt-cl b{font-size:15px}.tt-cl span{font-size:13px;font-weight:650;max-width:100%;overflow:hidden;text-overflow:ellipsis}.tt-cl small{font-size:11px}
.tt-key{padding:4px 12px;border-radius:8px;font-size:13px;font-weight:650}
.ag{display:grid;gap:18px}.ag-day{display:grid;grid-template-columns:170px 1fr;gap:16px}.ag-day h2{margin:0;font-size:16px}.ag-day h2 a{display:flex;gap:12px;align-items:center;color:var(--ink);text-decoration:none}
.ag-day h2 b{flex:none;width:46px;height:46px;border-radius:14px;display:grid;place-items:center;font-size:20px;background:var(--card);border:1px solid var(--line)}.ag-day.today h2 b{background:linear-gradient(135deg,var(--accent),var(--accent2));color:#fff}
.ag-day h2 small{display:block;font-size:12px;font-weight:500;color:var(--muted)}.ag-ev{margin:0 0 8px;display:flex;gap:6px;flex-wrap:wrap}
.rooms table,.sem table{display:table;margin:0;width:100%;border:0;box-shadow:none;border-radius:0;overflow:visible}.rooms table{min-width:860px}.sem table{min-width:820px}
.rooms tbody th,.sem tbody th{position:sticky;left:0;z-index:2;background:var(--solid);text-transform:none;letter-spacing:0;font-size:14px;color:var(--ink);white-space:nowrap}
.rooms tbody th small,.sem tbody th small{display:block;font-size:12px;font-weight:500;color:var(--muted)}.rooms td{vertical-align:top}.rooms th.today a{color:var(--ink);font-weight:800}
.rm{display:block;padding:6px 9px;border-radius:8px;font-size:13px;text-decoration:none;margin-bottom:4px}
.sem td{padding:3px}.sem .sem-ev{padding:3px 10px}.sem-ev .ev{margin:1px 3px 1px 0}.sem tr.now th{box-shadow:inset 4px 0 0 var(--accent)}
.sd{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:46px;height:42px;border-radius:9px;text-decoration:none;color:var(--ink);line-height:1.15;background:color-mix(in srgb,var(--accent) var(--p),var(--solid));border-bottom:3px solid transparent}
.sd b{font-size:14px}.sd small{font-size:11px;min-height:12px}.sd-key{border-color:#8b5cf6}.sd-event{border-color:var(--accent)}.sd-course{border-color:#10b981}.sd-closure{border-color:#ef4444}.sd.today{outline:2px solid var(--accent);outline-offset:1px}
@media (max-width:720px){.ag-day{grid-template-columns:1fr;gap:8px}.tt-row{grid-template-columns:92px 1fr}.tt-in{min-width:calc(92px + var(--hours) * 76px)}.tt-day b{font-size:11px}}
/* courses, materials, team */
.ticks{display:flex;flex-wrap:wrap;gap:6px}.tick{display:inline-flex!important;gap:6px;align-items:center;padding:6px 10px;border-radius:10px;border:1px solid var(--line);background:var(--solid);color:var(--ink);cursor:pointer;font-size:14px}
.tick:has(input:checked){border-color:var(--accent);box-shadow:0 0 0 3px var(--glow)}fieldset.team legend{font-size:14px;color:var(--muted);margin-bottom:6px}
.team-cards .card b{display:block;margin-top:4px}
.materials{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}.mat-head{display:flex;gap:8px;align-items:flex-start}.mat-head b{flex:1;min-width:0}.mat-head form{margin:0 0 0 auto;flex:none}
.embed{position:relative;aspect-ratio:16/10;border-radius:12px;overflow:hidden;margin:10px 0;background:#000;box-shadow:var(--shadow)}.embed iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.mat .embed{aspect-ratio:16/9}
/* assessments */
.alist{display:grid;gap:10px}.arow{display:flex!important;align-items:center;gap:14px;text-decoration:none;color:var(--ink)}.arow .t{flex:1;min-width:0}.arow .t b{display:block}.arow .t small{color:var(--muted)}
.kind{flex:none;width:96px;text-align:center;font-size:12px;font-weight:700;padding:6px 8px;border-radius:10px;color:#fff}.k-quiz{background:linear-gradient(135deg,#3b5bfd,#6366f1)}.k-ca{background:linear-gradient(135deg,#8b5cf6,#a855f7)}.k-assignment{background:linear-gradient(135deg,#0ea5e9,#10b981)}.k-exam{background:linear-gradient(135deg,#f59e0b,#ef4444)}
.qlist{padding:0;list-style:none;display:grid;gap:10px;counter-reset:q}.q{display:block}.qhead{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.qact{margin-left:auto}.prompt{font-weight:600;margin:8px 0;white-space:pre-wrap}
.opts{margin:0;padding-left:20px}.opts li.key{color:var(--good);font-weight:700}.opts li.key::after{content:" ✓"}
.q.right{border-color:rgba(20,145,90,.5)}.q.wrong{border-color:rgba(217,45,58,.5)}
.quiz{display:grid;gap:12px;max-width:820px}.quiz fieldset.card{display:block;padding:16px}.quiz legend{float:left;width:100%;font-weight:600;margin-bottom:10px;padding:0}.quiz legend+*{clear:both}
.qn{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:50%;margin-right:6px;font-size:13px;color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2))}.req{color:var(--bad)}
.choices{display:grid;gap:6px}.opt{display:flex!important;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--solid);color:var(--ink);cursor:pointer;transition:border-color .2s,transform .2s}
.opt:hover{transform:translateX(3px)}.opt:has(input:checked){border-color:var(--accent);box-shadow:0 0 0 3px var(--glow)}.scale{display:flex;gap:6px;flex-wrap:wrap}.scale .opt{flex:1;justify-content:center;min-width:52px}
.quiz textarea,.quiz input:not([type=radio]):not([type=checkbox]),.quiz select{width:100%}
.timer-pill{position:sticky;top:70px;z-index:5;display:inline-block;margin:0 0 10px;padding:8px 16px;border-radius:99px;font-weight:600;color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 10px 20px -8px var(--glow)}
.timer-pill.low{background:linear-gradient(135deg,#f97316,#ef4444);animation:ping 1s infinite}
.instr{white-space:pre-wrap;margin:10px 0}.result .v small{font-size:16px;color:var(--muted)}
table.marks input{width:100%;min-width:70px}table.marks input.mark{max-width:90px}table.marks details ol{margin:6px 0;padding-left:18px}
/* reports */
.filter{margin:0 0 6px}.filter select{min-width:240px}
.bars{display:grid;gap:7px}.bar-row{display:grid;grid-template-columns:minmax(64px,110px) 1fr 52px;gap:8px;align-items:center;font-size:13px}
.bt{height:12px;border-radius:99px;background:rgba(127,140,200,.15);overflow:hidden}.bt i{display:block;height:100%;width:var(--w);border-radius:99px;background:var(--c);animation:fill 1.2s var(--ease) both}.bv{text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
.meter{display:inline-block;vertical-align:middle;width:60px;height:8px;border-radius:99px;background:linear-gradient(90deg,var(--accent) var(--v),rgba(127,140,200,.2) var(--v))}
.grade{display:inline-grid;place-items:center;min-width:30px;height:30px;border-radius:9px;color:#0b1020;background:#94a3b8}.g-A{background:#10b981}.g-B{background:#22c55e}.g-C{background:#84cc16}.g-D{background:#f59e0b}.g-E{background:#f97316}.g-F{background:#ef4444}
/* attendance */
.att-hero{display:grid;grid-template-columns:auto 1fr;gap:24px;align-items:center;padding:22px}
.ring{position:relative;width:150px;height:150px}.ring svg{width:100%;height:100%;transform:rotate(-90deg)}.ring circle{fill:none;stroke-width:11}.ring .bg{stroke:rgba(127,140,200,.18)}
.ring .fg{stroke:url(#none);stroke:var(--accent);stroke-linecap:round;stroke-dasharray:calc(var(--v) * 1) 100;animation:ringin 1.4s var(--ease) both}.ring .fg.low{stroke:var(--bad)}
@keyframes ringin{from{stroke-dasharray:0 100}}.ring-v{position:absolute;inset:0;display:grid;place-content:center;text-align:center}.ring-v b{font-size:30px}.ring-v small{color:var(--muted);font-size:12px}
@media (max-width:600px){.att-hero{grid-template-columns:1fr;justify-items:center;text-align:center}}
/* staff directory */
.people{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;perspective:1000px}.person{display:flex!important;gap:14px;align-items:flex-start}
.av{flex:none;width:48px;height:48px;border-radius:16px;display:grid;place-items:center;font-weight:800;color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2));transform:translateZ(30px);box-shadow:0 10px 20px -8px var(--glow)}
.contact{margin-top:6px;word-break:break-all}
/* back and home */
.pagenav{display:flex;gap:8px;margin:-6px 0 14px}.pagenav .btn{display:inline-flex;align-items:center;gap:6px}
/* dashboard */
.dash .hello h1{margin:0 0 2px}.dash .hello p{margin:0 0 14px}
.sem-progress{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:13px;color:var(--muted);margin:0 0 18px}
.sem-progress .track{flex:1 1 200px;height:8px;border-radius:99px;background:rgba(127,140,200,.18);overflow:hidden}
.sem-progress .track i{display:block;height:100%;width:var(--v);border-radius:99px;background:linear-gradient(90deg,var(--accent),var(--accent2));animation:fill 1.2s var(--ease) both}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;perspective:1000px;margin-bottom:22px}
.tile{position:relative;display:flex;flex-direction:column;gap:2px;min-height:122px;padding:14px;border-radius:18px;text-decoration:none;color:var(--ink);background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);overflow:hidden;transform-style:preserve-3d;transition:transform .4s var(--ease),box-shadow .3s}
.tile:hover{box-shadow:var(--lift)}.tile:active{transform:scale(.97)}
.tile .ti{width:36px;height:36px;border-radius:12px;display:grid;place-items:center;margin-bottom:6px;color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 8px 16px -8px var(--glow);transform:translateZ(24px)}
.tile .ti svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.tile .tl{font-size:13px;color:var(--muted);font-weight:600}.tile .tv{font-size:26px;line-height:1.1;letter-spacing:-.02em;transform:translateZ(18px)}.tile small{font-size:12px;color:var(--muted)}
.tile.t-warn .ti{background:linear-gradient(135deg,#f59e0b,#f97316)}.tile.t-bad .ti{background:linear-gradient(135deg,#ef4444,#db2777)}.tile.t-bad .tv{color:var(--bad)}
.tile.t-go .ti{background:linear-gradient(135deg,#10b981,#0ea5e9)}.tile.t-go::after{content:"";position:absolute;top:12px;right:12px;width:8px;height:8px;border-radius:50%;background:#10b981;box-shadow:0 0 0 0 rgba(16,185,129,.6);animation:ping 1.6s infinite}
.theme-link{display:grid;place-items:center;width:34px;height:34px;margin-left:auto;border-radius:10px;color:var(--accent);background:var(--solid);box-shadow:0 0 0 1px var(--line) inset;transition:transform .3s var(--ease)}.theme-link:hover{transform:rotate(-20deg) scale(1.08)}
.theme-link svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round}.theme-link circle{fill:currentColor;stroke:none}header .theme-link+.who{margin-left:8px}
.palettes .pal{min-height:150px}.pal .sw{height:44px;border-radius:12px;margin-bottom:8px;box-shadow:0 10px 20px -10px rgba(0,0,0,.4)}.pal .dots{display:flex;gap:5px;margin-bottom:6px}.pal .dots i{width:14px;height:14px;border-radius:50%;box-shadow:0 0 0 2px var(--solid)}
.pal .tl{color:var(--ink);font-size:15px}.pal button{align-self:flex-start;margin-top:auto;font-size:13px;padding:6px 12px}.pal.on{outline:3px solid var(--accent);outline-offset:2px}.pal.on small{margin-top:auto;font-weight:700;color:var(--accent)}
.bgsw{height:64px!important;display:grid;place-items:center;border:1px solid var(--line)}.bgsw i{font:700 14px/1 system-ui;font-style:normal;padding:6px 10px;border-radius:8px;box-shadow:0 4px 12px -4px rgba(0,0,0,.3)}
fieldset.rolepick{border:0;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}fieldset.rolepick legend{font-size:14px;color:var(--muted);margin-bottom:6px}
.rolepick .tick{align-items:flex-start;padding:10px 12px}.rolepick .tick span{display:grid;gap:2px}.rolepick .tick small{color:var(--muted);font-size:12px}
.join-form:not(:has(input[value=student]:checked)) .student-only{display:none}
.tiles.enter-tiles{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}.enter-tiles .tl{font-size:16px;color:var(--ink)}.enter-tiles small{flex:1;margin:4px 0 8px}.enter-tiles .go{font-weight:700;color:var(--accent);font-size:14px}
.export-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:10px 0 12px}.export-bar>span{font-size:13px;font-weight:650;color:var(--muted);margin-right:2px}
.export-bar a::before{content:"";display:inline-block;width:9px;height:11px;margin-right:6px;vertical-align:-1px;border-radius:2px;background:currentColor;opacity:.75;clip-path:polygon(0 0,65% 0,100% 30%,100% 100%,0 100%)}
.export-bar .ex-xlsx{color:color-mix(in srgb,#107c41 60%,var(--ink))}.export-bar .ex-pdf{color:color-mix(in srgb,#c62828 60%,var(--ink))}.export-bar .ex-csv{color:var(--muted)}
.guide .lead{max-width:640px}ol.steps{list-style:none;padding:0;margin:18px 0;display:grid;gap:14px;perspective:1100px;counter-reset:s}
.step{display:flex;gap:16px;align-items:flex-start;padding:16px 18px;animation:stepin .7s var(--ease) both;animation-delay:calc(var(--i) * 70ms)}.step h3{margin:2px 0 4px;font-size:16px}.step p{margin:0;color:var(--muted);font-size:14px;max-width:760px}
@keyframes stepin{from{opacity:0;transform:translateY(24px) rotateX(-28deg)}}
.coin3d{flex:none;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;color:#fff;font-size:18px;background:radial-gradient(circle at 32% 28%,rgba(255,255,255,.55),transparent 40%),linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 5px 0 var(--deep),0 14px 22px -8px var(--glow);transform:translateZ(30px) rotateY(-14deg);transition:transform .6s var(--ease)}
.step:hover .coin3d{transform:translateZ(40px) rotateY(340deg)}
@media (prefers-reduced-motion:reduce){.step{animation:none}.coin3d{transition:none}}
@media (max-width:720px){table{display:block;overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}.seg{max-width:100%;overflow-x:auto;scrollbar-width:none}.seg a{white-space:nowrap}
.filter-bar,.row{flex-wrap:wrap}.cal-bar{flex-wrap:wrap}pre,.bigcode{max-width:100%;overflow-x:auto}}
@media (max-width:520px){.tiles{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.tile{min-height:110px;padding:12px}.tile .tv{font-size:22px}}
.tiles.demo-tiles{grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}.demo-tiles .tile{min-height:170px}.demo-tiles .tl{font-size:15px;color:var(--ink)}.demo-tiles small{flex:1;margin:4px 0 12px}.demo-tiles button{align-self:flex-start;font-size:14px;padding:8px 14px}
@media (max-width:520px){.tiles.demo-tiles,.tiles.enter-tiles{grid-template-columns:1fr}.demo-tiles .tile{min-height:0}}
/* course categories and filters */
.cat{display:inline-grid;place-items:center;min-width:24px;height:24px;padding:0 6px;border-radius:8px;font-weight:800;font-size:12px;color:#fff}.cat-C{background:#3b5bfd}.cat-E{background:#8b5cf6}.cat-O{background:#0ea5e9}
.filters{display:flex;gap:10px;flex-wrap:wrap;margin:6px 0 14px}
/* attendance */
form.take .how,form .how{display:grid;gap:8px;border:0;padding:0;margin:0}.how .opt span{display:flex;flex-direction:column}.how .opt small{color:var(--muted);font-size:13px}
.modcard form.box{max-width:none;background:transparent;box-shadow:none;border:0;padding:0;margin-top:10px;backdrop-filter:none}.modcard form.box button{width:auto;justify-self:start}.modcard .btns{display:flex;gap:8px;flex-wrap:wrap}.reach{margin:6px 0 0;padding-left:18px}.notice.unread{border-left:3px solid var(--accent)}form.arow{display:flex;align-items:center;gap:12px}
.spots{display:grid;gap:10px;max-width:620px}.spot{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}.spot b{display:block;font-size:20px}.spot small{color:var(--muted)}
.codeboard{text-align:center;padding:22px}.bigcode{font:800 clamp(48px,10vw,104px)/1.1 ui-monospace,Menlo,monospace;letter-spacing:.14em;background:linear-gradient(135deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent;margin:8px 0}
.register tr.here td{background:rgba(16,185,129,.07)}.tick-big input{width:22px;height:22px;accent-color:var(--good)}
/* analytics */
.filter-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin:0 0 14px;padding:12px;border-radius:14px;background:var(--card);border:1px solid var(--line)}
.filter-bar label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted);min-width:0}.filter-bar select,.filter-bar input:not([type=checkbox]){min-width:120px;max-width:260px}
.filter-bar label.check{flex-direction:row;align-items:center;padding-bottom:8px}
.kpis{grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}.kpis .v a{color:inherit;text-decoration:none}
.scatter{width:100%;height:auto}.scatter text{font-size:9px;fill:var(--muted)}.scatter .ax{font-size:10px}.scatter .grid{stroke:var(--line)}.scatter .cut{stroke:#ef4444;stroke-dasharray:4 3;opacity:.6}
.scatter circle{fill:var(--accent);opacity:.75;transition:r .2s}.scatter circle.risk{fill:#ef4444}.scatter circle:hover{r:6;opacity:1}
ol.top{margin:0;padding-left:20px;display:grid;gap:8px}ol.top li span.grade{float:right;width:auto;padding:0 8px}
td.warn{color:#b7791f;font-weight:700}th a{color:inherit;text-decoration:none}th a.on{color:var(--accent)}
.lite body::before,.lite body::after{animation:none;filter:blur(40px)}.lite main>*{animation:none}.lite .card::after{display:none}
@media (prefers-reduced-motion:reduce){body::before,body::after,main>*,.core,.orbit,.panel,.hero h1 em,.eyebrow::before{animation:none!important}.reveal{opacity:1;transform:none}.card,[data-tilt]{transition:none}::view-transition-group(*),::view-transition-old(*),::view-transition-new(*){animation:none!important}}
.qr-card{max-width:440px;margin:24px auto;text-align:center;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:28px 22px;box-shadow:0 20px 50px rgba(20,32,43,.12);animation:rise .6s cubic-bezier(.2,1.2,.4,1)}
.qr-card form.box{margin:16px auto 0;text-align:left;border:0;padding:0}.qr-card .pill{display:inline-block;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--accent);background:#e7f0fe;border-radius:99px;padding:3px 12px;margin:0}
.qr-card form>button.quiet{margin:6px 4px 0}button.big,.btn.big{padding:12px 20px;font-size:17px;border-radius:12px;width:100%}
.warn-icon{width:64px;height:64px;margin:0 auto 8px;border-radius:50%;display:grid;place-items:center;font:800 30px/1 system-ui;color:#fff;background:linear-gradient(135deg,#ff9a5a,#cf222e);animation:wobble 1.2s ease-in-out 2}
@keyframes wobble{25%{transform:rotate(-12deg)}75%{transform:rotate(12deg)}}@keyframes rise{from{opacity:0;transform:translateY(24px) scale(.96)}}
.success{position:relative;max-width:440px;margin:16px auto;text-align:center;padding:30px 20px 24px;border-radius:26px;color:#fff;overflow:hidden;
background:radial-gradient(500px 300px at 20% 0%,#2f6bff 0%,transparent 60%),radial-gradient(400px 300px at 100% 100%,#a63bd6 0%,transparent 60%),#0d1440;box-shadow:0 30px 60px rgba(13,20,64,.35);perspective:800px}
.success h1{font-size:26px;margin:18px 0 4px}.success .muted{color:#c3c8f0}.big-course{font-size:40px;font-weight:800;margin:0;letter-spacing:-.02em;background:linear-gradient(90deg,#7cf3ff,#c9b8ff,#ff9ae4);-webkit-background-clip:text;background-clip:text;color:transparent}
.stamp{display:inline-block;margin-top:10px;padding:6px 14px;border-radius:99px;background:rgba(255,255,255,.1);font-size:14px}
.coin{width:132px;height:132px;margin:6px auto 0;position:relative;transform-style:preserve-3d;animation:flip 1.1s cubic-bezier(.2,.9,.3,1.2) both,hover 4s ease-in-out 1.1s infinite}
.coin .face{position:absolute;inset:0;border-radius:50%;backface-visibility:hidden;display:grid;place-items:center}
.coin .front{background:linear-gradient(145deg,#3dffa8,#14b37d);box-shadow:inset 0 -8px 18px rgba(0,0,0,.25),0 0 40px rgba(61,255,168,.55)}
.coin .back{background:linear-gradient(145deg,#8b7bff,#4b3bd6);transform:rotateY(180deg)}
.coin svg{width:70%;height:70%}.coin .c{fill:none;stroke:rgba(255,255,255,.35);stroke-width:2}
.coin .t{fill:none;stroke:#fff;stroke-width:5;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:48;stroke-dashoffset:48;animation:draw .5s ease-out .75s forwards}
@keyframes flip{from{transform:rotateY(-540deg) scale(.3)}to{transform:rotateY(0) scale(1)}}@keyframes hover{50%{transform:translateY(-6px) rotateX(10deg) rotateY(-10deg)}}@keyframes draw{to{stroke-dashoffset:0}}
.burst{position:absolute;left:50%;top:96px;width:0;height:0}.burst i{position:absolute;width:8px;height:8px;border-radius:2px;background:hsl(calc(var(--a) / 1deg * 1),90%,65%);opacity:0;
animation:pop 1.1s cubic-bezier(.1,.8,.3,1) calc(.7s + var(--d)) forwards;transform:rotate(var(--a)) translateY(0)}
@keyframes pop{30%{opacity:1}to{opacity:0;transform:rotate(var(--a)) translateY(-120px) rotate(200deg)}}
@media (prefers-reduced-motion:reduce){.coin,.coin .t,.burst i,.qr-card,.warn-icon{animation:none!important}.coin .t{stroke-dashoffset:0}}`;

// `description` is for search engines and link previews (public pages); `heading` replaces the title there.
export function page({ wide = false, title, person, account, access, active = '', body, flash = '', head = '', scripts = '', description = '', heading = '' }) {
  const nav = account ? accountNav(account, access, active) : '';
  return new Response(html`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${heading || `${title} · Erionka`}</title>${description ? socialTags(heading || `${title} · Erionka`, description) : ''}
<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#3b5bfd">
<style>${raw(CSS)}
${raw(PALETTE_CSS)}</style>${head}</head><body${wide ? raw(' class="wide"') : ''}>
<a class="skip" href="#main">Skip to content</a>
<header><a class="brand" href="/"><i>E</i>Erionka</a>${account ? html`<span>${account.name}${account.institution ? html` <span class="muted">· ${account.institution}</span>` : ''}${account.verified ? '' : html` <span class="tag">unverified</span>`}${account.demo ? html` <a class="tag" href="/demo">demo</a>` : ''}</span>` : ''}
<a class="nav-guide" href="/guide" title="How to use Erionka">Guide</a><a class="theme-link" href="/theme" title="Colour theme" aria-label="Colour theme"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-1-.9-1.4-.9-2.3 0-.9.7-1.6 1.6-1.6H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/></svg></a><span class="who">${person ? html`${person.name} · <a href="/me">My page</a> · <form class="inline" method="post" action="/logout"><button class="quiet" style="padding:2px 8px">Sign out</button></form>` : html`<a href="/login">Sign in</a>`}</span></header>
<div class="wrap">${nav}<main id="main" tabindex="-1">${pagenav(account, person, active, title)}${flash ? html`<div class="note ${flash.startsWith('Error') ? 'err' : 'ok'}">${flash}</div>` : ''}${body}</main></div>
<datalist id="level-hints">${LEVEL_HINTS.map((l) => html`<option value="${l}">`)}</datalist>
<script src="/app.js" defer></script>${scripts}</body></html>`.toString(), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

// What a search result or a shared link shows. index.js puts the site's address before /og.jpg.
const socialTags = (title, description) => html`<meta name="description" content="${description}"><meta property="og:type" content="website"><meta property="og:site_name" content="Erionka"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:image" content="/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Erionka: your department, in one place"><meta name="twitter:card" content="summary_large_image">`;

// Back and Home on every page. Back returns to the previous page when it was on this site (app.js),
// otherwise it goes up to the section. Home is the account dashboard, or My page outside an account.
function pagenav(account, person, active, title) {
  const home = account ? `/a/${account.slug}` : person ? '/me' : '/';
  if (account && active === '' && title === account.name) return '';
  if (!account && ['Welcome', 'My page'].includes(title)) return '';
  const up = account ? `/a/${account.slug}${active}` : home;
  return html`<div class="pagenav"><a class="btn quiet small" href="${up}" data-back>&larr; Back</a><a class="btn quiet small" href="${home}">&#8962; Home</a></div>`;
}

// The menu: tabs that open to show their pages, one at a time (plain <details>, so it works without scripts).
// The tab holding the current page starts open.
const ICONS = {
  demo: 'M5 21V4h11l-2 4 2 4H5', home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10', bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4', teach: 'M3 5h7a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H3zM21 5h-7a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h7z',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a6.5 6.5 0 0 1 3.5 5.5', chart: 'M4 20V10M10 20V4M16 20v-7M21 20H3', building: 'M4 21V5l8-3v19M12 8h8v13M2 21h20M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2',
};
const icon = (k) => raw(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`);

function accountNav(account, access, active) {
  const base = `/a/${account.slug}`;
  const a = access || {};
  const link = ([p, label, ic]) => html`<a href="${p.startsWith('/owner') ? p : base + p}" class="${active === p ? 'on' : ''}" ${active === p ? raw('aria-current="page"') : ''}>${ic ? icon(ic) : ''}${label}</a>`;
  const attendance = a.student && ['/attendance', a.staff ? 'My attendance' : 'Attendance'];
  const transcript = (a.student || a.manage || a.oversight || a.levels?.length) && ['/transcript', a.student && !a.staff ? 'Transcript' : 'Transcripts'];
  const pages = [['/calendar', 'Calendar'], ['/timetable', 'Timetable'], ['/courses', 'Courses'], ['/assessments', 'Assessments']];
  const tabs = a.staff ? [
    ['Teaching', 'teach', pages],
    ['Students', 'people', [(a.manage || a.lecturer) && ['/people', a.manage ? 'People' : 'Join requests'], ['/joiners', 'New in class'], (a.manage || a.lecturer) && ['/phones', 'Phones'], a.manage && ['/import', 'Import']]],
    ['Records', 'chart', [['/reports', 'Reports'], transcript, attendance]],
    ['Department', 'building', [['/staff', 'Staff'], a.setsDates && ['/semester', 'Semester dates'], a.manage && ['/settings', 'Settings'], a.manage && ['/backup', 'Backup'], a.owner && ['/owner?tab=backup', 'Whole-site backup'], a.owner && ['/owner?tab=usage', 'Usage and notices']]],
  ] : [
    ['Learning', 'teach', pages],
    ['My record', 'chart', [attendance, ['/reports', 'My progress'], transcript]],
  ];
  const tab = ([label, ic, items]) => {
    const list = items.filter(Boolean), here = list.some(([p]) => p === active);
    return html`<details name="menu" class="${here ? 'here' : ''}" ${here ? raw('open') : ''}><summary>${icon(ic)}${label}</summary><div class="sub">${list.map(link)}</div></details>`;
  };
  return html`<nav class="side" aria-label="Main menu">${link(['', 'Dashboard', 'home'])}${a.member ? link(['/notifications', 'Notifications', 'bell']) : ''}${tabs.map(tab)}${a.staff ? '' : link(['/staff', 'Staff', 'people'])}${a.demo ? html`<a href="/demo">${icon('demo')}Demo</a>` : ''}</nav>`;
}
