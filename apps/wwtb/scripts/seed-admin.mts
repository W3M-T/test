// One-time setup: creates the admin (Jonathan) from ADMIN_EMAIL, adds the rest of the roster by
// name (no emails, no codes), and prints the admin's first access code ONCE.
//
// Usage: DATABASE_URL=... CODE_PEPPER=... ADMIN_EMAIL=... npm run seed:admin -w apps/wwtb
// Refuses to run if an admin already exists. If the admin has lost their code and cannot sign in,
// run it with `-- --rotate` to rotate the code of the admin whose email is ADMIN_EMAIL.
import { openDb } from '../lib/db/index.ts';
import { migrate } from '../lib/db/migrate.ts';
import { addMember, issueCode } from '../lib/members.ts';
import { isPlausibleEmail, normalizeEmail } from '../lib/auth.ts';

const ROSTER: { name: string; hue: number; note?: string }[] = [
  { name: 'Jason', hue: 198 },
  { name: 'Jayce', hue: 262 },
  { name: 'Darris', hue: 158 },
  { name: 'Jay J', hue: 24, note: 'is this Jay Henry?' },
];

const url = process.env.DATABASE_URL;
const pepper = process.env.CODE_PEPPER ?? '';
const email = normalizeEmail(process.env.ADMIN_EMAIL ?? '');
if (!url || pepper.length < 32 || !isPlausibleEmail(email)) {
  console.error('Set DATABASE_URL, CODE_PEPPER (32+ characters) and ADMIN_EMAIL first.');
  process.exit(1);
}

const db = await openDb(url);
try {
  if (db.kind === 'pg') await migrate(db);
  const existing = await db.query<{ n: number }>(`select count(*)::int as n from members where role = 'admin'`);
  if (existing.rows[0]!.n > 0 && process.argv.includes('--rotate')) {
    const admin = (await db.query<{ id: number }>(`select id from members where role = 'admin' and email = $1`, [email])).rows[0];
    if (!admin) {
      console.error('No admin has that ADMIN_EMAIL. Nothing changed.');
      process.exitCode = 1;
    } else {
      const { code } = await issueCode(db, { adminId: null, memberId: admin.id, now: new Date(), pepper });
      console.log(`\n  New admin access code (shown once, not stored): ${code}\n`);
      console.log('The old code and every admin session stopped working.');
    }
  } else if (existing.rows[0]!.n > 0) {
    console.error('An admin already exists. Nothing changed. Use Rotate in the Admin screen, or run with -- --rotate.');
    process.exitCode = 1;
  } else {
    const now = new Date();
    const adminId = await addMember(db, { adminId: null, name: 'Jonathan', email, role: 'admin', hue: 330, now });
    for (const m of ROSTER) {
      const taken = await db.query(`select 1 from members where display_name = $1`, [m.name]);
      if (!taken.rowCount) await addMember(db, { adminId: null, name: m.name, email: '', note: m.note, hue: m.hue, now });
    }
    const { code } = await issueCode(db, { adminId: null, memberId: adminId, now, pepper });
    console.log('Admin created: Jonathan');
    console.log('Roster added by name: ' + ROSTER.map((m) => m.name).join(', ') + ' (add their emails in Admin).');
    console.log('');
    console.log(`  First access code (shown once, not stored): ${code}`);
    console.log('');
    console.log('Sign in with ADMIN_EMAIL and this code. If it is ever lost, run this script again with -- --rotate.');
  }
} finally {
  await db.close();
}
