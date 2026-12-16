// Сервис скиллов FitStars: витрина, раздача файлов из репозитория evgorlov/fitstars-ai
// и счётчик обращений. Личных данных не хранит: только дата, файл и тип клиента.
// Карточки витрины и таблица статистики строятся из catalog.json в корне репозитория.
const { put, list } = require('@vercel/blob');
const fs = require('fs');
const nodePath = require('path');

const RAW = 'https://raw.githubusercontent.com/evgorlov/fitstars-ai/main/';
const ORIGIN = 'https://fitstars-skills.vercel.app';
const LOCAL = process.env.LOCAL_REPO; // для локального просмотра

// Короткие адреса-отметки: тот же файл, но считается отдельно.
const ALIASES = { 'start/neyro-start/handoff': 'start/HANDOFF.md' };

// Глубина прохождения курса.
const FUNNEL = [
  ['start/neyro-start.md', 'Открыли курс'],
  ['start/neyro-start/step-7.md', 'Дошли до своей задачи (шаг 7)'],
  ['start/neyro-start/step-8.md', 'Дошли до папки (шаг 8)'],
  ['start/neyro-start/handoff', 'Завели папку'],
  ['start/neyro-start/final.md', 'Дошли до финала'],
];

const NOT_PEOPLE = new Set(['preview', 'bot']);
const TINTS = { pink: '#FFEEF8', lilac: '#F1EDFB', sky: '#EBF4FC', mint: '#EEF8ED', peach: '#FFF3EB', butter: '#FFF8E0' };
const MIME = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json' };

function agentOf(ua) {
  ua = String(ua || '');
  if (/telegram|whatsapp|vkshare|facebookexternalhit|slackbot|discordbot|twitterbot|linkedinbot|skype|viber/i.test(ua)) return 'preview';
  if (/claude|anthropic/i.test(ua)) return 'claude';
  if (/chatgpt|openai|oai-/i.test(ua)) return 'chatgpt';
  if (/perplexity/i.test(ua)) return 'perplexity';
  if (/gemini|google-extended|googleother/i.test(ua)) return 'gemini';
  if (/yandex/i.test(ua)) return 'yandex';
  if (/bot|crawl|spider|monitor|uptime/i.test(ua)) return 'bot';
  if (/mozilla/i.test(ua)) return 'browser';
  return 'other';
}

function mskDay(ms) {
  return new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

// ---------- файлы репозитория ----------

async function repoFile(path, binary) {
  if (LOCAL) {
    try {
      const b = fs.readFileSync(nodePath.join(LOCAL, path));
      return { ok: true, status: 200, body: binary ? b : b.toString('utf8') };
    } catch (e) {
      return { ok: false, status: 404 };
    }
  }
  let up;
  try {
    up = await fetch(RAW + path, { headers: { 'User-Agent': 'fitstars-skills' } });
  } catch (e) {
    return { ok: false, status: 502 };
  }
  if (!up.ok) return { ok: false, status: up.status === 404 ? 404 : 502 };
  return { ok: true, status: 200, body: binary ? Buffer.from(await up.arrayBuffer()) : await up.text() };
}

let catalogCache = { at: 0, data: null };
async function getCatalog() {
  if (catalogCache.data && Date.now() - catalogCache.at < 60000) return catalogCache.data;
  const f = await repoFile('catalog.json');
  if (f.ok) {
    try {
      const data = JSON.parse(f.body);
      data.skills = (data.skills || []).filter((s) => s && s.id && s.path && s.title);
      catalogCache = { at: Date.now(), data };
      return data;
    } catch (e) {
      console.error('catalog.json не разобран', String(e && e.message));
    }
  }
  return catalogCache.data || { skills: [] };
}

// ---------- счётчик ----------

let blobAccess = 'public';
async function logHit(key, agent) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  const now = Date.now();
  const name = `hits/${mskDay(now)}/${key.replace(/\//g, '~')}/${agent}/${now}-${Math.random().toString(36).slice(2, 8)}`;
  const opts = (access) => ({ access, addRandomSuffix: false, contentType: 'text/plain' });
  try {
    await put(name, '1', opts(blobAccess));
  } catch (e) {
    const other = blobAccess === 'public' ? 'private' : 'public';
    try {
      await put(name, '1', opts(other));
      blobAccess = other;
    } catch (e2) {
      console.error('hit not saved', String(e2 && e2.message));
    }
  }
}

