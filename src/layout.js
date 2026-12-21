// Page shell: one layout for every view, readable on a phone, installable as an app.

import { html, raw } from './util.js';

const CSS = `
:root{--ink:#14202b;--muted:#5a6772;--line:#d9dee3;--bg:#f6f7f8;--card:#fff;--accent:#1f6feb;--good:#1a7f37;--warn:#9a6700;--bad:#cf222e}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:var(--bg)}
a{color:var(--accent)}header{background:var(--card);border-bottom:1px solid var(--line);padding:10px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
header .brand{font-weight:700;text-decoration:none;color:var(--ink)}header .who{margin-left:auto;color:var(--muted);font-size:14px}
.wrap{display:flex;max-width:1100px;margin:0 auto}nav.side{width:200px;padding:16px 8px;flex:none}nav.side a{display:block;padding:6px 12px;border-radius:6px;text-decoration:none;color:var(--muted)}
nav.side a.on{background:#e7f0fe;color:var(--ink);font-weight:600}main{flex:1;padding:16px;min-width:0}
@media (max-width:720px){.wrap{display:block}nav.side{width:auto;display:flex;overflow-x:auto;padding:8px}nav.side a{white-space:nowrap}}
h1{font-size:22px;margin:4px 0 12px}h2{font-size:18px;margin:24px 0 8px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:12px 0}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px 14px}.card .k{color:var(--muted);font-size:13px}.card .v{font-size:22px;font-weight:700}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:13px;color:var(--muted);font-weight:600}
form.box{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px;display:grid;gap:10px;max-width:560px}
label{display:grid;gap:4px;font-size:14px;color:var(--muted)}input,select,textarea{font:inherit;padding:8px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink)}
.row{display:flex;gap:10px;flex-wrap:wrap}.row>label{flex:1;min-width:140px}
button,.btn{font:inherit;padding:8px 14px;border-radius:6px;border:1px solid var(--accent);background:var(--accent);color:#fff;cursor:pointer;text-decoration:none;display:inline-block}
button.quiet,.btn.quiet{background:#fff;color:var(--accent)}form.inline{display:inline}
.note{background:#fff8e6;border:1px solid #f0d58a;border-radius:8px;padding:10px 12px;margin:12px 0}.err{background:#ffebe9;border-color:#f5b5b0}.ok{background:#e9f7ec;border-color:#a9dcb4}
.muted{color:var(--muted)}.bad{color:var(--bad);font-weight:600}.good{color:var(--good)}.tag{font-size:12px;border:1px solid var(--line);border-radius:10px;padding:1px 8px;color:var(--muted)}
.code{font:700 28px/1.2 ui-monospace,Menlo,monospace;letter-spacing:4px}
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

export function page({ title, person, account, access, active = '', body, flash = '' }) {
  const nav = account ? accountNav(account, access, active) : '';
  return new Response(html`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Erionka</title>
<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#1f6feb">
<style>${raw(CSS)}</style></head><body>
<header><a class="brand" href="/">Erionka</a>${account ? html`<span>${account.name}${account.institution ? html` <span class="muted">· ${account.institution}</span>` : ''}${account.verified ? '' : html` <span class="tag">unverified</span>`}${account.demo ? html` <span class="tag">demo</span>` : ''}</span>` : ''}
<span class="who">${person ? html`${person.name} · <a href="/me">My page</a> · <form class="inline" method="post" action="/logout"><button class="quiet" style="padding:2px 8px">Sign out</button></form>` : html`<a href="/login">Sign in</a>`}</span></header>
<div class="wrap">${nav}<main>${flash ? html`<div class="note ${flash.startsWith('Error') ? 'err' : 'ok'}">${flash}</div>` : ''}${body}</main></div>
<script src="/app.js" defer></script></body></html>`.toString(), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

function accountNav(account, access, active) {
  const base = `/a/${account.slug}`;
  const items = [['', 'Overview'], ['/calendar', 'Calendar'], ['/timetable', 'Timetable'], ['/courses', 'Courses']];
  if (access?.manage) items.push(['/semester', 'Semester dates'], ['/people', 'People']);
  return html`<nav class="side">${items.map(([p, label]) => html`<a href="${base + p}" class="${active === p ? 'on' : ''}">${label}</a>`)}</nav>`;
}
