import express from 'express';
import { createServer as createViteServer } from 'vite';
import crypto from 'node:crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_ADMIN_HASH = '84f691457513aaee9eecb3ea5677f28f194e469b5ad7d5374008b6477c361466';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  // In-memory data store for the server instance
  let attendantsData = {
    attendants: [
      { id: 'att-1', name: 'Atendimento Geral', phone: '5511949283716', active: true },
    ],
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  let rotationIndex = 0;
  let sessionAuthed = false;

  // Availability endpoint
  app.get('/api/availability', (_req, res) => {
    const active = attendantsData.attendants.filter((a) => a.active);
    if (active.length === 0) {
      return res.status(503).json({ error: 'Nenhum atendente disponível no momento.' });
    }
    res.json({ phone: active[0].phone });
  });

  // Dynamic Round-robin routing endpoint
  app.post('/api/route', (_req, res) => {
    const active = attendantsData.attendants.filter((a) => a.active);
    if (active.length === 0) {
      return res.status(503).json({ error: 'Nenhum atendente ativo no momento.' });
    }
    const selected = active[rotationIndex % active.length];
    rotationIndex = (rotationIndex + 1) % active.length;
    res.json({ phone: selected.phone, name: selected.name });
  });

  // Session endpoints
  app.get('/api/session', (_req, res) => {
    res.json({ authenticated: sessionAuthed });
  });

  app.post('/api/session', (req, res) => {
    const { password } = req.body || {};
    const expectedHash = process.env.ADMIN_PASSWORD
      ? sha256Hex(process.env.ADMIN_PASSWORD)
      : DEFAULT_ADMIN_HASH;
    if (typeof password === 'string' && timingSafeHexEqual(sha256Hex(password), expectedHash)) {
      sessionAuthed = true;
      return res.json({ authenticated: true });
    }
    return res.status(401).json({ error: 'Senha incorreta.' });
  });

  app.delete('/api/session', (_req, res) => {
    sessionAuthed = false;
    res.json({ authenticated: false });
  });

  // Admin attendants management endpoints
  app.get('/api/admin', (_req, res) => {
    if (!sessionAuthed) {
      return res.status(401).json({ error: 'Não autorizado.' });
    }
    res.json(attendantsData);
  });

  app.put('/api/admin', (req, res) => {
    if (!sessionAuthed) {
      return res.status(401).json({ error: 'Não autorizado.' });
    }
    const { attendants } = req.body || {};
    if (Array.isArray(attendants)) {
      attendantsData = {
        attendants,
        version: (attendantsData.version || 0) + 1,
        updatedAt: new Date().toISOString(),
      };
      return res.json(attendantsData);
    }
    return res.status(400).json({ error: 'Dados inválidos.' });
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
