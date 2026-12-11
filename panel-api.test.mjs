import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from './functions/api/[[path]].js';

function setup() {
  const db = new DatabaseSync(':memory:');
  const wrap = (sql, args = []) => ({
    bind: (...values) => wrap(sql, values),
    run: async () => db.prepare(sql).run(...args),
    first: async () => db.prepare(sql).get(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  const env = { ADMIN_PASSWORD: 'test-password-only', DB: { prepare: wrap, batch: async list => Promise.all(list.map(q => q.run())) } };
  const call = (path, method = 'GET', body, cookie) => onRequest({ env, request: new Request(`https://test.example/api/${path}`, { method, headers: { Origin: 'https://test.example', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }) });
  return { call, env, db };
}

test('panel requires a per-browser session and rejects default passwords', async () => {
  const { call } = setup();
  assert.equal((await call('admin')).status, 401);
  assert.equal((await call('session', 'POST', { password: 'admin' })).status, 401);
  const login = await call('session', 'POST', { password: 'test-password-only' });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await call('admin', 'GET', null, cookie)).status, 200);
  assert.equal((await call('admin')).status, 401);
  await call('session', 'DELETE', null, cookie);
  assert.equal((await call('admin', 'GET', null, cookie)).status, 401);
});

test('shared data persists, routes in order, validates input and detects conflicting saves', async () => {
  const { call } = setup();
  const login = await call('session', 'POST', { password: 'test-password-only' });
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  const data = await (await call('admin', 'GET', null, cookie)).json();
  const attendants = [...data.attendants, { id: 'second', name: 'Second', phone: '5511999999999', active: true }];
  assert.equal((await call('admin', 'PUT', { attendants, version: data.version }, cookie)).status, 200);
  assert.equal((await call('admin', 'PUT', { attendants, version: data.version }, cookie)).status, 409);
  assert.equal((await (await call('route', 'POST', {})).json()).phone, attendants[0].phone);
  assert.equal((await (await call('route', 'POST', {})).json()).phone, attendants[1].phone);
  assert.equal((await call('admin', 'PUT', { attendants: [{ ...attendants[0], phone: 'bad' }], version: 2 }, cookie)).status, 400);
  assert.equal((await call('admin', 'PUT', { attendants: [], version: 2 }, cookie)).status, 200);
  assert.equal((await call('availability')).status, 503);
  assert.equal((await call('route', 'POST', {})).status, 503);
});

test('missing secret blocks login and repeated incorrect attempts are limited', async () => {
  const { call, env } = setup();
  env.ADMIN_PASSWORD = '';
  assert.equal((await call('session', 'POST', { password: 'admin' })).status, 503);
  env.ADMIN_PASSWORD = 'test-password-only';
  for (let i = 0; i < 10; i++) assert.equal((await call('session', 'POST', { password: 'wrong' })).status, 401);
  assert.equal((await call('session', 'POST', { password: 'wrong' })).status, 429);
});

test('configured default panel password 117711 works when ADMIN_PASSWORD is unset or set to legacy value', async () => {
  const { call, env } = setup();
  delete env.ADMIN_PASSWORD;
  assert.equal((await call('session', 'POST', { password: 'admin' })).status, 401);
  assert.equal((await call('session', 'POST', { password: 'admin123' })).status, 401);
  assert.equal((await call('session', 'POST', { password: 'prevent' })).status, 401);
  assert.equal((await call('session', 'POST', { password: 'prevent2026' })).status, 401);
  const ok = await call('session', 'POST', { password: '117711' });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await call('admin', 'GET', null, cookie)).status, 200);

  env.ADMIN_PASSWORD = 'legacy-other-secret';
  const okWithLegacyEnv = await call('session', 'POST', { password: ' 117711 ' });
  assert.equal(okWithLegacyEnv.status, 200);
});

