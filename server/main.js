import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { hashPassword, passwordProblem } from './security.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DB_FILE = process.env.DB_FILE || fileURLToPath(new URL('../data/akhloubadar.db', import.meta.url));

let db;
try {
  db = openDb(DB_FILE);
} catch (e) {
  if (e.code !== 'EACCES' && e.code !== 'EROFS' && e.code !== 'ENOENT') throw e;
  console.error(`
  Impossible d'écrire la base de données ici : ${DB_FILE}
  (${e.code} sur ${e.path || DB_FILE})
  Sur Render : ajoutez un disque persistant (Disks → Add Disk) monté sur le dossier de DB_FILE,
  par exemple Mount Path /var/data pour DB_FILE=/var/data/akhloubadar.db.
`);
  process.exit(1);
}

// Premier démarrage : création du compte administrateur.
if (!db.prepare('SELECT COUNT(*) n FROM users').get().n) {
  const email = (process.env.ADMIN_EMAIL || 'admin@akhloubadar.sn').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || `Akb-${randomBytes(9).toString('base64url')}`;
  const problem = process.env.ADMIN_PASSWORD && passwordProblem(process.env.ADMIN_PASSWORD);
  if (problem) {
    console.error(`\n  ADMIN_PASSWORD refusé : ${problem}\n`);
    process.exit(1);
  }
  db.prepare('INSERT INTO users (nom, email, password_hash, role, must_change_password) VALUES (?,?,?,?,1)')
    .run('Administrateur', email, await hashPassword(password), 'admin');
  console.log('\n  Compte administrateur créé');
  console.log(`  E-mail       : ${email}`);
  if (!process.env.ADMIN_PASSWORD) console.log(`  Mot de passe : ${password}`);
  console.log('  (changement de mot de passe exigé à la première connexion)\n');
}

const handler = createApp({
  db,
  secureCookies: process.env.COOKIE_SECURE === '1',
  trustProxy: process.env.TRUST_PROXY === '1',
});

createServer(handler).listen(PORT, HOST, () => {
  console.log(`Akhlou Badar — http://localhost:${PORT}  (admin : http://localhost:${PORT}/admin)`);
});
