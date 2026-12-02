import '../server/node-check.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/security.js';

let server, base, db;
const ADMIN = { email: 'admin@test.sn', password: 'Sup3r-Secret!' };

before(async () => {
  db = openDb(':memory:');
  db.prepare('INSERT INTO users (nom, email, password_hash, role) VALUES (?,?,?,?)')
    .run('Admin Test', ADMIN.email, await hashPassword(ADMIN.password), 'admin');
  server = createServer(createApp({ db, log: { error() {} } }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' };
const call = (path, { method = 'GET', body, cookie, headers = {} } = {}) => fetch(base + path, {
  method,
  headers: { ...H, ...(cookie ? { Cookie: cookie } : {}), ...headers },
  body: body ? JSON.stringify(body) : undefined,
});

const member = (over = {}) => ({
  prenom: 'Awa', nom: 'Diop', sexe: 'F', date_naissance: '1990-05-12',
  telephone: '77 123 45 67', region: 'Thiès', departement: 'Mbour', commune: 'Saly Portudal',
  carte_electeur: '123456789', consentement: true, ...over,
});

async function login() {
  const r = await call('/api/auth/login', { method: 'POST', body: ADMIN });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}

test('les données géographiques couvrent 14 régions, 46 départements, 553 communes', () => {
  const g = JSON.parse(readFileSync(new URL('../public/data/senegal.json', import.meta.url)));
  const deps = g.regions.flatMap((r) => r.departements);
  assert.equal(g.regions.length, 14);
  assert.equal(deps.length, 46);
  assert.equal(deps.reduce((n, d) => n + d.communes.length, 0), 553);
  const paths = JSON.parse(readFileSync(new URL('../public/data/regions-paths.json', import.meta.url)));
  for (const r of g.regions) assert.ok(paths[r.nom], `tracé manquant : ${r.nom}`);
});

test('tous les fichiers précachés par le service worker existent', () => {
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const list = [...sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const p of list) {
    const file = p.endsWith('/') ? `${p}index.html` : p;
    assert.ok(existsSync(new URL(`../public${file}`, import.meta.url)), `absent : ${p}`);
  }
});

test('inscription saisie par un utilisateur connecté puis doublons refusés', async () => {
  const cookie = await login();
  let r = await call('/api/inscriptions', { method: 'POST', body: member(), cookie });
  assert.equal(r.status, 201);
  const body = await r.json();
  assert.match(body.matricule, /^AHL-\d{4}-\d{6}$/);

  r = await call('/api/inscriptions', { method: 'POST', body: member({ carte_electeur: '999999999' }), cookie });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).duplicate, 'telephone');

  r = await call('/api/inscriptions', { method: 'POST', body: member({ telephone: '781112233' }), cookie });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).duplicate, 'carte_electeur');
});

test('validation : cascade géographique, téléphone, consentement', async () => {
  const r = await call('/api/inscriptions', {
    method: 'POST',
    cookie: await login(),
    body: member({ telephone: '12345', departement: 'Dakar', consentement: false, carte_electeur: '' }),
  });
  assert.equal(r.status, 422);
  const { fields } = await r.json();
  assert.ok(fields.telephone && fields.departement && fields.consentement && fields.carte_electeur);
});