test('tracks total and per-attendant routed clients across date periods and updates availability', async () => {
  const { call, db } = setup();
  const login = await call('session', 'POST', { password: 'test-password-only' });
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  const initial = await (await call('admin', 'GET', null, cookie)).json();

  const attendants = [
    { id: 'att-1', name: 'Atendente 1', phone: '5511910810467', active: true },
    { id: 'att-2', name: 'Atendente 2', phone: '5511988887777', active: true },
  ];
  assert.equal((await call('admin', 'PUT', { attendants, version: initial.version }, cookie)).status, 200);
  assert.equal((await (await call('availability')).json()).phone, '5511910810467');

  assert.equal((await (await call('route', 'POST', {})).json()).phone, '5511910810467');
  assert.equal((await (await call('route', 'POST', {})).json()).phone, '5511988887777');
  assert.equal((await (await call('route', 'POST', {})).json()).phone, '5511910810467');

  const todayStats = (await (await call('admin?period=today', 'GET', null, cookie)).json()).stats;
  assert.equal(todayStats.totalRouted, 3);
  assert.equal(todayStats.byAttendant['att-1'], 2);
  assert.equal(todayStats.byAttendant['att-2'], 1);

  // Insert an event for yesterday and 10 days ago in BRT to test period filters
  const todayBrt = todayStats.from;
  const shift = (d, delta) => {
    const [y, m, day] = d.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, day + delta, 12, 0, 0)).toISOString().slice(0, 10);
  };
  const yesterdayBrt = shift(todayBrt, -1);
  const tenDaysAgoBrt = shift(todayBrt, -10);
  db.prepare('INSERT INTO atendimento_routes (attendant_id, attendant_name, attendant_phone, day_brt, created_at) VALUES (?, ?, ?, ?, ?)').run('att-2', 'Atendente 2', '5511988887777', yesterdayBrt, Date.now() - 86400000);
  db.prepare('INSERT INTO atendimento_routes (attendant_id, attendant_name, attendant_phone, day_brt, created_at) VALUES (?, ?, ?, ?, ?)').run('att-1', 'Atendente 1', '5511910810467', tenDaysAgoBrt, Date.now() - 864000000);

  const yesterdayStats = (await (await call('admin?period=yesterday', 'GET', null, cookie)).json()).stats;
  assert.equal(yesterdayStats.totalRouted, 1);
  assert.equal(yesterdayStats.byAttendant['att-2'], 1);

  const sevenDayStats = (await (await call('admin?period=7d', 'GET', null, cookie)).json()).stats;
  assert.equal(sevenDayStats.totalRouted, 4);

  const fifteenDayStats = (await (await call('admin?period=15d', 'GET', null, cookie)).json()).stats;
  assert.equal(fifteenDayStats.totalRouted, 5);

  const customStats = (await (await call(`admin?period=custom&from=${tenDaysAgoBrt}&to=${yesterdayBrt}`, 'GET', null, cookie)).json()).stats;
  assert.equal(customStats.totalRouted, 2);
  assert.equal(customStats.byAttendant['att-1'], 1);
  assert.equal(customStats.byAttendant['att-2'], 1);
});

test('supports Bearer token auth and fallback when D1 DB is unbound', async () => {
  const { call, env } = setup();
  delete env.DB;
  delete env.ADMIN_PASSWORD;

  const avail = await call('availability');
  assert.equal(avail.status, 200);
  assert.equal((await avail.json()).phone, '5511949283716');

  const routed = await call('route', 'POST', {});
  assert.equal(routed.status, 200);
  assert.equal((await routed.json()).phone, '5511949283716');

  const login = await call('session', 'POST', { password: '117711' });
  assert.equal(login.status, 200);
  const loginJson = await login.json();
  assert.ok(loginJson.token);

  const admRes = await onRequest({
    env,
    request: new Request('https://test.example/api/admin?period=today', {
      method: 'GET',
      headers: { Authorization: `Bearer ${loginJson.token}` },
    }),
  });
  assert.equal(admRes.status, 200);
  const admJson = await admRes.json();
  assert.equal(admJson.dbMissing, true);
  assert.equal(admJson.stats.totalRouted, 1);
});
