// Локальный просмотр витрины: LOCAL_REPO=../.. node dev.js
const http = require('http');
const handler = require('./api/index.js');
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  req.query = Object.fromEntries(u.searchParams);
  req.query.path = u.pathname.slice(1);
  handler(req, res).catch((e) => { console.error(e); res.statusCode = 500; res.end('err'); });
}).listen(4123, () => console.log('http://localhost:4123'));