test('sans en-tête anti-CSRF ou depuis une autre origine : refusé', async () => {
  let r = await fetch(`${base}/api/inscriptions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  r = await call('/api/inscriptions', { method: 'POST', body: member(), headers: { Origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
});

test('toutes les routes de données exigent une session', async () => {
  for (const p of ['/api/members', '/api/stats', '/api/members/export.csv', '/api/users']) {
    assert.equal((await call(p)).status, 401, p);
  }
  assert.equal((await call('/api/inscriptions', { method: 'POST', body: member({ telephone: '700000001' }) })).status, 401);
});

test('agent de recensement : inscrit des membres sans accéder au registre', async () => {
  const cookie = await login();
  let r = await call('/api/users', { method: 'POST', cookie, body: { nom: 'Agent Terrain', email: 'agent@test.sn', role: 'agent', password: 'Agent-Terrain-1' } });
  assert.equal(r.status, 201);
  r = await call('/api/auth/login', { method: 'POST', body: { email: 'agent@test.sn', password: 'Agent-Terrain-1' } });
  const ac = r.headers.get('set-cookie').split(';')[0];
  r = await call('/api/auth/password', { method: 'POST', cookie: ac, body: { current: 'Agent-Terrain-1', next: 'Agent-Terrain-2026' } });
  assert.equal(r.status, 200);
  r = await call('/api/inscriptions', { method: 'POST', cookie: ac, body: member({ prenom: 'Moussa', sexe: 'M', telephone: '760001122', carte_electeur: '111222333' }) });
  assert.equal(r.status, 201);
  for (const p of ['/api/members', '/api/stats', '/api/members/export.csv', '/api/users', '/api/audit']) {
    assert.equal((await call(p, { cookie: ac })).status, 403, p);
  }
  // La fiche est en attente et rattachée à l'agent.
  const list = await (await call('/api/members?q=moussa', { cookie })).json();
  assert.equal(list.items[0].statut, 'en_attente');
  const fiche = await (await call(`/api/members/${list.items[0].id}`, { cookie })).json();
  assert.equal(fiche.created_by, 2);
  await call(`/api/members/${list.items[0].id}`, { method: 'DELETE', cookie });
});

test('migration : une base sans le rôle « agent » est mise à niveau sans perte', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ahl-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','editeur','lecteur')), actif INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0, last_login TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, ip TEXT, user_agent TEXT);
    INSERT INTO users (nom, email, password_hash, role) VALUES ('A', 'a@t.sn', 'h', 'admin');
    INSERT INTO sessions VALUES ('t', 1, 0, 1, NULL, NULL);`);
  old.close();
  const m = openDb(file);
  m.prepare("INSERT INTO users (nom, email, password_hash, role) VALUES ('B', 'b@t.sn', 'h', 'agent')").run();
  assert.match(m.prepare("SELECT sql FROM sqlite_master WHERE name = 'sessions'").get().sql, /REFERENCES users\(id\)/);
  m.prepare('DELETE FROM users WHERE id = 1').run();
  assert.equal(m.prepare('SELECT COUNT(*) n FROM sessions').get().n, 0);
  m.close();
});

test('connexion : mauvais mot de passe puis verrouillage', async () => {
  const bad = { email: 'lock@test.sn', password: 'nope' };
  for (let i = 0; i < 5; i++) assert.equal((await call('/api/auth/login', { method: 'POST', body: bad })).status, 401);
  assert.equal((await call('/api/auth/login', { method: 'POST', body: bad })).status, 429);
});

