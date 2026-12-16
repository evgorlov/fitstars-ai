// Сервис скиллов FitStars: отдаёт файлы из репозитория evgorlov/fitstars-ai
// и записывает каждое обращение. Личных данных не хранит: только дата, файл и тип клиента.
const { put, list } = require('@vercel/blob');

const RAW = 'https://raw.githubusercontent.com/evgorlov/fitstars-ai/main/';

// Короткие адреса-отметки: тот же файл, но считается отдельно.
const ALIASES = {
  'start/neyro-start/handoff': 'start/HANDOFF.md',
};

// Основные скиллы — для таблицы в статистике.
const CATALOG = {
  'start/neyro-start.md': 'Нейро-старт',
  'start/HANDOFF.md': 'HANDOFF',
  'design/deck.md': 'Презентация',
  'crm/carrot-referee.md': 'Рефери Carrot quest',
};

// Глубина прохождения курса.
const FUNNEL = [
  ['start/neyro-start.md', 'Открыли курс'],
  ['start/neyro-start/step-7.md', 'Дошли до своей задачи (шаг 7)'],
  ['start/neyro-start/step-8.md', 'Дошли до папки (шаг 8)'],
  ['start/neyro-start/handoff', 'Завели папку'],
  ['start/neyro-start/final.md', 'Дошли до финала'],
];

const NOT_PEOPLE = new Set(['preview', 'bot']);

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

async function readHits() {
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
  return rows;
}

function buildStats(rows) {
  const today = mskDay(Date.now());
  const weekAgo = mskDay(Date.now() - 6 * 86400 * 1000);
  const people = rows.filter((r) => !NOT_PEOPLE.has(r.agent));
  const files = {};
  const days = {};
  const agents = {};
  for (const r of rows) agents[r.agent] = (agents[r.agent] || 0) + 1;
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
    excluded: rows.length - people.length,
    skills: Object.entries(CATALOG).map(([key, title]) => ({ key, title, ...(files[key] || { total: 0, week: 0, today: 0 }) })),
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
  out.push(`Всего обращений: ${s.total}. Не учтено превью в мессенджерах и роботов: ${s.excluded}.`, '');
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

function send(res, status, body, type) {
  res.statusCode = status;
  res.setHeader('Content-Type', type || 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(body);
}

module.exports = async (req, res) => {
  const q = req.query || {};
  let path = String(Array.isArray(q.path) ? q.path.join('/') : q.path || '').replace(/^\/+|\/+$/g, '');

  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Только чтение.');
  if (path === 'favicon.ico' || path === 'robots.txt') return send(res, 404, '');

  if (path === 'stats' || path === 'stats.md' || path === 'stats.json') {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return send(res, 200, 'Хранилище счётчика ещё не подключено: обращения пока не записываются.');
    try {
      const s = buildStats(await readHits());
      if (path === 'stats.json') return send(res, 200, JSON.stringify(s, null, 2), 'application/json; charset=utf-8');
      return send(res, 200, statsMarkdown(s));
    } catch (e) {
      console.error('stats failed', String(e && e.message));
      return send(res, 500, 'Не удалось прочитать счётчик.');
    }
  }

  if (path === '') path = 'README.md';
  if (!/^[A-Za-z0-9._\-\/]+$/.test(path) || path.includes('..')) return send(res, 400, 'Неверный адрес.');

  // Картинки и шрифты отдаёт GitHub напрямую, их не считаем.
  if (path.startsWith('assets/')) {
    res.statusCode = 302;
    res.setHeader('Location', RAW + path);
    return res.end();
  }

  let key = path;
  let source = ALIASES[path];
  if (!source) {
    if (!/\.[A-Za-z0-9]+$/.test(path)) path = key = path + '.md';
    source = path;
  }
  if (!/\.(md|html|txt|json)$/.test(source)) return send(res, 404, 'Такого файла нет.');

  let up;
  try {
    up = await fetch(RAW + source, { headers: { 'User-Agent': 'fitstars-skills' } });
  } catch (e) {
    return send(res, 502, 'GitHub не ответил. Попробуй ещё раз через минуту.');
  }
  if (!up.ok) return send(res, up.status === 404 ? 404 : 502, up.status === 404 ? 'Такого файла нет.' : 'GitHub не ответил. Попробуй ещё раз через минуту.');
  const text = await up.text();

  if (req.method === 'GET' && q.nolog === undefined) await logHit(key, agentOf(req.headers['user-agent']));
  return send(res, 200, text);
};
