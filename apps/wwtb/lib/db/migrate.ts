import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Db } from './index.ts';

// Read from disk at runtime. Only PGlite (tests, local dev) migrates automatically; production runs
// `npm run db:migrate` or the SQL editor, so the files need not be bundled.
export const MIGRATIONS_DIR = path.join(/*turbopackIgnore: true*/ process.env.WWTB_APP_DIR ?? process.cwd(), 'supabase', 'migrations');

export function migrationFiles(dir = MIGRATIONS_DIR): { name: string; sql: string }[] {
  return readdirSync(/*turbopackIgnore: true*/ dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(/*turbopackIgnore: true*/ path.join(dir, name), 'utf8') }));
}

/** Applies every migration not yet recorded in schema_migrations, each in its own transaction. */
export async function migrate(db: Db, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db.exec(`
    create table if not exists schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    );
    alter table schema_migrations enable row level security;
  `);
  const done = new Set(
    (await db.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name),
  );
  const applied: string[] = [];
  for (const m of migrationFiles(dir)) {
    if (done.has(m.name)) continue;
    await db.exec(`begin;\n${m.sql}\n;insert into schema_migrations (name) values ('${m.name.replace(/'/g, "''")}');\ncommit;`);
    applied.push(m.name);
  }
  return applied;
}
