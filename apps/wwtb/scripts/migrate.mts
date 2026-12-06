// Applies the SQL migrations in supabase/migrations to DATABASE_URL.
// Usage: DATABASE_URL=postgres://... npm run db:migrate -w apps/wwtb
import { openDb } from '../lib/db/index.ts';
import { migrate } from '../lib/db/migrate.ts';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL first.');
  process.exit(1);
}
const db = await openDb(url);
try {
  const applied = await migrate(db);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
} finally {
  await db.close();
}
