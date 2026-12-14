# 小暖 · 情感陪伴智能体

> 一个网页版的情感陪伴型语音对话 agent:会聊天、有记忆、能打断。

## 这是什么

一个「会聊天、有记忆、有温度」的陪伴型 AI。你对着它说话,它用自然的语音回你;它会记住你的喜好、情绪、说过的事;支持音色/性格切换和语音打断。

核心能力:

- **流式语音对话**:讯飞流式 ASR → DeepSeek 流式回复 → MiniMax 分句 TTS,边说边播
- **语音打断(barge-in)**:播放/思考中直接开口,会停止播放并中止上游 LLM 生成
- **长期记忆**:用户画像(working memory)+ 跨会话语义检索(semantic recall)+ 会话历史
- **多会话 / 多用户**:JWT 登录,按手机号隔离会话与记忆
- **可调人设**:昵称、三种语气、12 种音色(支持试听)

## 架构

```text
┌──────────────────────────────┐        ┌───────────────────────────────┐
│  浏览器 (apps/web)            │        │  Agent 服务 (apps/agent)       │
│  Next.js 14 App Router       │        │  Hono + @hono/node-ws          │
│  React 18 + AudioWorklet     │        │  Mastra Agent 运行时           │
│                              │        │                               │
│  Web Audio 采集 → VAD        │──WS───▶│  /api/ws/asr ──▶ 讯飞 IAT     │
│                              │        │                               │
│  fetch /api/voice (SSE) ◀────│──HTTP─▶│  MastraServer(agent stream)   │
│   └ 逐句音频队列播放          │        │    ├ LLM: DeepSeek(中转)       │
│                              │        │    ├ Memory: PG + PgVector     │
│  /api/* (Next Route Handler) │        │    └ Embedding: SiliconFlow    │
└──────────┬───────────────────┘        └──────────────┬────────────────┘
           │ MiniMax TTS (web 服务端调用)                 │
           ▼                                            ▼
     api.minimax.cn                              PostgreSQL(与 mall 共用实例)
```

一次完整语音对话:

1. AudioWorklet 以 16kHz 采集,算 RMS 做 VAD;
2. 检测到开口后建立 WS 到 agent,音频帧转发讯飞;
3. `partial`/`final` 实时回推,前端上字幕;
4. `final` 文本 POST 到 `/api/voice`(SSE);
5. Next 服务端调 Mastra agent 流式生成 → 切句 → 并发 MiniMax 合成 → 按序推音频;
6. 浏览器排队播放;播放中检测到人声则打断并重新录音。

详细设计见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 前端 | Next.js 14(App Router)、React 18、TypeScript | `output: 'standalone'` |
| 样式 | 原生 CSS 变量 + 内联样式(新拟态) | 无 UI 框架 |
| Agent | Mastra 1.x + Hono + `@hono/node-ws` | `apps/agent` 独立服务,4112 |
| LLM | DeepSeek(`deepseek-flash`) | 官方 API,OpenAI 兼容 |
| ASR | 讯飞 IAT WebSocket | `wpgs` 动态修正 |
| TTS | MiniMax `speech-2.8-turbo` | 服务端分句合成,24kHz mp3 |
| 记忆 | `@mastra/memory` + PostgreSQL + PgVector | SiliconFlow `BAAI/bge-m3` embedding |
| 认证 | JWT(`jsonwebtoken`) | 手机号 + 临时固定密码 `123` |
| 测试 | Vitest | 纯函数单测(切句/SSE/音频) |
| 部署 | Docker + GitHub Actions + 阿里云 ACR/ECS | push master 自动构建部署 |

## 目录结构

```text
emotional-companion/
├── apps/
│   ├── agent/                  # Mastra agent + 流式 ASR 代理
│   │   └── src/
│   │       ├── server.ts       # Hono 入口、ASR WebSocket、记忆接口
│   │       ├── xfyun.ts        # 讯飞鉴权/帧封装/结果解析
│   │       └── mastra/         # Agent、Memory、Observability 配置
│   └── web/                    # Next.js 前端 + BFF
│       ├── public/worklets/    # AudioWorklet(16k PCM 采集)
│       └── src/
│           ├── app/            # 页面 + /api Route Handler
│           ├── components/chat # 聊天 UI 组件
│           ├── hooks/          # useVoiceSession / useSessions / useAuthGuard
│           └── lib/            # 切句、SSE、音频、存储、类型
├── docs/                       # 需求/计划/任务(历史规划稿)+ 架构说明
├── docker-compose.prod.yml
└── .github/workflows/deploy.yml
```

## 本地开发

### 前置

- Node.js >= 22、npm 10+
- 一个可用的 PostgreSQL(Agent 的表由 Mastra 自动创建)
- 讯飞 / MiniMax / SiliconFlow / DeepSeek 的密钥

### 1. Agent 环境变量

在 `apps/agent/.env` 写入:

```bash
DATABASE_URL=postgresql://user:pass@localhost:5432/emotional_companion
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_API_KEY=xxx
SILICONFLOW_API_KEY=xxx          # 长期记忆 embedding
XFYUN_APP_ID=xxx
XFYUN_API_KEY=xxx
XFYUN_API_SECRET=xxx
CORS_ORIGINS=http://localhost:3000,http://localhost:4113
```

### 2. 启动 Agent

```bash
cd apps/agent
npm ci
npm run dev          # http://localhost:4112
# 可选:npm run studio 启动 Mastra Studio(4113)
```

