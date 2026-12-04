#!/usr/bin/env node
// Сетевой доктор: проверяет, видит ли компьютер всё, что нужно IDE mPaaS и npm.
// Запуск: npm run doctor   (или: node scripts/network-doctor.mjs [путь к PRI…-product.json])
// Ничего не меняет в системе и не требует прав администратора: только DNS и пробные запросы к адресам.

import dns from 'node:dns';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TIMEOUT = 6000; // DNS и TCP
const HTTP_TIMEOUT = 12000; // CDN иногда отвечает медленно
const HACKATHON_APP_ID = 'PRI1F9C0D6261734'; // тестовый стенд хакатона (DEV)
const MIRROR_IP = '10.15.123.56'; // стенд mPaaS: он же зеркало CDN IDE внутри сети банка (сертификат самоподписанный)
// Движок симулятора: без этого файла симулятор IDE показывает белый экран.
// Версия — та, что грузит BCCGalaxy 2.9.x (видно в логах IDE). Сменится версия IDE — обновите путь.
const ENGINE = { host: 'gw.alipayobjects.com', path: '/os/lib/alipay/mpaas-appx/1.14.2-beta.4.2/dist/af-appx.min.js', minBytes: 100_000 };
const CDN_HOSTS = ['gw.alipayobjects.com', 'g.alicdn.com', 'edge.antdigital.com', 'ideservice.alipay.com', 'mproxyws.dev.mpaas.bcc.kz'];
const tty = process.stdout.isTTY;
const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const OK = c(32, '✓'), BAD = c(31, '✗'), WARN = c(33, '!'), DIM = (s) => c(90, s), B = (s) => c(1, s);

// Что проверяем. internal — сервис стенда mPaaS внутри сети банка: доступен только через корпоративный VPN.
const TARGETS = [
  { id: 'login', url: 'https://mop-developer.dev.mpaas.bcc.kz/developer/ide/mop/queryIdeUserInfo', what: 'Вход в IDE, список мини-аппов, загрузка версии', internal: true },
  { id: 'uuid', url: 'http://mproxy.dev.mpaas.bcc.kz/switch/uuid', what: 'Вход в IDE (выдача uuid)', internal: true },
  { id: 'build', url: 'http://buildpipe.dev.mpaas.bcc.kz:8100/', what: 'Сборка пакета при Upload Version', internal: true },
  { id: 'cdn1', url: 'https://gw.alipayobjects.com/', what: 'Файлы IDE (CDN)', internal: false },
  { id: 'cdn2', url: 'https://g.alicdn.com/', what: 'Файлы IDE (CDN)', internal: false },
  { id: 'cdn3', url: 'https://edge.antdigital.com/', what: 'Файлы IDE (CDN)', internal: false },
  { id: 'cdn4', url: 'https://ideservice.alipay.com/', what: 'Сервис IDE', internal: false },
  { id: 'npm', url: 'https://registry.npmjs.org/', what: 'npm install', internal: false },
];

// --- конфиг IDE: берём адреса из него, если найдётся ---
function findConfig() {
  const arg = process.argv[2];
  if (arg) return fs.existsSync(arg) ? arg : null;
  const dirs = [process.cwd(), path.join(os.homedir(), 'Downloads')];
  const found = [];
  for (const d of dirs) {
    try {
      for (const f of fs.readdirSync(d)) {
        if (f.startsWith(HACKATHON_APP_ID + '-product') && f.endsWith('.json')) {
          const p = path.join(d, f);
          found.push({ p, t: fs.statSync(p).mtimeMs });
        }
      }
    } catch {}
  }
  found.sort((a, b) => b.t - a.t);
  return found[0]?.p ?? null;
}

function applyConfig(file) {
  const notes = [];
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return [`${BAD} файл не читается как JSON: ${e.message}`]; }
  const need = ['appId', 'login_url', 'polling_url', 'upload_url', 'build_url', 'uuid_url', 'ideUserBindId'];
  const miss = need.filter((k) => !cfg[k]);
  if (cfg.appId && cfg.appId !== HACKATHON_APP_ID) notes.push(`${WARN} appId ${cfg.appId} — это конфиг не стенда хакатона (${HACKATHON_APP_ID}). Нужен файл по ссылке из инструкции.`);
  notes.push(miss.length ? `${BAD} в файле нет полей: ${miss.join(', ')}` : `${OK} все нужные поля на месте, appId ${cfg.appId}`);
  const map = { login: cfg.polling_url, uuid: cfg.uuid_url, build: cfg.build_url && cfg.build_url.replace(/\/?$/, '/') };
  for (const t of TARGETS) if (map[t.id]) t.url = map[t.id];
  return notes;
}

