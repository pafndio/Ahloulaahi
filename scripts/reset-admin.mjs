// Réinitialise le mot de passe d'un administrateur sans toucher aux données.
// Usage (Render → Shell, ou en local) : npm run reset-admin [-- adresse@e-mail]
// Un mot de passe provisoire est affiché ; il devra être changé à la connexion.
import '../server/node-check.js';

const { fileURLToPath } = await import('node:url');
const { randomBytes } = await import('node:crypto');
const { openDb } = await import('../server/db.js');
const { hashPassword } = await import('../server/security.js');

const DB_FILE = process.env.DB_FILE || fileURLToPath(new URL('../data/akhloubadar.db', import.meta.url));
const db = openDb(DB_FILE);
const email = (process.argv[2] || '').trim().toLowerCase();
const admins = db.prepare("SELECT id, nom, email FROM users WHERE role = 'admin' ORDER BY id").all();

let user;
if (email) {
  user = db.prepare('SELECT id, nom, email, role FROM users WHERE email = ?').get(email);
  if (!user) {
    console.error(`\n  Aucun compte avec l'e-mail ${email}.`);
    console.error(`  Administrateurs existants : ${admins.map((a) => a.email).join(', ') || 'aucun'}\n`);
    process.exit(1);
  }
} else if (admins.length === 1) {
  [user] = admins;
} else {
  console.error('\n  Précisez le compte : npm run reset-admin -- adresse@e-mail');
  console.error(`  Administrateurs existants : ${admins.map((a) => a.email).join(', ') || 'aucun'}\n`);
  process.exit(1);
}

const password = `Akb-${randomBytes(9).toString('base64url')}`;
db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, actif = 1 WHERE id = ?')
  .run(await hashPassword(password), user.id);
db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
db.prepare('INSERT INTO audit (user_id, user_nom, action, entity, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)')
  .run(null, 'Console serveur', 'mot_de_passe_modifie', 'user', user.id, JSON.stringify({ email: user.email, reinitialisation: true }));

console.log(`
  Mot de passe réinitialisé
  Compte       : ${user.email}
  Provisoire   : ${password}
  (à changer dès la connexion ; les sessions ouvertes de ce compte sont fermées)
`);