### 3. Web 环境变量与启动

在 `apps/web/.env.local` 写入:

```bash
MASTRA_API_URL=http://localhost:4112
JWT_SECRET=dev-secret-change-me
MINIMAX_GROUP_ID=xxx
MINIMAX_API_KEY=xxx
# 克隆音色元数据(跨设备同步)。不配则退化为本地 .data/cloned-voices.json
# DATABASE_URL=postgresql://user:pass@localhost:5432/emotional_companion
# 可选
# MINIMAX_API_BASE=https://api.minimax.cn
# MINIMAX_TTS_MODEL=speech-2.8-turbo
# MINIMAX_CLONE_MODEL=speech-2.8-turbo
# MAX_CLONED_VOICES_PER_USER=3
# MAX_CLONED_VOICES_TOTAL=3   # MiniMax 账号级槽位上限
# 可选:默认 ws://localhost:4112/api/ws/asr
# NEXT_PUBLIC_AGENT_WS_URL=ws://localhost:4112/api/ws/asr
```

```bash
cd apps/web
npm ci
npm run dev          # http://localhost:3000
```

登录:任意合法手机号 + 密码 `123`(临时方案)。

### 常用命令

```bash
cd apps/web && npm run typecheck   # 类型检查
cd apps/web && npm test            # 单元测试
cd apps/web && npm run build       # 生产构建
cd apps/agent && npm run typecheck
```

## 接口协议

### `WS /api/ws/asr`(agent)

前端 → 后端:

```json
{ "type": "audio", "status": 0, "audio": "<base64 PCM>" }
```

`status`:0 首帧 / 1 中间帧 / 2 结束帧。每帧 1280 字节(40ms @16kHz 16bit)。

后端 → 前端:

| type | 说明 |
|---|---|
| `ready` | 讯飞握手完成,可以开始发音频 |
| `partial` | 增量识别结果 |
| `final` | 最终结果(status=2) |
| `error` | 识别错误 |

### `POST /api/voice`(web,SSE)

请求体:

```json
{
  "text": "用户说的话",
  "thread": "会话 ID",
  "nickname": "小暖",
  "tone": "gentle | playful | tsundere",
  "voiceId": "female-shaonv",
  "tts": true,
  "isNewThread": false
}
```

响应 `text/event-stream`,事件:

| type | 说明 |
|---|---|
| `recognized` | 回显识别文本 |
| `textDelta` | LLM 文本增量(立即转发) |
| `sentence` | `{ seq, text, audio }`,一句完整 TTS 音频(base64 mp3) |
| `notice` | `{ message }`,非致命提示(如克隆音色失效已回退默认) |
| `done` | 本轮结束 |
| `error` | 处理失败 |

`tts: false` 时服务端跳过 TTS,只发文本事件;`isNewThread: true` 时用首条消息设置会话标题。
`voiceId` 可以是系统音色,也可以是当前用户创建的克隆音色;克隆音色不属于该用户时自动回退默认音色。

### `GET/POST/DELETE /api/voice/clone`(web)

克隆音色管理(按登录手机号隔离):

- `GET` → `{ voices: [{ id, name, createdAt, activatedAt }], used, limit }`
- `POST`(multipart):`audio`(wav/mp3/m4a,10s~5min,≤20MB)、`name`、`consent=1` → `{ voice, demoAudio }`
- `DELETE ?voiceId=xxx` → `{ ok: true }`

`POST` 内部转发 MiniMax `/v1/files/upload` + `/v1/voice_clone`;克隆本身不扣费,
首次用该音色做真实 T2A(试听或聊天)时才触发音色费用。MiniMax 侧音色若 7 天未被使用会被删除,
服务端在 TTS 失败时会回退默认音色并清理本地记录。

## 部署

- push 到 `master` → GitHub Actions 先跑类型检查/单测,再构建 `agent`/`web` 两个镜像推送到阿里云 ACR → SSH 到 ECS 执行 `docker compose pull && up -d`。
- 服务器上准备 `/srv/emotional-companion/.env.prod`(字段见 `.env.prod.example`)。
- 需要的 GitHub Secrets:`ACR_USER`、`ACR_PASS`、`ECS_HOST`、`ECS_SSH_KEY`。
- Web 构建时通过 `--build-arg NEXT_PUBLIC_AGENT_WS_URL=wss://.../api/ws/asr` 注入浏览器直连地址。

## 文档

| 文档 | 说明 |
|---|---|
| [架构说明](docs/ARCHITECTURE.md) | 当前实现的模块、状态机、协议与数据流 |
| [需求文档](docs/01-需求文档.md) | 历史规划稿(v0.1) |
| [实施计划](docs/02-实施计划.md) | 历史技术选型与阶段计划(v0.1) |
| [任务清单与里程碑](docs/03-任务清单与里程碑.md) | 历史任务拆分(v0.1) |

## 已知限制

- 登录使用固定密码 `123`,仅适合内测;上线前需换成验证码/真实密码。
- Agent 的接口目前无鉴权:4112 只绑 `127.0.0.1`,浏览器经 `emotional.yanlong.ltd/api/ws/asr` 反代访问,记忆接口不对外;仍建议后续加 JWT / Origin 校验。
- 语音链路目前是"整句 TTS",尚未做流式 PCM 合成。
- 生产域名与 TLS 由仓库外的反向代理负责(`emotional.yanlong.ltd`)。