// --- сеть ---
const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), ms))]);

async function lookup(host) {
  try { return { ips: (await withTimeout(dns.promises.lookup(host, { all: true, family: 4 }), TIMEOUT)).map((a) => a.address) }; }
  catch (e) { return { err: e.code || e.message }; }
}
function tcp(ip, port) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const s = net.connect({ host: ip, port });
    const done = (r) => { s.destroy(); resolve(r); };
    s.setTimeout(TIMEOUT, () => done({ ok: false, err: 'timeout' }));
    s.on('connect', () => done({ ok: true, ms: Date.now() - t0 }));
    s.on('error', (e) => done({ ok: false, err: e.code || e.message }));
  });
}
function request(url, ip) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      host: ip, servername: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search, method: 'GET', headers: { Host: u.host, 'User-Agent': 'network-doctor' },
      // Проверка сертификата не отключает защиту: запрос пробный, без данных; итог проверки
      // берём из sock.authorized и показываем в отчёте (корпоративная подмена сертификата видна сразу).
      rejectUnauthorized: false, timeout: HTTP_TIMEOUT, agent: false,
    }, (res) => {
      const sock = res.socket;
      const cert = u.protocol === 'https:' ? (sock.authorized ? 'ok' : String(sock.authorizationError || 'не проверен')) : null;
      res.resume();
      resolve({ ok: true, status: res.statusCode, cert });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, err: 'timeout' }); });
    req.on('error', (e) => resolve({ ok: false, err: e.code || e.message }));
    req.end();
  });
}
// Скачать файл целиком (напрямую по IP или через HTTP-прокси методом CONNECT) и проверить, что он дошёл.
function fetchFile({ host, path: p, ip, proxy }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let settled = false;
    const done = (r) => { if (!settled) { settled = true; resolve({ ms: Date.now() - t0, ...r }); } };
    const timer = setTimeout(() => done({ ok: false, err: 'timeout' }), HTTP_TIMEOUT * 2);
    const get = (createConnection) => {
      const req = https.request({
        host: ip || host, servername: host, port: 443, path: p, method: 'GET',
        headers: { Host: host, 'User-Agent': 'network-doctor' }, rejectUnauthorized: false, agent: false,
        ...(createConnection ? { createConnection } : {}),
      }, (res) => {
        const sock = res.socket;
        const cert = sock.authorized ? 'ok' : String(sock.authorizationError || 'не проверен');
        const expected = Number(res.headers['content-length']) || null;
        let bytes = 0;
        res.on('data', (d) => { bytes += d.length; });
        res.on('end', () => { clearTimeout(timer); done({ ok: res.statusCode === 200 && bytes >= ENGINE.minBytes && (!expected || bytes === expected), status: res.statusCode, bytes, expected, cert }); });
        res.on('error', (e) => { clearTimeout(timer); done({ ok: false, status: res.statusCode, bytes, err: e.code || e.message }); });
      });
      req.on('error', (e) => { clearTimeout(timer); done({ ok: false, err: e.code || e.message }); });
      req.end();
    };
    if (!proxy) return get();
    const c = http.request({ host: proxy.host, port: proxy.port, method: 'CONNECT', path: `${host}:443`, headers: { Host: `${host}:443` } });
    c.on('connect', (res, socket) => {
      if (res.statusCode !== 200) { clearTimeout(timer); socket.destroy(); return done({ ok: false, err: res.statusCode === 407 ? 'прокси требует авторизацию (407)' : `прокси ответил ${res.statusCode}` }); }
      get(() => tls.connect({ socket, servername: host, rejectUnauthorized: false }));
    });
    c.on('error', (e) => { clearTimeout(timer); done({ ok: false, err: `прокси: ${e.code || e.message}` }); });
    c.end();
  });
}
const fileLine = (f) => f.ok
  ? `скачан целиком, ${Math.round(f.bytes / 1024)} КБ за ${(f.ms / 1000).toFixed(1)} с`
  : f.status ? `ответ ${f.status}, пришло ${f.bytes} байт${f.expected ? ` из ${f.expected}` : ''}` : `не скачался (${f.err})`;

