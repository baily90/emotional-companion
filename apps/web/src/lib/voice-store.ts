// 克隆音色元数据存储(仅服务端使用)
//
// 生产:复用 agent 的 PostgreSQL(DATABASE_URL),同一用户可以跨设备看到自己的音色。
// 本地:没有 DATABASE_URL 时退化为 JSON 文件,方便不起数据库也能开发。
//
// 注意:这里只存元数据;音频样本不落盘(隐私 + 存储成本),
// MiniMax 侧只保留 file_id / voice_id。

import { promises as fs } from 'node:fs';
import path from 'node:path';

export type ClonedVoice = {
  id: string;
  name: string;
  createdAt: string; // ISO
  activatedAt: string | null;
};

type StoredVoice = ClonedVoice & { phone: string };

export function maxClonedVoices(): number {
  const n = Number(process.env.MAX_CLONED_VOICES_PER_USER);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 3;
}

// 账号级槽位上限(MiniMax 套餐限制)。不配置则不限制,只受每用户上限约束。
export function maxClonedVoicesTotal(): number | null {
  const n = Number(process.env.MAX_CLONED_VOICES_TOTAL);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

function usePostgres(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

// ===== PostgreSQL =====

type PgPool = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }>;
  on: (event: string, cb: (e: Error) => void) => void;
};

let pool: PgPool | null = null;
let schemaReady: Promise<void> | null = null;

async function pgPool(): Promise<PgPool> {
  if (pool) return pool;
  const { Pool } = await import('pg');
  const p = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 4,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  p.on('error', (e: Error) => console.error('[voice-store] pg pool error:', e.message));
  pool = p as unknown as PgPool;
  return pool;
}

function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const p = await pgPool();
      await p.query(`
        CREATE TABLE IF NOT EXISTS cloned_voices (
          voice_id TEXT PRIMARY KEY,
          phone TEXT NOT NULL,
          name TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          activated_at TIMESTAMPTZ
        )
      `);
      await p.query(`CREATE INDEX IF NOT EXISTS cloned_voices_phone_idx ON cloned_voices (phone)`);
    })().catch((e) => {
      schemaReady = null; // 下次请求重试
      throw e;
    });
  }
  return schemaReady;
}

function rowToVoice(row: any): ClonedVoice {
  return {
    id: row.voice_id,
    name: row.name,
    createdAt: new Date(row.created_at).toISOString(),
    activatedAt: row.activated_at ? new Date(row.activated_at).toISOString() : null,
  };
}

// ===== JSON 文件(本地开发兜底) =====

let fileChain: Promise<unknown> = Promise.resolve();

function storePath(): string {
  return process.env.VOICE_STORE_PATH || path.join(process.cwd(), '.data', 'cloned-voices.json');
}

function withFile<T>(fn: () => Promise<T>): Promise<T> {
  const run = fileChain.then(fn, fn);
  fileChain = run.catch(() => undefined);
  return run;
}

async function readFileRows(): Promise<StoredVoice[]> {
  try {
    const raw = await fs.readFile(storePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredVoice[]) : [];
  } catch {
    return [];
  }
}

async function writeFileRows(rows: StoredVoice[]): Promise<void> {
  const file = storePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(rows, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

// ===== 对外接口 =====

export async function listVoices(phone: string): Promise<ClonedVoice[]> {
  if (usePostgres()) {
    await ensureSchema();
    const p = await pgPool();
    const { rows } = await p.query(
      `SELECT voice_id, name, created_at, activated_at FROM cloned_voices WHERE phone = $1 ORDER BY created_at DESC`,
      [phone],
    );
    return rows.map(rowToVoice);
  }
  return withFile(async () => {
    const rows = await readFileRows();
    return rows
      .filter((v) => v.phone === phone)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(({ phone: _phone, ...v }) => v);
  });
}

export async function countVoices(phone: string): Promise<number> {
  if (usePostgres()) {
    await ensureSchema();
    const p = await pgPool();
    const { rows } = await p.query(`SELECT COUNT(*)::int AS n FROM cloned_voices WHERE phone = $1`, [phone]);
    return rows[0]?.n ?? 0;
  }
  return withFile(async () => (await readFileRows()).filter((v) => v.phone === phone).length);
}

export async function countAllVoices(): Promise<number> {
  if (usePostgres()) {
    await ensureSchema();
    const p = await pgPool();
    const { rows } = await p.query(`SELECT COUNT(*)::int AS n FROM cloned_voices`);
    return rows[0]?.n ?? 0;
  }
  return withFile(async () => (await readFileRows()).length);
}

export async function ownsVoice(phone: string, voiceId: string): Promise<boolean> {
  if (usePostgres()) {
    await ensureSchema();
    const p = await pgPool();
    const { rows } = await p.query(
      `SELECT 1 FROM cloned_voices WHERE phone = $1 AND voice_id = $2 LIMIT 1`,
      [phone, voiceId],
    );
    return rows.length > 0;
  }
  return withFile(async () => (await readFileRows()).some((v) => v.phone === phone && v.id === voiceId));
}

export async function addVoice(phone: string, voice: { id: string; name: string }): Promise<ClonedVoice> {
  const createdAt = new Date().toISOString();
  if (usePostgres()) {
    await ensureSchema();
    const p = await pgPool();
    const { rows } = await p.query(
      `INSERT INTO cloned_voices (voice_id, phone, name) VALUES ($1, $2, $3)
       RETURNING voice_id, name, created_at, activated_at`,
      [voice.id, phone, voice.name],
    );
    return rowToVoice(rows[0]);
  }
  return withFile(async () => {
    const rows = await readFileRows();
    if (rows.some((v) => v.id === voice.id)) throw new Error('音色 ID 已存在');
    rows.push({ id: voice.id, phone, name: voice.name, createdAt, activatedAt: null });
    await writeFileRows(rows);
    return { id: voice.id, name: voice.name, createdAt, activatedAt: null };
  });
}

export async function markActivated(voiceId: string): Promise<void> {
  if (usePostgres()) {
    await ensureSchema();
    const p = await pgPool();
    await p.query(`UPDATE cloned_voices SET activated_at = NOW() WHERE voice_id = $1`, [voiceId]);
    return;
  }
  await withFile(async () => {
    const rows = await readFileRows();
    let changed = false;
    for (const v of rows) {
      if (v.id === voiceId) {
        v.activatedAt = new Date().toISOString();
        changed = true;
      }
    }
    if (changed) await writeFileRows(rows);
  });
}

export async function removeVoice(phone: string, voiceId: string): Promise<boolean> {
  if (usePostgres()) {
    await ensureSchema();
    const p = await pgPool();
    const { rows } = await p.query(
      `DELETE FROM cloned_voices WHERE phone = $1 AND voice_id = $2 RETURNING voice_id`,
      [phone, voiceId],
    );
    return rows.length > 0;
  }
  return withFile(async () => {
    const rows = await readFileRows();
    const next = rows.filter((v) => !(v.phone === phone && v.id === voiceId));
    if (next.length === rows.length) return false;
    await writeFileRows(next);
    return true;
  });
}
