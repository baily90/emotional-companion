import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { addVoice, countVoices, listVoices, markActivated, ownsVoice, removeVoice } from './voice-store';

let dir = '';
let prevDb: string | undefined;
let prevPath: string | undefined;

beforeAll(async () => {
  prevDb = process.env.DATABASE_URL;
  prevPath = process.env.VOICE_STORE_PATH;
  delete process.env.DATABASE_URL; // 强制走 JSON 文件分支
  dir = await mkdtemp(path.join(os.tmpdir(), 'voice-store-'));
  process.env.VOICE_STORE_PATH = path.join(dir, 'voices.json');
});

afterAll(async () => {
  if (prevDb === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = prevDb;
  if (prevPath === undefined) delete process.env.VOICE_STORE_PATH;
  else process.env.VOICE_STORE_PATH = prevPath;
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('voice-store(file)', () => {
  it('按手机号隔离,支持增删与激活状态', async () => {
    const a = await addVoice('13800000001', { id: 'v111111111111111111111111', name: '我的声音' });
    expect(a.activatedAt).toBeNull();

    await addVoice('13800000002', { id: 'v222222222222222222222222', name: '另一个' });

    expect(await countVoices('13800000001')).toBe(1);
    expect((await listVoices('13800000001')).map((v) => v.id)).toEqual(['v111111111111111111111111']);
    expect(await ownsVoice('13800000001', 'v111111111111111111111111')).toBe(true);
    expect(await ownsVoice('13800000002', 'v111111111111111111111111')).toBe(false);

    await markActivated('v111111111111111111111111');
    const list = await listVoices('13800000001');
    expect(list[0].activatedAt).not.toBeNull();

    expect(await removeVoice('13800000002', 'v111111111111111111111111')).toBe(false);
    expect(await removeVoice('13800000001', 'v111111111111111111111111')).toBe(true);
    expect(await countVoices('13800000001')).toBe(0);
  });
});