// Строки hosts для доменов IDE: что из них переопределено вручную.
function hostsOverrides() {
  const file = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts') : '/etc/hosts';
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const [ip, ...names] = line.replace(/#.*/, '').trim().split(/\s+/);
      if (!ip || !names.length) continue;
      for (const n of names) if (CDN_HOSTS.includes(n.toLowerCase()) || n.toLowerCase().endsWith('.mpaas.bcc.kz')) out[n.toLowerCase()] = ip;
    }
  } catch {}
  return out;
}

// Системный прокси для HTTPS: IDE берёт его при включённом Use System Proxy.
function systemProxy() {
  try {
    if (process.platform === 'darwin') {
      const t = execFileSync('scutil', ['--proxy'], { encoding: 'utf8' });
      const v = (k) => (t.match(new RegExp(`\\b${k} : (\\S+)`)) || [])[1];
      const exceptions = [...(t.match(/ExceptionsList : <array> \{([\s\S]*?)\}/)?.[1] ?? '').matchAll(/\d+ : (\S+)/g)].map((m) => m[1]);
      return {
        https: v('HTTPSEnable') === '1' ? { host: v('HTTPSProxy'), port: Number(v('HTTPSPort') || 80) } : null,
        pac: v('ProxyAutoConfigEnable') === '1' ? v('ProxyAutoConfigURLString') || 'да' : null,
        exceptions,
      };
    }
    if (process.platform === 'win32') {
      const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
      const q = (name) => { try { return (execFileSync('reg', ['query', key, '/v', name], { encoding: 'utf8' }).match(/REG_\w+\s+(.*)/) || [])[1]?.trim(); } catch { return undefined; } };
      const server = q('ProxyServer');
      const one = server && (server.match(/https=([^;]+)/) || [null, server.includes('=') ? null : server])[1];
      const [h, port] = (one || '').replace(/^\w+:\/\//, '').split(':');
      return {
        https: q('ProxyEnable') === '0x1' && h ? { host: h, port: Number(port || 80) } : null,
        pac: q('AutoConfigURL') || null,
        exceptions: (q('ProxyOverride') || '').split(';').filter(Boolean),
      };
    }
  } catch {}
  return { https: null, pac: null, exceptions: [] };
}
const bypassed = (host, exceptions) => exceptions.some((e) => {
  const re = new RegExp('^' + e.trim().toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
  return re.test(host);
});

function routeIface(ip) {
  try {
    if (process.platform === 'darwin') return (execFileSync('route', ['-n', 'get', ip], { encoding: 'utf8' }).match(/interface: (\S+)/) || [])[1];
    if (process.platform === 'linux') return (execFileSync('ip', ['route', 'get', ip], { encoding: 'utf8' }).match(/dev (\S+)/) || [])[1];
  } catch {}
  return null;
}

async function check(t) {
  const u = new URL(t.url);
  const host = u.hostname.toLowerCase();
  const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
  const r = { t, host, port };
  r.sys = await lookup(host);
  const ip = r.sys.ips?.[0];
  if (ip) {
    r.ip = ip;
    r.tcp = await tcp(ip, port);
    if (r.tcp.ok) {
      r.http = await request(t.url, ip);
      if (!r.http.ok) r.http = await request(t.url, ip); // одна повторная попытка: CDN бывает нестабилен
    }
  }
  // Итог по одной строке
  if (!ip) r.state = 'dns';
  else if (t.internal && !isPrivate(ip)) r.state = 'public';
  else if (!r.tcp.ok) r.state = 'port';
  else if (!r.http?.ok) r.state = 'http';
  else r.state = 'ok';
  return r;
}

// --- отчёт ---
async function main() {
  console.log(B('\nСетевой доктор: стенд mPaaS, IDE и npm'));
  console.log(DIM(`${os.platform()} ${os.release()}, Node ${process.version}, ${new Date().toLocaleString('ru-RU')}`));

  const findings = [];
  if (Number(process.versions.node.split('.')[0]) < 18) findings.push(`${BAD} Node.js ${process.version} — нужен 18 или новее.`);

  console.log(B('\nФайл конфигурации IDE'));
  const cfg = findConfig();
  if (cfg) {
    console.log(`  ${cfg}`);
    for (const n of applyConfig(cfg)) console.log('  ' + n);
  } else {
    console.log(`  ${WARN} Файл PRI1F9C0D6261734-product….json не найден ни в папке проекта, ни в «Загрузках» — проверяю адреса по умолчанию.`);
    console.log(DIM('     Можно указать путь: npm run doctor -- /путь/к/PRI1F9C0D6261734-product.json'));
  }

  console.log(B('\nDNS и VPN'));
  const servers = dns.getServers();
  console.log(`  DNS-серверы: ${servers.join(', ') || 'не удалось узнать'}`);
  const hosts = hostsOverrides();
  const hostsList = Object.entries(hosts);
  console.log(hostsList.length
    ? `  В hosts переопределены: ${hostsList.map(([h, ip]) => `${h} → ${ip}`).join(', ')}`
    : DIM('  В hosts домены IDE не переопределены'));
  const proxy = systemProxy();
  if (proxy.https) console.log(`  Системный прокси HTTPS: ${proxy.https.host}:${proxy.https.port}${proxy.exceptions.length ? DIM(`, исключения: ${proxy.exceptions.join(', ')}`) : ''}`);
  if (proxy.pac) console.log(`  Автонастройка прокси (PAC): ${proxy.pac}`);
  if (!proxy.https && !proxy.pac) console.log(DIM('  Системный прокси не настроен'));
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') console.log(DIM('  В окружении задан NODE_TLS_REJECT_UNAUTHORIZED=0 (не нашим скриптом) — отсюда предупреждение Node выше.'));

  const results = await Promise.all(TARGETS.map((t) => check(t)));
  const internalIp = results.find((r) => r.t.internal && r.ip && isPrivate(r.ip))?.ip;
  if (internalIp) {
    const iface = routeIface(internalIp);
    if (iface) console.log(`  Маршрут до стенда ${internalIp}: через ${iface}${/^(utun|ppp|tun|ipsec|gpd)/.test(iface) ? ' (похоже на VPN)' : ''}`);
  }

  console.log(B('\nПроверки'));
  const label = {
    ok: (r) => `${OK} ${r.host}:${r.port} → ${r.ip}, ответ ${r.http.status}${r.tcp.ms != null ? DIM(` (${r.tcp.ms} мс)`) : ''}`,
    dns: (r) => `${BAD} ${r.host} — имя не находится (${r.sys.err})`,
    public: (r) => `${BAD} ${r.host} → ${r.ip} — публичный адрес вместо внутреннего, до стенда не дойти`,
    port: (r) => `${BAD} ${r.host}:${r.port} → ${r.ip} — порт не отвечает (${r.tcp.err})`,
    http: (r) => `${r.t.internal || r.t.id === 'npm' ? BAD : WARN} ${r.host}:${r.port} → ${r.ip} — порт открыт, но запрос не прошёл (${r.http?.err === 'ECONNRESET' ? 'соединение сброшено при установке HTTPS' : r.http?.err})`,
  };
  for (const r of results) {
    console.log('  ' + label[r.state](r));
    console.log(DIM(`     ${r.t.what}`));
    if (r.http?.cert && r.http.cert !== 'ok') {
      console.log(r.ip === MIRROR_IP
        ? DIM(`     сертификат самоподписанный — это зеркало стенда; в IDE нужно Disable SSL Certificate Validation (2.2)`)
        : `     ${WARN} сертификат не проходит проверку: ${r.http.cert}`);
    }
  }

  // --- движок симулятора: качаем настоящий файл, а не корень CDN ---
  console.log(B('\nДвижок симулятора'));
  console.log(DIM(`  ${ENGINE.host}${ENGINE.path}`));
  const engineIp = results.find((r) => r.host === ENGINE.host)?.ip;
  const direct = engineIp ? await fetchFile({ ...ENGINE, ip: engineIp }) : { ok: false, err: 'имя не находится' };
  console.log(`  ${direct.ok ? OK : BAD} напрямую${engineIp ? ` (${engineIp}${engineIp === MIRROR_IP ? ', через hosts — зеркало стенда' : ''})` : ''}: ${fileLine(direct)}`);
  const viaProxy = proxy.https && !bypassed(ENGINE.host, proxy.exceptions);
  let proxied = null;
  if (viaProxy) {
    proxied = await fetchFile({ ...ENGINE, proxy: proxy.https });
    console.log(`  ${proxied.ok ? OK : BAD} через системный прокси ${proxy.https.host}:${proxy.https.port}: ${fileLine(proxied)}`);
  } else if (proxy.https) {
    console.log(DIM(`  ${ENGINE.host} в исключениях системного прокси — IDE ходит напрямую`));
  }
  let mirror = null;
  if (engineIp !== MIRROR_IP && (!direct.ok || (proxied && !proxied.ok))) {
    mirror = await fetchFile({ ...ENGINE, ip: MIRROR_IP });
    console.log(`  ${mirror.ok ? OK : BAD} через зеркало стенда ${MIRROR_IP}: ${fileLine(mirror)}`);
  }
  const hostsFix = `${MIRROR_IP} ${ENGINE.host}`;
  const flush = process.platform === 'win32' ? 'ipconfig /flushdns' : 'sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder';

  // --- диагноз ---
  const internal = results.filter((r) => r.t.internal);
  const external = results.filter((r) => !r.t.internal);
  const badInternal = internal.filter((r) => r.state !== 'ok');
  const noRoute = internal.filter((r) => r.state === 'dns' || r.state === 'public');

  if (noRoute.length === internal.length) {
    findings.push(`${BAD} Стенд mPaaS не виден: внутренние адреса банка не находятся. Подключите корпоративный VPN и запустите проверку снова.`
      + (servers.some(isPrivate) && !servers.some((s) => s.startsWith('10.')) ? ` Сейчас DNS — ${servers[0]}, похоже на домашний роутер: VPN не включён или не раздаёт DNS банка.` : ''));
  } else {
    for (const r of noRoute) findings.push(`${BAD} ${r.host} не находится через DNS банка, хотя другие адреса стенда находятся. Сообщите организаторам.`);
    const closed = badInternal.filter((r) => r.state === 'port' || r.state === 'http');
    for (const r of closed) {
      const impact = r.t.id === 'build' ? 'Вход будет работать, а Upload Version — нет.' : r.t.what + ' работать не будет.';
      findings.push(`${BAD} VPN подключён, но ${r.ip}:${r.port} (${r.host}) закрыт для вашей учётной записи VPN. ${impact} Нужна заявка на доступ к ${r.host}:${r.port}.`);
    }
  }

  if (!direct.ok && mirror?.ok) {
    findings.push(`${BAD} Движок симулятора не скачивается с ${ENGINE.host} — в IDE будет белый экран симулятора. Зеркало стенда его отдаёт: добавьте в hosts строку\n       ${hostsFix}\n     сбросьте DNS-кеш (${flush}) и перезапустите IDE. Нужны права администратора.`);
  } else if (!direct.ok && engineIp === MIRROR_IP) {
    findings.push(`${BAD} В hosts ${ENGINE.host} ведёт на зеркало стенда, но движок симулятора с него не скачивается. Проверьте VPN, или уберите строку из hosts и запустите проверку снова.`);
  } else if (!direct.ok) {
    findings.push(`${BAD} Движок симулятора не скачивается ни с ${ENGINE.host}, ни с зеркала стенда — симулятор IDE будет белым. Проверьте VPN и интернет; не помогло — пришлите вывод организаторам.`);
  }
  if (direct.ok && proxied && !proxied.ok) {
    findings.push(`${BAD} Напрямую движок симулятора скачивается, а через системный прокси — нет (${proxied.err || `ответ ${proxied.status}`}). Если в IDE включён Use System Proxy, симулятор будет белым. Выключите Use System Proxy в IDE (2.2) или добавьте ${ENGINE.host} в исключения системного прокси${mirror?.ok ? `; ещё вариант — строка в hosts: ${hostsFix}` : ''}.`);
  }

  for (const r of external.filter((x) => x.state !== 'ok' && x.host !== ENGINE.host)) {
    findings.push(r.t.id === 'npm'
      ? `${BAD} ${r.host} недоступен — npm install не сработает. Проверьте интернет.`
      : `${WARN} ${r.host} не ответил — это CDN файлов IDE. Если IDE уже открывается и работает, можно не обращать внимания; если IDE не запускается или зависает на загрузке — проверьте интернет и повторите позже.`);
  }

  console.log(B('\nИтог'));
  if (!findings.length) {
    console.log(`  ${OK} Сеть в порядке: стенд mPaaS, движок симулятора, CDN и npm доступны.`);
    console.log(DIM('     IDE пишет «Error get userInfo» при входе — скачайте файл конфигурации заново и добавьте окружение с ним (инструкция, 4.2).'));
    console.log(DIM('     Симулятор белый — проверьте прокси в IDE (2.2): Use System Proxy и Enable Proxy выключены.'));
  } else {
    for (const f of findings) console.log('  ' + f);
    console.log(DIM('\n  Не получается — пришлите организаторам весь этот вывод целиком.'));
  }
  console.log('');
  process.exitCode = findings.some((f) => f.includes('✗')) ? 1 : 0;
}

main().catch((e) => { console.error(e); process.exitCode = 2; });