let hitsCache = { at: 0, rows: null };
async function readHits(maxAgeMs) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  if (maxAgeMs && hitsCache.rows && Date.now() - hitsCache.at < maxAgeMs) return hitsCache.rows;
  const rows = [];
  let cursor;
  do {
    const page = await list({ prefix: 'hits/', limit: 1000, cursor });
    for (const b of page.blobs) {
      const p = b.pathname.split('/');
      if (p.length < 5) continue;
      rows.push({ day: p[1], key: p[2].replace(/~/g, '/'), agent: p[3] });
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  hitsCache = { at: Date.now(), rows };
  return rows;
}

function buildStats(rows, catalog) {
  const today = mskDay(Date.now());
  const weekAgo = mskDay(Date.now() - 6 * 86400 * 1000);
  const site = rows.filter((r) => r.key.startsWith('@site/'));
  const fileRows = rows.filter((r) => !r.key.startsWith('@site/'));
  const people = fileRows.filter((r) => !NOT_PEOPLE.has(r.agent));
  const files = {};
  const days = {};
  const agents = {};
  for (const r of fileRows) agents[r.agent] = (agents[r.agent] || 0) + 1;
  for (const r of people) {
    const f = (files[r.key] = files[r.key] || { total: 0, week: 0, today: 0 });
    f.total++;
    if (r.day >= weekAgo) f.week++;
    if (r.day === today) f.today++;
    days[r.day] = (days[r.day] || 0) + 1;
  }
  const start = (files[FUNNEL[0][0]] || {}).total || 0;
  const funnel = FUNNEL.map(([key, label]) => {
    const n = (files[key] || {}).total || 0;
    return { key, label, count: n, share: start ? Math.round((n / start) * 100) : null };
  });
  return {
    updated: new Date().toISOString(),
    timezone: 'Europe/Moscow',
    total: people.length,
    excluded: fileRows.length - people.length,
    showcaseViews: site.length,
    skills: catalog.skills.map((s) => ({ key: s.path, id: s.id, title: s.title, ...(files[s.path] || { total: 0, week: 0, today: 0 }) })),
    funnel,
    files,
    days,
    agents,
  };
}

function statsMarkdown(s) {
  const out = [];
  out.push('# Аналитика скиллов FitStars', '');
  out.push(`Обновлено: ${s.updated.replace('T', ' ').slice(0, 16)} UTC. Дни считаются по Москве.`);
  out.push(`Всего обращений к скиллам: ${s.total}. Не учтено превью в мессенджерах и роботов: ${s.excluded}. Просмотров витрины: ${s.showcaseViews}.`, '');
  out.push('## Запуски по скиллам', '', '| Скилл | Всего | За 7 дней | Сегодня |', '|---|---|---|---|');
  for (const k of s.skills) out.push(`| ${k.title} | ${k.total} | ${k.week} | ${k.today} |`);
  out.push('', '## Глубина прохождения «Нейро-старта»', '', '| Этап | Обращений | Доля от открывших |', '|---|---|---|');
  for (const f of s.funnel) out.push(`| ${f.label} | ${f.count} | ${f.share === null ? '—' : f.share + '%'} |`);
  out.push('', '## По дням', '', '| День | Обращений |', '|---|---|');
  for (const d of Object.keys(s.days).sort().reverse().slice(0, 30)) out.push(`| ${d} | ${s.days[d]} |`);
  out.push('', '## Все файлы', '', '| Файл | Всего | За 7 дней |', '|---|---|---|');
  for (const [k, v] of Object.entries(s.files).sort((a, b) => b[1].total - a[1].total)) out.push(`| ${k} | ${v.total} | ${v.week} |`);
  out.push('', '## Откуда открывали', '', '| Клиент | Обращений |', '|---|---|');
  for (const [k, v] of Object.entries(s.agents).sort((a, b) => b[1] - a[1])) out.push(`| ${k} | ${v} |`);
  out.push('', 'Считаются обращения к файлам, а не люди: повторный запуск считается ещё раз, а кэш на стороне нейросети может скрыть часть обращений. «Завели папку» — это выбор «сейчас» на шаге 8.');
  return out.join('\n');
}

// ---------- витрина ----------

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Короткие слова и числа не остаются в конце строки.
const SHORT = 'а|и|в|к|с|у|о|на|по|из|за|от|до|не|ни|для|без|при|про|под|над|или|чем|что|как';
const nb = (s) =>
  esc(s)
    .replace(new RegExp(`(^|[\\s(«])(${SHORT})\\s+`, 'gi'), '$1$2&nbsp;')
    .replace(new RegExp(`(&nbsp;)(${SHORT})\\s+`, 'gi'), '$1$2&nbsp;')
    .replace(/(\d)\s+(?=[а-яё₽%])/gi, '$1&nbsp;')
    .replace(/\s+—/g, '&nbsp;—');

function plural(n, one, few, many) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}
const launches = (n) => `${n}&nbsp;${plural(n, 'запуск', 'запуска', 'запусков')}`;
const linkOf = (s) => `${ORIGIN}/${s.path}`;
const promptOf = (s) => String(s.prompt || '{link}').replace(/\{link\}/g, linkOf(s));
const iconOf = (s, size) => `/assets/Icons/opt/${size || 256}/${encodeURIComponent(s.icon || 'Star')}_img.webp`;
const tintOf = (s) => TINTS[s.tint] || TINTS.lilac;

