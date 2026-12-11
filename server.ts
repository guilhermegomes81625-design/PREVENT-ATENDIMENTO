import express from 'express';
import { createServer as createViteServer } from 'vite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_ADMIN_HASH = '84f691457513aaee9eecb3ea5677f28f194e469b5ad7d5374008b6477c361466';
const STATE_FILE = path.join(os.tmpdir(), 'central-atendimento-dev-state.json');

interface AttendantItem {
  id: string;
  name: string;
  phone: string;
  active: boolean;
}

interface RouteEventItem {
  attendantId: string;
  attendantName: string;
  attendantPhone: string;
  dayBrt: string;
  createdAt: number;
}

interface PersistedState {
  attendantsData: {
    attendants: AttendantItem[];
    version: number;
    updatedAt: string;
  };
  rotationIndex: number;
  routeEvents: RouteEventItem[];
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function getBrtDay(ms = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ms));
}

function shiftDay(dayStr: string, deltaDays: number): string {
  const [y, m, d] = dayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function resolveDateRange(query: Record<string, unknown>, now = Date.now()) {
  const today = getBrtDay(now);
  const rawPeriod = typeof query.period === 'string' ? query.period : 'today';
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
    const rawFrom = typeof query.from === 'string' ? query.from : '';
    const rawTo = typeof query.to === 'string' ? query.to : '';
    if (dayRegex.test(rawFrom) && dayRegex.test(rawTo)) {
      return rawFrom <= rawTo ? { period, from: rawFrom, to: rawTo } : { period, from: rawTo, to: rawFrom };
    }
    if (dayRegex.test(rawFrom)) return { period, from: rawFrom, to: rawFrom };
    if (dayRegex.test(rawTo)) return { period, from: rawTo, to: rawTo };
  }
  return { period: 'today', from: today, to: today };
}

function loadState(): PersistedState {
  const fallback: PersistedState = {
    attendantsData: {
      attendants: [{ id: 'att-1', name: 'Atendimento Geral', phone: '5511949283716', active: true }],
      version: 1,
      updatedAt: new Date().toISOString(),
    },
    rotationIndex: 0,
    routeEvents: [],
  };
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      if (raw && raw.attendantsData && Array.isArray(raw.attendantsData.attendants)) {
        return {
          attendantsData: raw.attendantsData,
          rotationIndex: Number(raw.rotationIndex) || 0,
          routeEvents: Array.isArray(raw.routeEvents) ? raw.routeEvents : [],
        };
      }
    }
  } catch {
    // Ignore corrupted temp file and start fresh.
  }
  return fallback;
}

