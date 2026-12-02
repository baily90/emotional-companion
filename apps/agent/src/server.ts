import 'dotenv/config';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { createNodeWebSocket } from '@hono/node-ws';
import { type HonoBindings, type HonoVariables, MastraServer } from '@mastra/hono';
import WebSocket from 'ws';
import { mastra } from './mastra/index.js';
import { buildAuthUrl, createFrame, parseResult } from './xfyun.js';

const app = new Hono<{ Bindings: HonoBindings; Variables: HonoVariables }>();

// CORS:反射式(具体 origin + credentials + 反射请求 header),兼容 Studio 的任意自定义 header
const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:4113,http://localhost:3000').split(',').map((s) => s.trim());
app.use('*', async (c, next) => {
  const origin = c.req.header('Origin');
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Access-Control-Allow-Credentials', 'true');
    c.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    const reqHeaders = c.req.header('Access-Control-Request-Headers');
    if (reqHeaders) c.header('Access-Control-Allow-Headers', reqHeaders);
    c.header('Access-Control-Max-Age', '86400');
    c.header('Vary', 'Origin');
  }
  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204);
  }
  await next();
});

// 健康检查(Studio 连接探测用)
app.get('/', (c) => c.json({ status: 'ok', service: 'emotional-companion' }));

// 记忆管理:读取用户画像(workingMemory)
app.get('/api/memory/profile', async (c) => {
  const resourceId = c.req.query('resourceId');
  if (!resourceId) return c.json({ error: '缺少 resourceId' }, 400);
  try {
    const agent = mastra.getAgent('companion');
    const memory = await agent.getMemory();
    const wm = await memory?.getWorkingMemory({ threadId: resourceId, resourceId });
    return c.json({ memory: wm || '' });
  } catch (e: any) {
    return c.json({ error: e?.message || '读取失败' }, 500);
  }
});

// 记忆管理:清除画像 + 长期记忆向量
app.post('/api/memory/clear', async (c) => {
  let resourceId: string;
  try { const b = await c.req.json(); resourceId = b.resourceId; } catch { return c.json({ error: '请求体错误' }, 400); }
  if (!resourceId) return c.json({ error: '缺少 resourceId' }, 400);
  try {
    const agent = mastra.getAgent('companion');
    const memory = await agent.getMemory();
    if (memory) {
      await memory.updateWorkingMemory({ threadId: resourceId, resourceId, workingMemory: '' });
      const vec = (memory as any).vector;
      if (vec?.deleteVectors) {
        const indexes = await vec.listIndexes();
        for (const idx of indexes) {
          try { await vec.deleteVectors({ indexName: idx, filter: { resource_id: resourceId } }); } catch {}
        }
      }
    }
    return c.json({ ok: true });
  } catch (e: any) {
    return c.json({ error: e?.message || '清除失败' }, 500);
  }
});

const server = new MastraServer({ app, mastra });
await server.init();

const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app });

// 流式 ASR WebSocket:前端音频帧 → 转发讯飞 → 识别结果回推前端
app.get('/api/ws/asr', upgradeWebSocket(() => {
  let xf: WebSocket | null = null;
  const iatResult: (string | null)[] = []; // 官方动态修正:按 sn 索引存文本,rpl 用 rg 置空被替换的结果
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    try { xf?.close(); } catch {}
  };

  return {
    onOpen(_evt, ws) {
      xf = new WebSocket(buildAuthUrl());
      xf.on('open', () => ws.send(JSON.stringify({ type: 'ready' })));
      xf.on('message', (raw) => {
        let msg: any;
        try { msg = JSON.parse(raw.toString()); } catch { return; }
        if (msg.code !== 0) {
          ws.send(JSON.stringify({ type: 'error', error: `讯飞错误 ${msg.code}: ${msg.message}` }));
          return;
        }
        const { text, pgs, rg, sn, status } = parseResult(msg);
        // 讯飞官方动态修正算法:rpl 只替换 rg 范围内的结果,分句时不会把前半句覆盖掉
        iatResult[sn!] = text;
        if (pgs === 'rpl' && Array.isArray(rg)) {
          for (const i of rg) iatResult[i] = null;
        }
        const acc = iatResult.filter(Boolean).join('');

        if (status === 2) {
          ws.send(JSON.stringify({ type: 'final', text: acc }));
          close();
        } else {
          ws.send(JSON.stringify({ type: 'partial', text: acc }));
        }
      });
      xf.on('error', (e) => {
        ws.send(JSON.stringify({ type: 'error', error: e.message }));
        close();
      });
      xf.on('close', close);
    },
    onMessage(evt, ws) {
      let msg: any;
      try { msg = JSON.parse(evt.data.toString()); } catch { return; }
      if (msg.type === 'audio' && xf && xf.readyState === WebSocket.OPEN) {
        xf.send(createFrame(process.env.XFYUN_APP_ID!, msg.status, msg.audio || ''));
      }
    },
    onClose() {
      close();
    },
  };
}));

const httpServer = serve({ fetch: app.fetch, port: 4112 });
injectWebSocket(httpServer);
console.log('> 情感陪伴 agent 服务:http://localhost:4112(含 /api/ws/asr 流式 ASR)');
