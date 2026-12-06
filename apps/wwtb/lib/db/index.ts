// Database access. Server code only.
//
// Production: node-postgres against DATABASE_URL (the Supabase pooler URL).
// Tests and local development: PGlite (Postgres compiled to WASM, in process) running the same
// SQL migrations, selected with DATABASE_URL=pglite:memory or DATABASE_URL=pglite:<directory>.
import { migrate } from './migrate.ts';

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface Db extends Queryable {
  /** Runs fn inside BEGIN/COMMIT, rolling back if it throws. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Runs several statements with no parameters (migrations). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
  readonly kind: 'pg' | 'pglite';
}

export async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  const wrap = (q: { query: typeof pg.query }): Queryable => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await q.query<T>(sql, params as never[]);
      return { rows: r.rows, rowCount: r.rows.length || (r.affectedRows ?? 0) };
    },
  });
  const db: Db = {
    kind: 'pglite',
    ...wrap(pg),
    // PGlite has one connection and runs a transaction exclusively, so concurrent callers queue.
    tx: (fn) => pg.transaction((t) => fn(wrap(t))),
    exec: async (sql) => {
      await pg.exec(sql);
    },
    close: () => pg.close(),
  };
  await migrate(db);
  return db;
}

export async function openPg(connectionString: string, opts: { max?: number } = {}): Promise<Db> {
  const { default: pgmod } = await import('pg');
  const url = new URL(connectionString);
  const local = ['localhost', '127.0.0.1', '::1', ''].includes(url.hostname) || url.searchParams.has('host');
  url.searchParams.delete('sslmode');
  const ca = process.env.DATABASE_CA_CERT;
  const pool = new pgmod.Pool({
    connectionString: url.toString(),
    max: opts.max ?? 3,
    idleTimeoutMillis: 10_000,
    // Supabase requires TLS. With DATABASE_CA_CERT set the server certificate is verified against it.
    ssl: local ? undefined : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
  });
  const db: Db = {
    kind: 'pg',
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await pool.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const out = await fn({
          async query<T>(sql: string, params: unknown[] = []) {
            const r = await client.query(sql, params);
            return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
          },
        });
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    async exec(sql) {
      await pool.query(sql);
    },
    close: () => pool.end(),
  };
  return db;
}

export async function openDb(databaseUrl: string): Promise<Db> {
  if (databaseUrl === 'pglite:memory') return openPglite();
  if (databaseUrl.startsWith('pglite:')) return openPglite(databaseUrl.slice('pglite:'.length));
  return openPg(databaseUrl);
}

const g = globalThis as unknown as { __wwtbDb?: { url: string; db: Promise<Db> } };

/** The app's shared connection, opened on first use from DATABASE_URL. */
export function getDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!g.__wwtbDb || g.__wwtbDb.url !== url) {
    const db = openDb(url);
    g.__wwtbDb = { url, db };
    db.catch(() => {
      if (g.__wwtbDb?.db === db) g.__wwtbDb = undefined;
    });
  }
  return g.__wwtbDb.db;
}