const CSS = `
@font-face{font-family:'Gilroy';src:url('/assets/Fonts/Gilroy/Gilroy-Regular.woff2') format('woff2');font-weight:400;font-display:swap}
@font-face{font-family:'Gilroy';src:url('/assets/Fonts/Gilroy/Gilroy-Medium.woff2') format('woff2');font-weight:500;font-display:swap}
@font-face{font-family:'Gilroy';src:url('/assets/Fonts/Gilroy/Gilroy-Semibold.woff2') format('woff2');font-weight:600;font-display:swap}
@font-face{font-family:'Gilroy';src:url('/assets/Fonts/Gilroy/Gilroy-Bold.woff2') format('woff2');font-weight:700 800;font-display:swap}
:root{color-scheme:light;--accent:#EF16B0;--green:#08C408;--green-press:#07AD07;--bg:#FFFFFF;--fg:#181D31;--fg-2:#414657;--fg-3:#7A8096;--fg-4:#A7AAB7;--line:#D3D5DA;--chip:#F3F3F6;--panel:#F7F7F9;
--shadow:0 4px 15px 2px rgba(49,24,31,.06),0 1px 3px 1px rgba(49,24,31,.06);--r-xl:24px;--r-panel:40px;--r-pill:50px;--r-m:12px;
--font:"Gilroy","SF Pro Display","Segoe UI",system-ui,sans-serif;--wrap:1200px}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:400 17px/1.5 var(--font);-webkit-font-smoothing:antialiased}
a{color:inherit}img{display:block;max-width:100%;height:auto}
.wrap{max-width:var(--wrap);margin:0 auto;padding:0 32px}
header.top{display:flex;align-items:center;justify-content:space-between;padding:24px 0}
header.top img{height:28px;width:auto}
header.top a.txt{font-weight:600;font-size:15px;color:var(--fg-3);text-decoration:none}
header.top a.txt:hover{color:var(--fg)}
.eyebrow{font-weight:700;font-size:14px;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin:0 0 16px}
.hero .eyebrow{color:var(--fg-3)}
h1{font-weight:800;font-size:clamp(44px,6.2vw,80px);line-height:1.04;letter-spacing:-.02em;margin:0 0 24px}
h2{font-weight:800;font-size:clamp(32px,3.8vw,50px);line-height:1.1;letter-spacing:-.01em;margin:0 0 32px}
.lead{font-size:20px;line-height:1.5;color:var(--fg-2);margin:0 0 32px;max-width:560px}
.btn{display:inline-flex;align-items:center;justify-content:center;height:58px;padding:0 32px;border:0;border-radius:var(--r-pill);background:var(--green);color:#fff;font:700 17px/1 var(--font);text-decoration:none;cursor:pointer;transition:background .15s}
.btn:hover{background:var(--green-press)}
.hero{display:grid;grid-template-columns:1.15fr .85fr;gap:32px;align-items:center;padding:40px 0 72px}
.hero .cat{width:100%;max-width:420px;margin:0 auto}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:0 0 88px;padding:0;list-style:none;counter-reset:s}
.steps li{counter-increment:s;background:var(--panel);border-radius:var(--r-xl);padding:28px;font-weight:600;font-size:18px;line-height:1.35}
.steps li::before{content:counter(s);display:block;font-weight:800;font-size:15px;color:var(--fg-3);margin-bottom:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:24px;margin:0 0 96px}
.card{display:flex;flex-direction:column;background:#fff;border-radius:var(--r-xl);box-shadow:var(--shadow);text-decoration:none;overflow:hidden;transition:transform .15s}
.card:hover{transform:translateY(-4px)}
.cover{display:flex;align-items:center;justify-content:center;aspect-ratio:16/10}
.cover img{width:44%;max-width:150px}
.card .body{padding:22px 24px 26px;display:flex;flex-direction:column;flex:1}
.meta{font-weight:600;font-size:13px;color:var(--fg-3);margin:0 0 8px;display:flex;gap:8px;flex-wrap:wrap}
.meta .area{color:var(--accent);font-weight:700;text-transform:uppercase;letter-spacing:.06em}
.card h3{font-weight:800;font-size:24px;line-height:1.15;margin:0 0 8px}
.card p{margin:0 0 18px;font-size:15px;line-height:1.45;color:var(--fg-2)}
.card .more{margin-top:auto;font-weight:700;font-size:15px}
footer{border-top:1px solid var(--line);padding:28px 0 48px;color:var(--fg-3);font-size:14px;display:flex;gap:8px 24px;flex-wrap:wrap}
footer a{color:var(--fg-3)}
.back{display:inline-block;margin:8px 0 28px;font-weight:600;font-size:15px;color:var(--fg-3);text-decoration:none}
.detail{display:grid;grid-template-columns:1fr 1fr;gap:56px;align-items:start;padding-bottom:96px}
.detail .cover{border-radius:var(--r-panel);aspect-ratio:1/1;position:sticky;top:24px}
.detail .cover img{width:42%;max-width:none}
.detail h1{font-size:clamp(40px,5vw,64px)}
.detail h2{font-size:24px;margin:40px 0 16px}
.detail p{color:var(--fg-2);margin:0 0 16px}
.detail ol{margin:0;padding:0;list-style:none;counter-reset:d}
.detail ol li{counter-increment:d;position:relative;padding:0 0 12px 44px;font-weight:500}
.detail ol li::before{content:counter(d);position:absolute;left:0;top:-2px;width:30px;height:30px;border-radius:50%;background:var(--chip);font-weight:700;font-size:14px;display:flex;align-items:center;justify-content:center}
.copybox{background:var(--chip);border-radius:var(--r-xl);padding:24px;margin:8px 0 0}
.copybox pre{margin:0 0 20px;font:500 15px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word;color:var(--fg)}
.facts{margin:0;display:grid;grid-template-columns:auto 1fr;gap:10px 20px;font-size:15px}
.facts dt{color:var(--fg-3)}.facts dd{margin:0;font-weight:600}
.txtlink{font-weight:600;font-size:15px;color:var(--fg-3)}
.empty{background:var(--panel);border-radius:var(--r-xl);padding:40px;text-align:center;color:var(--fg-2);margin-bottom:96px}
@media (max-width:860px){.hero{grid-template-columns:1fr;text-align:center;padding:16px 0 56px}.lead{margin-inline:auto}.hero .cat{max-width:260px;order:-1}.steps{grid-template-columns:1fr;margin-bottom:64px}.detail{grid-template-columns:1fr;gap:28px}.detail .cover{position:static;aspect-ratio:16/10}.detail .cover img{width:30%}}
@media (max-width:600px){body{font-size:16px;line-height:1.45}.wrap{padding:0 16px}h1{font-size:min(40px,9vw);line-height:1.08}h2{font-size:28px;line-height:1.12;text-align:center}.lead{font-size:17px}.btn{width:100%}.steps li{text-align:center;padding:22px}.grid{grid-template-columns:1fr;gap:16px;margin-bottom:64px}.detail h1{font-size:36px}.facts{grid-template-columns:1fr;gap:2px 0}.facts dd{margin-bottom:10px}}
`;

const JS = `
document.querySelectorAll('[data-copy]').forEach(function(b){
  b.addEventListener('click',function(){
    var t=b.getAttribute('data-copy'),old=b.textContent;
    function done(){b.textContent='Скопировано';setTimeout(function(){b.textContent=old},2000)}
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(done,fallback)}else{fallback()}
    function fallback(){var a=document.createElement('textarea');a.value=t;document.body.appendChild(a);a.select();try{document.execCommand('copy');done()}catch(e){}a.remove()}
  });
});`;

