// Starts a throwaway Postgres server from the system binaries, if they are installed, so the
// concurrency tests can also run with genuinely parallel connections.
import { execFileSync, spawnSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openPg, type Db } from '../lib/db/index.ts';
import { migrate } from '../lib/db/migrate.ts';

export interface RealPg {
  freshDb(): Promise<Db>;
  stop(): Promise<void>;
}

function findBin(): string | null {
  if (process.env.PGBIN && existsSync(path.join(process.env.PGBIN, 'initdb'))) return process.env.PGBIN;
  const base = '/usr/lib/postgresql';
  if (!existsSync(base)) return null;
  const versions = readdirSync(base).sort((a, b) => Number(b) - Number(a));
  for (const v of versions) {
    const bin = path.join(base, v, 'bin');
    if (existsSync(path.join(bin, 'initdb'))) return bin;
  }
  return null;
}

export async function startRealPostgres(): Promise<RealPg | null> {
  if (process.env.WWTB_SKIP_REAL_PG) return null;
  const bin = findBin();
  if (!bin) return null;
  const work = mkdtempSync(path.join(tmpdir(), 'wwtb-pg-'));
  const data = path.join(work, 'data');
  const port = 55000 + Math.floor(Math.random() * 4000);
  const asRoot = process.getuid?.() === 0;
  const run = (cmd: string, args: string[]) => {
    if (asRoot) return execFileSync('runuser', ['-u', 'postgres', '--', path.join(bin, cmd), ...args], { stdio: 'pipe' });
    return execFileSync(path.join(bin, cmd), args, { stdio: 'pipe' });
  };
  try {
    if (asRoot) {
      const uid = Number(execFileSync('id', ['-u', 'postgres']).toString().trim());
      const gid = Number(execFileSync('id', ['-g', 'postgres']).toString().trim());
      chownSync(work, uid, gid);
    }
    run('initdb', ['-D', data, '-U', 'postgres', '--auth=trust']);
    run('pg_ctl', ['-D', data, '-o', `-p ${port} -k ${work} -c listen_addresses=127.0.0.1 -c max_connections=50`, '-l', path.join(work, 'pg.log'), 'start', '-w']);
  } catch {
    rmSync(work, { recursive: true, force: true });
    return null;
  }
  let n = 0;
  const admin = await openPg(`postgres://postgres@127.0.0.1:${port}/postgres`, { max: 1 });
  const opened: Db[] = [];
  return {
    async freshDb() {
      const name = `wwtb_test_${process.pid}_${n++}`;
      await admin.query(`create database ${name}`);
      const db = await openPg(`postgres://postgres@127.0.0.1:${port}/${name}`, { max: 10 });
      await migrate(db);
      opened.push(db);
      return db;
    },
    async stop() {
      await admin.close().catch(() => {});
      if (asRoot) spawnSync('runuser', ['-u', 'postgres', '--', path.join(bin, 'pg_ctl'), '-D', data, 'stop', '-m', 'immediate']);
      else spawnSync(path.join(bin, 'pg_ctl'), ['-D', data, 'stop', '-m', 'immediate']);
      rmSync(work, { recursive: true, force: true });
    },
  };
}
