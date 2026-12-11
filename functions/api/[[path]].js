const initial = [{ id: 'att-1', name: 'Atendimento Geral', phone: '5511949283716', active: true }];
const DEFAULT_ADMIN_HASH = '84f691457513aaee9eecb3ea5677f28f194e469b5ad7d5374008b6477c361466';
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...headers, ...extra } });
const hash = async (value) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');

const memoryStore = {
  attendants: initial.map(a => ({ ...a })),
  version: 1,
  updatedAt: new Date().toISOString(),
  rotation: 0,
  routeEvents: [],
};

async function signStatelessToken(expires) {
  const payload = String(expires);
  const sig = await hash(`${DEFAULT_ADMIN_HASH}:${payload}`);
  return `${payload}.${sig}`;
}

async function verifyStatelessToken(token, now) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expires = Number(payload);
  if (!Number.isFinite(expires) || expires <= now) return false;
  const expectedSig = await hash(`${DEFAULT_ADMIN_HASH}:${payload}`);
  return sig === expectedSig;
}

function getBrtDay(ms = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ms));
}

function shiftDay(dayStr, deltaDays) {
  const [y, m, d] = dayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function resolveDateRange(url, now = Date.now()) {
  const today = getBrtDay(now);
  const rawPeriod = url.searchParams.get('period') || 'today';
  const validPeriods = new Set(['today', 'yesterday', '7d', '15d', '30d', 'custom']);
  const period = validPeriods.has(rawPeriod) ? rawPeriod : 'today';

  if (period === 'yesterday') {
    const y = shiftDay(today, -1);
    return { period, from: y, to: y };
  }
  if (period === '7d') return { period, from: shiftDay(today, -6), to: today };
  if (period === '15d') return { period, from: shiftDay(today, -14), to: today };
  if (period === '30d') return { period, from: shiftDay(today, -29), to: today };
  if (period === 'custom') {
    const dayRegex = /^\d{4}-\d{2}-\d{2}$/;
    const rawFrom = url.searchParams.get('from') || '';
    const rawTo = url.searchParams.get('to') || '';
    if (dayRegex.test(rawFrom) && dayRegex.test(rawTo)) {
      return rawFrom <= rawTo ? { period, from: rawFrom, to: rawTo } : { period, from: rawTo, to: rawFrom };
    }
    if (dayRegex.test(rawFrom)) return { period, from: rawFrom, to: rawFrom };
    if (dayRegex.test(rawTo)) return { period, from: rawTo, to: rawTo };
  }
  return { period: 'today', from: today, to: today };
}

function isSameHostOrigin(request, url) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false;
  }
}

function extractSessionCookie(request) {
  return request.headers.get('Cookie')?.match(/(?:^|;\s*)atendimento_session=([^;\s]+)(?:;|$)/)?.[1] || '';
}

function extractBearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

async function checkPassword(provided, env) {
  const trimmed = typeof provided === 'string' ? provided.trim() : '';
  if (!trimmed) return false;
  const providedHash = await hash(trimmed);
  if (providedHash === DEFAULT_ADMIN_HASH) return true;
  if (env.ADMIN_PASSWORD && providedHash === await hash(env.ADMIN_PASSWORD)) return true;
  return false;
}

function computeMemoryStats(range) {
  const knownIds = new Set(memoryStore.attendants.map(a => a.id));
  const byAttendant = {};
  const lastRoutedAtByAttendant = {};
  const unlistedMap = new Map();
  let totalRouted = 0;

  for (const ev of memoryStore.routeEvents) {
    if (ev.dayBrt < range.from || ev.dayBrt > range.to) continue;
    totalRouted += 1;
    if (knownIds.has(ev.attendantId)) {
      byAttendant[ev.attendantId] = (byAttendant[ev.attendantId] || 0) + 1;
      if (!lastRoutedAtByAttendant[ev.attendantId] || ev.createdAt > lastRoutedAtByAttendant[ev.attendantId]) {
        lastRoutedAtByAttendant[ev.attendantId] = ev.createdAt;
      }
    } else {
      const prev = unlistedMap.get(ev.attendantId);
      if (prev) {
        prev.count += 1;
      } else {
        unlistedMap.set(ev.attendantId, { id: ev.attendantId, name: ev.attendantName, phone: ev.attendantPhone, count: 1 });
      }
    }
  }

  return {
    period: range.period,
    from: range.from,
    to: range.to,
    totalRouted,
    byAttendant,
    lastRoutedAtByAttendant,
    unlistedAttendants: Array.from(unlistedMap.values()),
  };
}