test('verrouillage par compte même si l’IP change (X-Forwarded-For falsifié)', async () => {
  const pdb = openDb(':memory:');
  const srv = createServer(createApp({ db: pdb, trustProxy: true, log: { error() {} } }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/api/auth/login`;
  const tryLogin = (i) => fetch(url, { method: 'POST', headers: { ...H, 'X-Forwarded-For': `10.0.0.${i}` }, body: JSON.stringify({ email: 'cible@test.sn', password: 'x' }) });
  for (let i = 0; i < 20; i++) assert.equal((await tryLogin(i)).status, 401);
  assert.equal((await tryLogin(99)).status, 429);
  srv.close();
});

test('cookie de session HttpOnly et SameSite=Strict', async () => {
  const r = await call('/api/auth/login', { method: 'POST', body: ADMIN });
  const c = r.headers.get('set-cookie');
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Strict/);
});

test('CRUD membre, recherche, filtres, statistiques et export', async () => {
  const cookie = await login();
  let r = await call('/api/members', { method: 'POST', cookie, body: member({ prenom: 'Cheikh', nom: 'Mbaye', sexe: 'M', telephone: '76 555 44 33', carte_electeur: '555444333', region: 'Dakar', departement: 'Pikine', commune: 'Mbao', statut: 'actif' }) });
  assert.equal(r.status, 201);
  const m = await r.json();
  assert.equal(m.source, 'admin');

  r = await call('/api/members?q=cheikh%20mbao', { cookie });
  let list = await r.json();
  assert.equal(list.total, 1);
  r = await call(`/api/members?q=${m.matricule}`, { cookie });
  assert.equal((await r.json()).total, 1);
  r = await call('/api/members?q=cheïkh', { cookie }); // insensible aux accents
  assert.equal((await r.json()).total, 1);
  r = await call('/api/members?region=Dakar&sexe=M&carte=oui&age_min=30&age_max=40', { cookie });
  assert.equal((await r.json()).total, 1);
  r = await call('/api/members?region=Dakar&age_max=20', { cookie });
  assert.equal((await r.json()).total, 0);

  r = await call(`/api/members/${m.id}`, { method: 'PUT', cookie, body: { ...member({ prenom: 'Cheikh', nom: 'Mbaye Fall', sexe: 'M', telephone: '765554433', carte_electeur: '555444333', region: 'Dakar', departement: 'Pikine', commune: 'Mbao' }), statut: 'suspendu' } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).nom, 'Mbaye Fall');

  r = await call('/api/stats', { cookie });
  const s = await r.json();
  assert.equal(s.kpi.total, 2);
  assert.equal(s.monthly.length, 12);
  assert.ok(s.regions.find((x) => x.label === 'Dakar'));

  r = await call('/api/members/export.csv', { cookie });
  assert.equal(r.status, 200);
  const csv = await r.text();
  assert.match(csv, /Matricule;Prénom;Nom/);
  assert.match(csv, /Mbaye Fall/);

  r = await call('/api/members/bulk', { method: 'POST', cookie, body: { action: 'status', statut: 'actif', ids: [m.id] } });
  assert.equal((await r.json()).n, 1);

  r = await call(`/api/members/${m.id}`, { method: 'DELETE', cookie });
  assert.equal(r.status, 200);
  assert.equal((await call(`/api/members/${m.id}`, { cookie })).status, 404);

  const audit = await (await call('/api/audit', { cookie })).json();
  assert.ok(audit.items.some((a) => a.action === 'suppression'));
});

test('export CSV neutralise les formules', async () => {
  const cookie = await login();
  await call('/api/members', { method: 'POST', cookie, body: member({ prenom: '=HYPERLINK("x")', telephone: '701234567', carte_electeur: '777777777' }) });
  const csv = await (await call('/api/members/export.csv', { cookie })).text();
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
});

test('rôle lecteur : lecture seule ; mot de passe à changer bloque l’accès', async () => {
  const cookie = await login();
  let r = await call('/api/users', { method: 'POST', cookie, body: { nom: 'Lecteur', email: 'lecteur@test.sn', role: 'lecteur', password: 'Lecteur-2026!' } });
  assert.equal(r.status, 201);
  r = await call('/api/auth/login', { method: 'POST', body: { email: 'lecteur@test.sn', password: 'Lecteur-2026!' } });
  const lc = r.headers.get('set-cookie').split(';')[0];
  assert.equal((await r.json()).user.must_change_password, true);
  assert.equal((await call('/api/members', { cookie: lc })).status, 403);
  r = await call('/api/auth/password', { method: 'POST', cookie: lc, body: { current: 'Lecteur-2026!', next: 'Nouveau-Secret-9' } });
  assert.equal(r.status, 200);
  assert.equal((await call('/api/members', { cookie: lc })).status, 200);
  assert.equal((await call('/api/members', { method: 'POST', cookie: lc, body: member() })).status, 403);
  assert.equal((await call('/api/members/export.csv', { cookie: lc })).status, 403);
});

test('fichiers statiques : en-têtes de sécurité et pas de traversée de répertoire', async () => {
  let r = await fetch(`${base}/`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(await r.text(), /Espace sécurisé/);
  r = await fetch(`${base}/espace/`);
  assert.equal(r.status, 200);
  r = await fetch(`${base}/admin/`, { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/espace/');
  r = await fetch(`${base}/..%2f..%2fpackage.json`);
  assert.notEqual(r.status, 200);
});