function page({ title, description, url, image, body, css, js }) {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="noindex">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<link rel="icon" href="/assets/Icons/opt/128/FitStar_Star_circle_img.webp">
<style>${CSS}${css || ''}</style>
</head>
<body>
<div class="wrap">
<header class="top">
  <a href="/"><img src="/assets/Logo/fitstars-logo.svg" alt="FitStars" width="140" height="28"></a>
  <a class="txt" href="/stats">Статистика</a>
</header>
${body}
<footer>
  <span>Скиллы FitStars AI Native</span>
  <a href="/stats">Статистика использования</a>
  <a href="https://github.com/evgorlov/fitstars-ai">Репозиторий</a>
</footer>
</div>
<script>${JS}${js || ''}</script>
</body>
</html>`;
}

function indexHtml(catalog, counts) {
  const cards = catalog.skills
    .map((s) => {
      const n = (counts[s.path] || {}).total || 0;
      return `<a class="card" href="/s/${esc(s.id)}">
  <div class="cover" style="background:${tintOf(s)}"><img src="${iconOf(s)}" alt="" width="256" height="256"></div>
  <div class="body">
    <div class="meta"><span class="area">${esc(s.area || '')}</span>${n ? `<span>${launches(n)}</span>` : ''}</div>
    <h3>${nb(s.title)}</h3>
    <p>${nb(s.tagline || '')}</p>
    <span class="more">Открыть →</span>
  </div>
</a>`;
    })
    .join('\n');
  const body = `
<section class="hero">
  <div>
    <p class="eyebrow">FitStars AI Native</p>
    <h1>Скиллы для&nbsp;работы с&nbsp;нейросетью</h1>
    <p class="lead">${nb('Готовые инструкции для Claude. Скопируй ссылку, вставь в новый чат, и нейросеть работает по правилам FitStars.')}</p>
    <a class="btn" href="#skills">Выбрать скилл</a>
  </div>
  <img class="cat" src="/assets/Cats/named/laptop.png" alt="Кот FitStars с ноутбуком" width="1024" height="1024">
</section>
<ol class="steps">
  <li>${nb('Выбери скилл под свою задачу')}</li>
  <li>${nb('Скопируй ссылку или готовый текст')}</li>
  <li>${nb('Вставь в новый чат Claude')}</li>
</ol>
<section id="skills">
  <h2>Все скиллы</h2>
  ${catalog.skills.length ? `<div class="grid">\n${cards}\n</div>` : '<div class="empty">Каталог сейчас не открылся. Обнови страницу через минуту.</div>'}
</section>`;
  return page({
    title: 'Скиллы FitStars AI Native',
    description: 'Готовые инструкции для Claude: скопируй ссылку, вставь в новый чат, и нейросеть работает по правилам FitStars.',
    url: ORIGIN + '/',
    image: ORIGIN + '/assets/Cats/named/laptop.png',
    body,
  });
}

function skillHtml(s, counts, back) {
  const n = (counts[s.path] || {}).total || 0;
  const prompt = promptOf(s);
  const onlyLink = prompt === linkOf(s);
  const facts = [
    ['Для кого', s.audience],
    ['Что нужно', s.needs],
    ['Владелец', s.owner],
    ['Запусков', n ? String(n) : ''],
  ].filter((f) => f[1]);
  const body = `
<a class="back" href="${back || '/'}">← Все скиллы</a>
<section class="detail">
  <div class="cover" style="background:${tintOf(s)}"><img src="${iconOf(s, 512)}" alt="" width="512" height="512"></div>
  <div>
    <p class="eyebrow">${esc(s.area || '')}</p>
    <h1>${nb(s.title)}</h1>
    <p class="lead">${nb(s.tagline || '')}</p>
    <p>${nb(s.description || '')}</p>
    ${Array.isArray(s.steps) && s.steps.length ? `<h2>Как начать</h2>\n<ol>${s.steps.map((x) => `<li>${nb(x)}</li>`).join('')}</ol>` : ''}
    <div class="copybox">
      <pre>${esc(prompt)}</pre>
      <button class="btn" type="button" data-copy="${esc(prompt)}">${onlyLink ? 'Скопировать ссылку' : 'Скопировать текст'}</button>
    </div>
    <h2>О скилле</h2>
    <dl class="facts">${facts.map((f) => `<dt>${esc(f[0])}</dt><dd>${nb(f[1])}</dd>`).join('')}</dl>
    <p style="margin-top:28px"><a class="txtlink" href="/${esc(s.path)}?nolog=1">Посмотреть файл скилла</a></p>
  </div>
</section>`;
  return page({
    title: `${s.title} · Скиллы FitStars`,
    description: s.tagline || s.description || '',
    url: `${ORIGIN}/s/${s.id}`,
    image: ORIGIN + iconOf(s, 512),
    body,
  });
}


// ---------- витрина, версия 2: единый каталог с полками и поиском ----------

let v2Cache = { at: 0, data: null };
async function getCatalogV2() {
  if (v2Cache.data && Date.now() - v2Cache.at < 60000) return v2Cache.data;
  const [f, own] = await Promise.all([repoFile('catalog-v2.json'), getCatalog()]);
  if (!f.ok) return v2Cache.data || null;
  try {
    const data = JSON.parse(f.body);
    data.skills = (data.skills || [])
      .map((s) => {
        if (!s.ref) return s;
        const o = own.skills.find((x) => x.id === s.ref);
        return o ? { ...o, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== null && v !== undefined)), need: s.need || o.needs } : null;
      })
      .filter((s) => s && s.id && s.title && s.shelf);
    v2Cache = { at: Date.now(), data };
    return data;
  } catch (e) {
    console.error('catalog-v2.json не разобран', String(e && e.message));
    return v2Cache.data || null;
  }
}

const ACCESS = { free: 'Без ключей', key: 'Нужен доступ', code: 'Claude Code', team: 'Для разработки' };
const shelfOf = (cat, s) => cat.shelves.find((x) => x.id === s.shelf) || {};
const iconV2 = (cat, s, size) => `/assets/Icons/opt/${size || 128}/${encodeURIComponent(s.icon || shelfOf(cat, s).icon || 'Star')}_img.webp`;
const tintV2 = (cat, s) => TINTS[s.tint && s.source !== 'own' ? s.tint : shelfOf(cat, s).tint] || TINTS.lilac;
const usesOf = (s, counts) => (s.source === 'own' ? (counts[s.path] || {}).total || 0 : s.dl || 0);

const CSS2 = `
:root{--t-pink:#FFEEF8;--t-lilac:#F1EDFB;--t-sky:#EBF4FC;--t-mint:#EEF8ED;--t-peach:#FFF3EB;--t-butter:#FFF8E0}
.hub-hero{padding:20px 0 8px}
.hub-hero h1{font-size:clamp(36px,5vw,60px);margin-bottom:14px}
.hub-hero .lead{margin-bottom:8px;max-width:640px}
.hub-hero .eyebrow{color:var(--fg-3)}
.bar{position:sticky;top:0;z-index:5;background:#fff;margin:0 -32px;padding:14px 32px 12px;border-bottom:1px solid transparent}
.bar.stuck{border-color:var(--line)}
.search{display:block;width:100%;height:56px;border-radius:var(--r-pill);border:1.5px solid var(--line);padding:0 24px;font:500 17px/1 var(--font);color:var(--fg);background:#fff;outline:none;-webkit-appearance:none}
.search:focus{border-color:var(--fg)}
.search::placeholder{color:var(--fg-4)}
.chips{display:flex;gap:8px;overflow-x:auto;padding-top:12px;scrollbar-width:none}
.chips::-webkit-scrollbar{display:none}
.chip{flex:none;height:38px;padding:0 16px;border-radius:var(--r-pill);background:var(--chip);border:1.5px solid transparent;font:600 14px/1 var(--font);color:var(--fg-2);cursor:pointer;white-space:nowrap}
.chip .n{margin-left:6px;font-weight:500;color:var(--fg-3)}
.chip[aria-pressed="true"]{background:#fff;border-color:var(--fg);color:var(--fg)}
.chip.sep{margin-left:8px;background:var(--t-mint)}
.found{margin:18px 0 0;font-size:14px;color:var(--fg-3)}
.shelf{padding-top:36px}
.shelf h2{font-size:28px;line-height:1.15;margin:0 0 4px;text-align:left}
.shelf .hint{margin:0 0 18px;font-size:15px;color:var(--fg-3)}
.hgrid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px}
.hc{display:flex;flex-direction:column;background:#fff;border-radius:20px;box-shadow:var(--shadow);text-decoration:none;overflow:hidden;transition:transform .15s}
.hc:hover{transform:translateY(-3px)}
.hc .cv{height:84px;display:flex;align-items:center;justify-content:center}
.hc .cv img{width:52px;height:52px}
.hc .b{padding:12px 14px 14px;display:flex;flex-direction:column;gap:6px;flex:1}
.hc h3{font:700 16px/1.2 var(--font);margin:0}
.hc p{margin:0;font-size:13px;line-height:1.35;color:var(--fg-2);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.tags{margin-top:auto;padding-top:6px;display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.tag{font:600 11px/1 var(--font);padding:5px 8px;border-radius:var(--r-pill);white-space:nowrap;color:var(--fg)}
.tag.free{background:var(--t-mint)}.tag.key{background:var(--t-butter)}.tag.code{background:var(--t-lilac)}.tag.team{background:var(--chip);color:var(--fg-2)}
.tag.cnt{padding-inline:0;color:var(--fg-3);font-weight:500}
.none{display:none;margin-top:36px}
.howto{background:var(--panel);border-radius:var(--r-panel);padding:40px;margin:64px 0 72px}
.howto h2{margin-bottom:24px;font-size:32px;text-align:left}
.howto ol{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin:0 0 28px;padding:0;list-style:none}
.howto li b{display:block;font-size:18px;margin-bottom:6px}
.howto li{font-size:15px;line-height:1.45;color:var(--fg-2)}
.detail .tags{margin:0 0 20px}
.detail .tag{font-size:13px;padding:7px 12px}
.detail .mono{font:500 14px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--fg-3);margin:-12px 0 20px}
.detail .desc{font-size:17px;line-height:1.55}
.detail h2{text-align:left}
.say{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.say li{background:var(--chip);border-radius:20px;padding:9px 16px;font-weight:500;font-size:15px;line-height:1.3}
.pre{margin:0 0 14px;padding:14px 18px;border-radius:16px;background:var(--t-butter);font-size:15px;line-height:1.45;color:var(--fg)}
.ways{display:grid;gap:12px}
.way{background:var(--panel);border-radius:var(--r-xl);padding:22px 24px 24px}
.way h3{margin:0 0 4px;font:700 18px/1.25 var(--font)}
.way .sub{margin:0 0 14px;font-size:14px;color:var(--fg-3)}
.way ol{margin-bottom:6px}
.way ol li::before{background:#fff}
.way p.t{margin:0;font-size:15px;line-height:1.5;color:var(--fg-2)}
.cmd{margin:0 0 12px;padding:12px 16px;border-radius:var(--r-m);background:#fff;font:500 14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-x:auto;white-space:nowrap}
.btn.ghost{height:46px;padding:0 22px;background:#fff;color:var(--fg);border:1.5px solid var(--line);font-size:15px}
.btn.ghost:hover{background:#fff;border-color:var(--fg)}
[hidden]{display:none!important}
@media (max-width:1100px){.hgrid{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:860px){.hgrid{grid-template-columns:repeat(3,minmax(0,1fr))}.howto ol{grid-template-columns:1fr}.hub-hero{text-align:left}}
@media (max-width:600px){.bar{margin:0 -16px;padding:10px 16px}.search{height:50px;font-size:16px;padding:0 20px}.hgrid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.hc{border-radius:16px}.hc .cv{height:68px}.hc .cv img{width:44px;height:44px}.hc .b{padding:10px 12px 12px}.hc h3{font-size:15px}.hc p{font-size:12.5px}.shelf{padding-top:28px}.shelf h2{font-size:24px;text-align:left}.howto{padding:24px;border-radius:24px;margin:48px 0}.howto h2{font-size:26px;text-align:left}.hub-hero h1{font-size:34px}}
`;

const JS2 = `
(function(){
  var q=document.getElementById('q'),bar=document.querySelector('.bar'),chips=[].slice.call(document.querySelectorAll('.chip[data-shelf]')),free=document.getElementById('free');
  if(!q)return;
  var cards=[].slice.call(document.querySelectorAll('.hc')),shelves=[].slice.call(document.querySelectorAll('.shelf')),found=document.getElementById('found'),none=document.getElementById('none'),shelf='all',onlyFree=false;
  function apply(){
    var s=q.value.trim().toLowerCase().replace(/ё/g,'е'),n=0;
    cards.forEach(function(c){
      var ok=(shelf==='all'||c.getAttribute('data-shelf')===shelf)&&(!onlyFree||c.getAttribute('data-free')==='1')&&(!s||c.getAttribute('data-s').indexOf(s)>-1);
      c.hidden=!ok;if(ok)n++;
    });
    shelves.forEach(function(x){x.hidden=!x.querySelector('.hc:not([hidden])')});
    none.style.display=n?'none':'block';
    found.textContent=(s||shelf!=='all'||onlyFree)?'Найдено: '+n:'';
  }
  q.addEventListener('input',apply);
  chips.forEach(function(c){c.addEventListener('click',function(){shelf=c.getAttribute('data-shelf');chips.forEach(function(x){x.setAttribute('aria-pressed',x===c?'true':'false')});apply();})});
  free.addEventListener('click',function(){onlyFree=!onlyFree;free.setAttribute('aria-pressed',onlyFree?'true':'false');apply();});
  document.addEventListener('keydown',function(e){if(e.key==='/'&&document.activeElement!==q){e.preventDefault();q.focus();}});
  window.addEventListener('scroll',function(){bar.classList.toggle('stuck',bar.getBoundingClientRect().top<=0)},{passive:true});
})();`;

function tagsHtml(s, n) {
  const t = (s.access || []).map((a) => (ACCESS[a] ? `<span class="tag ${a}">${a === 'free' && s.source === 'own' ? 'Сразу по ссылке' : ACCESS[a]}</span>` : '')).join('');
  const c = n ? `<span class="tag cnt">${s.source === 'own' ? launches(n) : '↓&nbsp;' + n}</span>` : '';
  return t + c;
}

function hubHtml(cat, counts) {
  const sections = cat.shelves
    .map((sh) => {
      const items = cat.skills.filter((s) => s.shelf === sh.id).sort((a, b) => (b.source === 'own') - (a.source === 'own') || usesOf(b, counts) - usesOf(a, counts));
      if (!items.length) return '';
      const cards = items
        .map((s) => {
          const search = [s.title, s.name || s.id, s.tagline, sh.title, s.need || ''].join(' ').toLowerCase().replace(/ё/g, 'е');
          return `<a class="hc" href="/v2/s/${esc(s.id)}" data-shelf="${esc(sh.id)}" data-free="${(s.access || []).includes('free') ? 1 : 0}" data-s="${esc(search)}">
  <div class="cv" style="background:${tintV2(cat, s)}"><img src="${iconV2(cat, s)}" alt="" width="128" height="128" loading="lazy"></div>
  <div class="b"><h3>${nb(s.title)}</h3><p>${nb(s.tagline || '')}</p><div class="tags">${tagsHtml(s, usesOf(s, counts))}</div></div>
</a>`;
        })
        .join('\n');
      return `<section class="shelf" id="${esc(sh.id)}"><h2>${nb(sh.title)}</h2><p class="hint">${nb(sh.hint || '')}</p><div class="hgrid">\n${cards}\n</div></section>`;
    })
    .join('\n');
  const chips = cat.shelves
    .map((sh) => `<button class="chip" type="button" data-shelf="${esc(sh.id)}" aria-pressed="false">${esc(sh.title)}<span class="n">${cat.skills.filter((s) => s.shelf === sh.id).length}</span></button>`)
    .join('');
  const body = `
<section class="hub-hero">
  <p class="eyebrow">FitStars AI Native</p>
  <h1>Скиллхаб FitStars</h1>
  <p class="lead">${nb('Все скиллы команды в одном месте. Найди нужный, посмотри, что для него нужно, и забери.')}</p>
</section>
<div class="bar">
  <input class="search" id="q" type="search" placeholder="Найти скилл: презентация, Jira, цифры…" autocomplete="off" aria-label="Поиск по скиллам">
  <div class="chips"><button class="chip" type="button" data-shelf="all" aria-pressed="true">Все<span class="n">${cat.skills.length}</span></button>${chips}<button class="chip sep" type="button" id="free" aria-pressed="false">Только без ключей</button></div>
</div>
<p class="found" id="found"></p>
${sections}
<div class="empty none" id="none">${nb('Ничего не нашлось. Попробуй другое слово или сбрось фильтры.')}</div>
<section class="howto">
  <h2>Как забрать скилл</h2>
  <ol>
    <li><b>По ссылке</b>${nb('Скиллы с кнопкой «Скопировать» работают сразу: вставь текст в новый чат Claude.')}</li>
    <li><b>Из SkillHub</b>${nb('Включи NetBird, открой SkillHub, скачай архив и загрузи его в Claude.')}</li>
    <li><b>Весь каталог сразу</b>${nb('В SkillHub есть коннектор: Claude сам берёт нужный скилл и получает новые версии.')}</li>
  </ol>
  <a class="btn" href="${esc(cat.skillhub)}">Открыть SkillHub</a>
</section>`;
  return page({
    title: 'Скиллхаб FitStars',
    description: 'Все скиллы команды FitStars для Claude в одном месте: полки, поиск и пометки доступа.',
    url: ORIGIN + '/v2',
    image: ORIGIN + '/assets/Cats/named/laptop.png',
    body,
    css: CSS2,
    js: JS2,
  });
}

function hubSkillHtml(cat, s, counts) {
  if (s.source === 'own') return skillHtml(s, counts, '/v2').replace('</style>', CSS2 + '</style>');
  const sh = shelfOf(cat, s);
  const n = usesOf(s, counts);
  const fromCourse = s.source === 'course';
  const name = s.name || s.id;
  const hubUrl = `${cat.skillhub}/space/${encodeURIComponent(s.ns || 'global')}/${encodeURIComponent(name)}`;
  const cmd = `fsk add @${s.ns || 'global'}/${name}`;
  const facts = [
    ['Полка', sh.title],
    ['Что нужно', s.need],
    ['Где работает', s.where],
    ['Где лежит', fromCourse ? s.note || 'Курс «Бюро раскрытий»' : 'SkillHub'],
    ['Скачиваний', n ? String(n) : ''],
    ['Примечание', fromCourse ? '' : s.note],
  ].filter((f) => f[1]);
  const install = fromCourse
    ? `<p class="pre">${nb('Скилл лежит на странице закрытого курса: нужен вход по FitStars ID.')}</p>
<div class="ways"><div class="way">
  <h3>Из курса «Бюро раскрытий»</h3>
  <p class="sub">${nb(s.note || '')}</p>
  <ol><li>${nb('Открой курс и войди по FitStars ID')}</li><li>${nb('На странице дела скачай архив скилла')}</li><li>${nb('В Claude открой настройки, раздел со скиллами, и загрузи архив как есть, без распаковки')}</li></ol>
  <p style="margin:16px 0 0"><a class="btn" href="${esc(cat.course)}">Открыть курс</a></p>
</div></div>`
    : `<p class="pre">${nb('SkillHub открывается только через NetBird, корпоративный VPN. Включи его перед установкой.')}</p>
<div class="ways">
<div class="way">
  <h3>В приложении Claude</h3>
  <p class="sub">${nb('Подойдёт большинству')}</p>
  <ol><li>${nb('Открой страницу скилла в SkillHub')}</li><li>${nb('Нажми «Скачать»: сохранится архив')}</li><li>${nb('В Claude открой Settings → Capabilities → Skills и загрузи архив как есть, без распаковки')}</li></ol>
  <p style="margin:16px 0 0"><a class="btn" href="${esc(hubUrl)}">Открыть скилл в SkillHub</a></p>
</div>
<div class="way">
  <h3>В Claude Code</h3>
  <p class="sub">${nb('Если работаешь в терминале')}</p>
  <div class="cmd">${esc(cmd)}</div>
  <button class="btn ghost" type="button" data-copy="${esc(cmd)}">Скопировать команду</button>
</div>
<div class="way">
  <h3>Все скиллы сразу</h3>
  <p class="t">${nb('SkillHub можно один раз подключить к Claude коннектором. Тогда ничего скачивать не нужно: Claude сам берёт нужный скилл под задачу и получает новые версии. Как подключить, написано на главной SkillHub.')}</p>
</div>
</div>`;
  const body = `
<a class="back" href="/v2">← Все скиллы</a>
<section class="detail">
  <div class="cover" style="background:${tintV2(cat, s)}"><img src="${iconV2(cat, s, 512)}" alt="" width="512" height="512"></div>
  <div>
    <p class="eyebrow">${esc(sh.title || '')}</p>
    <h1>${nb(s.title)}</h1>
    <p class="mono">${esc(name)}</p>
    <div class="tags">${tagsHtml(s, 0)}</div>
    <p class="lead">${nb(s.tagline || '')}</p>
    ${s.desc ? `<p class="desc">${nb(s.desc)}</p>` : ''}
    ${Array.isArray(s.say) && s.say.length ? `<h2>Что сказать Claude</h2>\n<ul class="say">${s.say.map((x) => `<li>${nb(x)}</li>`).join('')}</ul>` : ''}
    <h2>Как установить</h2>
    ${install}
    <h2>О скилле</h2>
    <dl class="facts">${facts.map((f) => `<dt>${esc(f[0])}</dt><dd>${nb(f[1])}</dd>`).join('')}</dl>
  </div>
</section>`;
  return page({ title: `${s.title} · Скиллхаб FitStars`, description: s.tagline || '', url: `${ORIGIN}/v2/s/${s.id}`, image: ORIGIN + iconV2(cat, s, 512), body, css: CSS2 });
}

function hubText(cat) {
  const out = ['# Скиллхаб FitStars', '', `Каталог скиллов команды FitStars для Claude: ${cat.skills.length} ${plural(cat.skills.length, 'скилл', 'скилла', 'скиллов')}. Снимок от ${cat.snapshot}.`, ''];
  for (const sh of cat.shelves) {
    const items = cat.skills.filter((s) => s.shelf === sh.id);
    if (!items.length) continue;
    out.push(`## ${sh.title}`, '');
    for (const s of items) {
      const acc = (s.access || []).map((a) => ACCESS[a]).filter(Boolean).join(', ');
      const where = s.source === 'own' ? linkOf(s) : s.source === 'course' ? 'курс «Бюро раскрытий»' : 'SkillHub';
      out.push(`- **${s.title}** (${s.name || s.id}): ${s.tagline}${s.desc ? ' ' + s.desc : ''}${acc ? ` Доступ: ${acc}.` : ''}${s.need ? ` Нужно: ${s.need}.` : ''} Где взять: ${where}.`);
    }
    out.push('');
  }
  out.push(`SkillHub: ${cat.skillhub} (нужен NetBird). Скиллы со ссылкой работают сразу: ссылку вставляют в новый чат.`);
  return out.join('\n');
}

// ---------- ответ ----------

function send(res, status, body, type, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', type || 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', cache || 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(body);
}
const HTML = 'text/html; charset=utf-8';

module.exports = async (req, res) => {
  const q = req.query || {};
  let path = String(Array.isArray(q.path) ? q.path.join('/') : q.path || '').replace(/^\/+|\/+$/g, '');
  const agent = agentOf(req.headers['user-agent']);
  // ?view=html и ?view=text — принудительно показать витрину или текст (для проверки).
  const wantsHtml = q.view === 'html' || (q.view !== 'text' && (agent === 'browser' || agent === 'preview'));
  const count = req.method === 'GET' && q.nolog === undefined;

  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Только чтение.');
  if (path === 'favicon.ico' || path === 'robots.txt') return send(res, 404, '');
  if (path !== '' && (!/^[A-Za-z0-9._\-\/]+$/.test(path) || path.includes('..'))) return send(res, 400, 'Неверный адрес.');

  if (path === 'stats' || path === 'stats.md' || path === 'stats.json') {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return send(res, 200, 'Хранилище счётчика ещё не подключено: обращения пока не записываются.');
    try {
      const s = buildStats(await readHits(0), await getCatalog());
      if (path === 'stats.json') return send(res, 200, JSON.stringify(s, null, 2), 'application/json; charset=utf-8');
      return send(res, 200, statsMarkdown(s));
    } catch (e) {
      console.error('stats failed', String(e && e.message));
      return send(res, 500, 'Не удалось прочитать счётчик.');
    }
  }

  // Картинки, шрифты и логотип из библиотеки бренда: отдаём как есть и не считаем.
  if (path.startsWith('assets/')) {
    const ext = (path.match(/\.([A-Za-z0-9]+)$/) || [])[1];
    const type = MIME[String(ext).toLowerCase()];
    if (!type) return send(res, 404, 'Такого файла нет.');
    const f = await repoFile(path, true);
    if (!f.ok) return send(res, f.status, 'Такого файла нет.');
    return send(res, 200, f.body, type, 'public, max-age=86400, s-maxage=604800');
  }


  // Версия 2: единый каталог. Нейросеть получает его текстом.
  const hubPage = path.match(/^v2(?:\/s\/([a-z0-9-]+))?$/);
  if (hubPage) {
    const cat = await getCatalogV2();
    if (!cat) return send(res, 502, 'Каталог сейчас не открылся. Попробуй через минуту.');
    const s = hubPage[1] && cat.skills.find((x) => x.id === hubPage[1]);
    if (hubPage[1] && !s) return send(res, 404, 'Такого скилла нет.');
    if (wantsHtml) {
      let counts = {};
      try {
        counts = buildStats(await readHits(60000), await getCatalog()).files;
      } catch (e) {
        console.error('counts failed', String(e && e.message));
      }
      if (count && agent === 'browser') await logHit(s ? `@site/v2/${s.id}` : '@site/v2', agent);
      return send(res, 200, s ? hubSkillHtml(cat, s, counts) : hubHtml(cat, counts), HTML);
    }
    if (!s) return send(res, 200, hubText(cat));
    if (s.source !== 'own') return send(res, 200, `# ${s.title} (${s.name || s.id})\n\n${s.tagline}\n\n${s.need ? 'Нужно: ' + s.need + '.\n' : ''}Где взять: ${s.source === 'course' ? 'курс «Бюро раскрытий», ' + cat.course : 'SkillHub, ' + cat.skillhub + ' (нужен NetBird)'}.`);
    path = s.path;
  }

  // Витрина. Нейросеть по тем же адресам получает текст: главную инструкцию или сам скилл.
  const skillPage = path.match(/^s\/([a-z0-9-]+)$/);
  if (path === '' || skillPage) {
    const catalog = await getCatalog();
    const skill = skillPage && catalog.skills.find((s) => s.id === skillPage[1]);
    if (skillPage && !skill) return send(res, 404, 'Такого скилла нет.');
    if (wantsHtml) {
      let counts = {};
      try {
        counts = buildStats(await readHits(60000), catalog).files;
      } catch (e) {
        console.error('counts failed', String(e && e.message));
      }
      if (count && agent === 'browser') await logHit(skill ? `@site/${skill.id}` : '@site/index', agent);
      return send(res, 200, skill ? skillHtml(skill, counts) : indexHtml(catalog, counts), HTML);
    }
    path = skill ? skill.path : 'README.md';
  }

  let key = path;
  let source = ALIASES[path];
  if (!source) {
    if (!/\.[A-Za-z0-9]+$/.test(path)) path = key = path + '.md';
    source = path;
  }
  if (!/\.(md|html|txt|json)$/.test(source)) return send(res, 404, 'Такого файла нет.');

  const f = await repoFile(source);
  if (!f.ok) return send(res, f.status, f.status === 404 ? 'Такого файла нет.' : 'GitHub не ответил. Попробуй ещё раз через минуту.');
  if (count) await logHit(key, agent);
  return send(res, 200, f.body);
};