async function handleMemoryFallback({ request, env, url, path, method, now }) {
  const cookieToken = extractSessionCookie(request);
  const bearerToken = extractBearerToken(request);
  const token = bearerToken || cookieToken;
  const authenticated = await verifyStatelessToken(token, now);

  if (path === '/api/session') {
    if (method === 'GET') return json({ authenticated });
    if (method === 'DELETE') {
      return json({ authenticated: false }, 200, { 'Set-Cookie': 'atendimento_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' });
    }
    if (method === 'POST') {
      if (env.ADMIN_PASSWORD === '') return json({ error: 'Configure ADMIN_PASSWORD nos segredos do Cloudflare para ativar o painel.' }, 503);
      const body = await request.json();
      if (!(await checkPassword(body.password, env))) return json({ error: 'Senha incorreta.' }, 401);
      const signed = await signStatelessToken(now + 28800000);
      return json({ authenticated: true, token: signed }, 200, { 'Set-Cookie': `atendimento_session=${signed}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800` });
    }
  }

  if (path === '/api/admin') {
    if (!authenticated) return json({ error: 'Não autorizado.' }, 401);
    if (method === 'GET') {
      const range = resolveDateRange(url, now);
      return json({
        attendants: memoryStore.attendants,
        version: memoryStore.version,
        updatedAt: memoryStore.updatedAt,
        dbMissing: true,
        stats: computeMemoryStats(range),
      });
    }
    if (method === 'PUT') {
      const body = await request.json();
      const list = body.attendants;
      if (!Array.isArray(list) || list.length > 100 || list.some(a => !a || typeof a.id !== 'string' || a.id.length > 100 || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 80 || typeof a.phone !== 'string' || !/^55[1-9]{2}\d{8,9}$/.test(a.phone) || typeof a.active !== 'boolean') || new Set(list.map(a => a.id)).size !== list.length) {
        return json({ error: 'Dados de atendentes inválidos.' }, 400);
      }
      memoryStore.attendants = list.map(({ id, name, phone, active }) => ({ id, name: name.trim(), phone, active }));
      memoryStore.version += 1;
      memoryStore.updatedAt = new Date().toISOString();
      memoryStore.rotation = 0;
      return json({
        attendants: memoryStore.attendants,
        version: memoryStore.version,
        updatedAt: memoryStore.updatedAt,
        dbMissing: true,
      });
    }
  }

  if ((path === '/api/availability' && method === 'GET') || (path === '/api/route' && method === 'POST')) {
    const active = memoryStore.attendants.filter(a => a.active);
    if (!active.length) return json({ error: 'Nenhum atendente disponível no momento.', paused: true }, 503);
    const selected = active[memoryStore.rotation % active.length];
    if (path === '/api/route') {
      memoryStore.rotation = (memoryStore.rotation + 1) % active.length;
      memoryStore.routeEvents.push({
        attendantId: selected.id,
        attendantName: selected.name,
        attendantPhone: selected.phone,
        dayBrt: getBrtDay(now),
        createdAt: now,
      });
    }
    return json({ phone: selected.phone, name: selected.name });
  }

  return json({ error: 'Rota ou método não encontrado.' }, 404);
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const now = Date.now();

  if (!['GET', 'HEAD'].includes(method)) {
    if (!isSameHostOrigin(request, url)) return json({ error: 'Origem inválida.' }, 403);
  }

  if (!env.DB) {
    try {
      return await handleMemoryFallback({ request, env, url, path, method, now });
    } catch {
      return json({ error: 'Não foi possível concluir a solicitação.' }, 500);
    }
  }

  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS atendimento_state (id INTEGER PRIMARY KEY, data TEXT NOT NULL, rotation INTEGER NOT NULL DEFAULT 0)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS atendimento_sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS atendimento_attempts (ip TEXT PRIMARY KEY, count INTEGER NOT NULL, reset INTEGER NOT NULL)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS atendimento_routes (id INTEGER PRIMARY KEY AUTOINCREMENT, attendant_id TEXT NOT NULL, attendant_name TEXT NOT NULL, attendant_phone TEXT NOT NULL, day_brt TEXT NOT NULL, created_at INTEGER NOT NULL)').run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_atendimento_routes_day ON atendimento_routes(day_brt)').run();
    await env.DB.prepare('INSERT OR IGNORE INTO atendimento_state (id,data) VALUES (1,?)').bind(JSON.stringify({ attendants: initial, version: 1, updatedAt: new Date().toISOString() })).run();

    const cookieToken = extractSessionCookie(request);
    const bearerToken = extractBearerToken(request);
    const sessionToken = bearerToken || cookieToken;
    const isHexSession = /^[a-f0-9]{64}$/.test(sessionToken);
    const session = isHexSession
      ? await env.DB.prepare('SELECT expires FROM atendimento_sessions WHERE token=? AND expires>?').bind(await hash(sessionToken), now).first()
      : null;
    const authenticated = Boolean(session);

    if (path === '/api/session') {
      if (method === 'GET') return json({ authenticated });
      if (method === 'DELETE') {
        if (isHexSession) await env.DB.prepare('DELETE FROM atendimento_sessions WHERE token=?').bind(await hash(sessionToken)).run();
        return json({ authenticated: false }, 200, { 'Set-Cookie': 'atendimento_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' });
      }
      if (method === 'POST') {
        if (env.ADMIN_PASSWORD === '') return json({ error: 'Configure ADMIN_PASSWORD nos segredos do Cloudflare para ativar o painel.' }, 503);
        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        await env.DB.prepare('INSERT INTO atendimento_attempts (ip,count,reset) VALUES (?,1,?) ON CONFLICT(ip) DO UPDATE SET count=CASE WHEN reset<? THEN 1 ELSE count+1 END, reset=CASE WHEN reset<? THEN excluded.reset ELSE reset END').bind(ip, now + 900000, now, now).run();
        const attempt = await env.DB.prepare('SELECT count FROM atendimento_attempts WHERE ip=?').bind(ip).first();
        if (attempt.count > 10) return json({ error: 'Muitas tentativas. Aguarde 15 minutos.' }, 429);
        const body = await request.json();
        if (!(await checkPassword(body.password, env))) return json({ error: 'Senha incorreta.' }, 401);
        const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
        await env.DB.batch([
          env.DB.prepare('DELETE FROM atendimento_sessions WHERE expires<?').bind(now),
          env.DB.prepare('INSERT INTO atendimento_sessions (token,expires) VALUES (?,?)').bind(await hash(token), now + 28800000),
          env.DB.prepare('DELETE FROM atendimento_attempts WHERE ip=?').bind(ip),
        ]);
        return json({ authenticated: true, token }, 200, { 'Set-Cookie': `atendimento_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800` });
      }
    }
    if (path === '/api/admin') {
      if (!authenticated) return json({ error: 'Não autorizado.' }, 401);
      if (method === 'GET') {
        const row = await env.DB.prepare('SELECT data FROM atendimento_state WHERE id=1').first();
        const parsed = JSON.parse(row.data);
        const range = resolveDateRange(url, now);
        const grouped = await env.DB.prepare(
          'SELECT attendant_id, MAX(attendant_name) AS attendant_name, MAX(attendant_phone) AS attendant_phone, COUNT(*) AS cnt, MAX(created_at) AS last_at FROM atendimento_routes WHERE day_brt >= ? AND day_brt <= ? GROUP BY attendant_id'
        ).bind(range.from, range.to).all();
        const knownIds = new Set(parsed.attendants.map(a => a.id));
        const byAttendant = {};
        const lastRoutedAtByAttendant = {};
        const unlistedAttendants = [];
        let totalRouted = 0;
        for (const r of (grouped?.results || [])) {
          const count = Number(r.cnt) || 0;
          totalRouted += count;
          if (knownIds.has(r.attendant_id)) {
            byAttendant[r.attendant_id] = count;
            if (r.last_at) lastRoutedAtByAttendant[r.attendant_id] = Number(r.last_at);
          } else if (count > 0) {
            unlistedAttendants.push({
              id: r.attendant_id,
              name: r.attendant_name || 'Atendente removido',
              phone: r.attendant_phone || '',
              count,
            });
          }
        }
        return json({
          ...parsed,
          stats: {
            period: range.period,
            from: range.from,
            to: range.to,
            totalRouted,
            byAttendant,
            lastRoutedAtByAttendant,
            unlistedAttendants,
          },
        });
      }
      if (method === 'PUT') {
        const body = await request.json();
        const list = body.attendants;
        if (!Array.isArray(list) || list.length > 100 || list.some(a => !a || typeof a.id !== 'string' || a.id.length > 100 || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 80 || typeof a.phone !== 'string' || !/^55[1-9]{2}\d{8,9}$/.test(a.phone) || typeof a.active !== 'boolean') || new Set(list.map(a => a.id)).size !== list.length) return json({ error: 'Dados de atendentes inválidos.' }, 400);
        const cleaned = list.map(({ id, name, phone, active }) => ({ id, name: name.trim(), phone, active }));
        const result = await env.DB.prepare("UPDATE atendimento_state SET data=json_set(data,'$.attendants',json(?),'$.version',json_extract(data,'$.version')+1,'$.updatedAt',?), rotation=0 WHERE id=1 AND json_extract(data,'$.version')=? RETURNING data").bind(JSON.stringify(cleaned), new Date().toISOString(), body.version).first();
        return result ? json(JSON.parse(result.data)) : json({ error: 'A lista mudou. Recarregue o painel antes de salvar.' }, 409);
      }
    }
    if ((path === '/api/availability' && method === 'GET') || (path === '/api/route' && method === 'POST')) {
      const row = path === '/api/route'
        ? await env.DB.prepare('UPDATE atendimento_state SET rotation=rotation+1 WHERE id=1 RETURNING data,rotation').first()
        : await env.DB.prepare('SELECT data,rotation FROM atendimento_state WHERE id=1').first();
      const active = JSON.parse(row.data).attendants.filter(a => a.active);
      if (!active.length) return json({ error: 'Nenhum atendente disponível no momento.', paused: true }, 503);
      const selected = path === '/api/route'
        ? active[(row.rotation - 1) % active.length]
        : active[row.rotation % active.length];
      if (path === '/api/route') {
        await env.DB.prepare('INSERT INTO atendimento_routes (attendant_id, attendant_name, attendant_phone, day_brt, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(selected.id, selected.name, selected.phone, getBrtDay(now), now)
          .run();
      }
      return json({ phone: selected.phone, name: selected.name });
    }
    return json({ error: 'Rota ou método não encontrado.' }, 404);
  } catch {
    return json({ error: 'Não foi possível concluir a solicitação.' }, 500);
  }
}