function saveState(state: PersistedState): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore write failure in read-only env.
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  const state = loadState();
  const activeTokens = new Set<string>();
  let sessionAuthed = false;

  function signServerToken(expires: number): string {
    const payload = String(expires);
    const sig = sha256Hex(`${DEFAULT_ADMIN_HASH}:${payload}`);
    return `${payload}.${sig}`;
  }

  function verifyServerToken(token: string): boolean {
    if (!token || !token.includes('.')) return false;
    const [payload, sig] = token.split('.');
    const expires = Number(payload);
    if (!Number.isFinite(expires) || expires <= Date.now()) return false;
    return timingSafeHexEqual(sig, sha256Hex(`${DEFAULT_ADMIN_HASH}:${payload}`));
  }

  function isRequestAuthed(req: express.Request): boolean {
    const auth = req.headers.authorization || '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const cookieMatch = req.headers.cookie?.match(/(?:^|;\s*)atendimento_session=([^;\s]+)(?:;|$)/)?.[1] || '';
    const token = bearer || cookieMatch;
    if (token && (activeTokens.has(token) || verifyServerToken(token))) {
      return true;
    }
    return sessionAuthed;
  }

  // Availability endpoint
  app.get('/api/availability', (_req, res) => {
    const active = state.attendantsData.attendants.filter((a) => a.active);
    if (active.length === 0) {
      return res.status(503).json({ error: 'Nenhum atendente disponível no momento.', paused: true });
    }
    const current = active[state.rotationIndex % active.length];
    res.json({ phone: current.phone, name: current.name });
  });

  // Dynamic Round-robin routing endpoint
  app.post('/api/route', (_req, res) => {
    const active = state.attendantsData.attendants.filter((a) => a.active);
    if (active.length === 0) {
      return res.status(503).json({ error: 'Nenhum atendente ativo no momento.', paused: true });
    }
    const selected = active[state.rotationIndex % active.length];
    state.rotationIndex = (state.rotationIndex + 1) % active.length;
    const now = Date.now();
    state.routeEvents.push({
      attendantId: selected.id,
      attendantName: selected.name,
      attendantPhone: selected.phone,
      dayBrt: getBrtDay(now),
      createdAt: now,
    });
    saveState(state);
    res.json({ phone: selected.phone, name: selected.name });
  });

  // Session endpoints
  app.get('/api/session', (req, res) => {
    res.json({ authenticated: isRequestAuthed(req) });
  });

  app.post('/api/session', (req, res) => {
    const { password } = req.body || {};
    const provided = typeof password === 'string' ? password.trim() : '';
    const providedHash = provided ? sha256Hex(provided) : '';
    const matchesDefault = timingSafeHexEqual(providedHash, DEFAULT_ADMIN_HASH);
    const envPassword = process.env.ADMIN_PASSWORD || '';
    const matchesEnv =
      Boolean(envPassword) &&
      timingSafeHexEqual(providedHash, sha256Hex(envPassword));
    if (provided && (matchesDefault || matchesEnv)) {
      sessionAuthed = true;
      const token = signServerToken(Date.now() + 28800000);
      activeTokens.add(token);
      res.setHeader('Set-Cookie', `atendimento_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`);
      return res.json({ authenticated: true, token });
    }
    return res.status(401).json({ error: 'Senha incorreta.' });
  });

  app.delete('/api/session', (req, res) => {
    sessionAuthed = false;
    const auth = req.headers.authorization || '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const cookieMatch = req.headers.cookie?.match(/(?:^|;\s*)atendimento_session=([^;\s]+)(?:;|$)/)?.[1] || '';
    if (bearer) activeTokens.delete(bearer);
    if (cookieMatch) activeTokens.delete(cookieMatch);
    res.setHeader('Set-Cookie', 'atendimento_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    res.json({ authenticated: false });
  });

  // Admin attendants management endpoints
  app.get('/api/admin', (req, res) => {
    if (!isRequestAuthed(req)) {
      return res.status(401).json({ error: 'Não autorizado.' });
    }
    const range = resolveDateRange(req.query as Record<string, unknown>, Date.now());
    const knownIds = new Set(state.attendantsData.attendants.map((a) => a.id));
    const byAttendant: Record<string, number> = {};
    const lastRoutedAtByAttendant: Record<string, number> = {};
    const unlistedMap = new Map<string, { id: string; name: string; phone: string; count: number }>();
    let totalRouted = 0;

    for (const ev of state.routeEvents) {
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
          prev.name = ev.attendantName;
          prev.phone = ev.attendantPhone;
        } else {
          unlistedMap.set(ev.attendantId, {
            id: ev.attendantId,
            name: ev.attendantName || 'Atendente removido',
            phone: ev.attendantPhone || '',
            count: 1,
          });
        }
      }
    }

    res.json({
      ...state.attendantsData,
      stats: {
        period: range.period,
        from: range.from,
        to: range.to,
        totalRouted,
        byAttendant,
        lastRoutedAtByAttendant,
        unlistedAttendants: Array.from(unlistedMap.values()),
      },
    });
  });

  app.put('/api/admin', (req, res) => {
    if (!isRequestAuthed(req)) {
      return res.status(401).json({ error: 'Não autorizado.' });
    }
    const { attendants, version } = req.body || {};
    if (
      !Array.isArray(attendants) ||
      attendants.length > 100 ||
      attendants.some(
        (a) =>
          !a ||
          typeof a.id !== 'string' ||
          a.id.length > 100 ||
          typeof a.name !== 'string' ||
          !a.name.trim() ||
          a.name.length > 80 ||
          typeof a.phone !== 'string' ||
          !/^55[1-9]{2}\d{8,9}$/.test(a.phone) ||
          typeof a.active !== 'boolean'
      ) ||
      new Set(attendants.map((a) => a.id)).size !== attendants.length
    ) {
      return res.status(400).json({ error: 'Dados de atendentes inválidos.' });
    }

    if (typeof version === 'number' && version !== state.attendantsData.version) {
      return res.status(409).json({ error: 'A lista mudou. Recarregue o painel antes de salvar.' });
    }

    state.attendantsData = {
      attendants: attendants.map(({ id, name, phone, active }) => ({
        id,
        name: name.trim(),
        phone,
        active,
      })),
      version: (state.attendantsData.version || 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    state.rotationIndex = 0;
    saveState(state);
    return res.json(state.attendantsData);
  });

  // Vite middleware in dev or static files in production
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
