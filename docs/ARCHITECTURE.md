# 架构说明(当前实现)

> 最后更新:2026-12。描述的是仓库里**已落地**的实现,不是 v0.1 规划稿。

## 1. 进程与职责

| 进程 | 端口 | 职责 |
|---|---|---|
| `apps/web`(Next.js) | 3000(生产容器内)/ 3001(宿主机映射) | 页面、登录、BFF(Route Handler)、MiniMax TTS 调用、SSE 编排 |
| `apps/agent`(Hono + Mastra) | 4112 | Agent 运行时、Mastra Server API、流式 ASR WebSocket 代理、记忆管理接口 |
| Mastra Studio(开发) | 4113 | Agent 调试/观测 |

Web 与 Agent 之间有两类通道:

1. **服务端 HTTP**:`MASTRA_API_URL=http://agent:4112`,`@mastra/client-js` 调用 agent/memory 标准 API;
2. **浏览器 WebSocket**:`NEXT_PUBLIC_AGENT_WS_URL` 直连 agent 的 `/api/ws/asr`。

## 2. 前端模块

```text
app/page.tsx                 # 组装层(布局 + 页面级状态)
hooks/
  useAuthGuard.ts            # 未登录跳转 /login
  useSessions.ts             # 会话列表:加载/新建/切换/删除
  useVoiceSession.ts         # 语音会话核心:采集、VAD、ASR、SSE、TTS、播放、打断
components/chat/
  ChatHeader.tsx
  MessageList.tsx            # 消息、实时字幕、流式回复、状态提示
  Composer.tsx               # 输入框 + 麦克风 + 发送
  SessionSidebar.tsx
  SettingsDrawer.tsx         # 昵称/性格/音色试听/记忆入口
  MemorySheet.tsx
lib/
  audio.ts                   # PCM 转换、RMS、重采样、base64、静音 WAV
  sentence.ts                # 流式切句器(线性、短句合并、长句兜底)
  sse.ts                     # SSE 解析(前后端共用,支持 abort)
  storage.ts                 # localStorage / 认证头 / 会话标题
  chat-types.ts              # Msg/Session/Settings/Mode/默认值
```

`useVoiceSession` 是唯一持有语音状态机的地方;页面只做组装。`page.tsx` 已从约 1050 行降到约 190 行。

## 3. 音频采集与 VAD

- **采集**:`getUserMedia` → `AudioContext({ sampleRate: 16000 })` → `AudioWorklet`
  - worklet(`public/worklets/pcm-capture.js`)在音频线程完成:重采样到 16kHz、40ms 聚合、Int16 转换、RMS 计算;
  - 每 40ms 向主线程 `postMessage({ pcm, rms })` 一次;
  - 不支持 AudioWorklet 时回退 `ScriptProcessorNode`,并用 `resampleTo16k()` 兜底;
  - AudioContext 未按 16kHz 创建(部分 Safari)时,worklet / 兜底路径都会重采样。
- **帧格式**:640 samples × 16bit = 1280 bytes(40ms),正好是讯飞单帧。
- **VAD**:基于 RMS 的显式状态机。

| 当前状态 | 条件 | 动作 | 下一状态 |
|---|---|---|---|
| `listening` | 连续约 360ms 有声 | 建立 ASR WS,补发 onset 缓存 | `speaking` |
| `speaking` | 静音 >1100ms 且语音 >400ms,或录音 >55s | 发送结束帧 | `thinking` |
| `thinking` | 收到 `final` | 发 `/api/voice` | `thinking`(等 LLM) |
| `thinking` | 收到 `done` 且有音频队列 | 播放 | `playing` |
| `playing` | 播放队列空 | `backToListening` | `listening`/`idle` |
| `playing`/`thinking` | 连续约 360ms 有声 | `bargeIn()`:停播、清队列、abort 请求、关 ASR,重新采集 | `speaking` |
| 任意 | 30s 无有效输入 | 关麦 | `idle` |

`onset` 缓存用于避免吞掉第一个字:确认"真的在说话"之前的音频帧先暂存,确认后连同当前帧一起补发。

## 4. 流式 ASR(讯飞 IAT)

- `apps/agent/src/xfyun.ts`
  - `buildAuthUrl()`:HMAC-SHA256 生成 `authorization/date/host`;
  - `createFrame()`:`common/business/data` 封装,`dwa=wpgs` 开启动态修正;
  - `parseResult()`:按 `sn` 存结果,`pgs=rpl` 时按 `rg` 范围置空旧结果再拼接。
- `apps/agent/src/server.ts` 的 `/api/ws/asr` 是纯转发:浏览器音频帧 → 讯飞;讯飞结果 → `ready/partial/final/error`。

## 5. 回复链路(`/api/voice`)

```text
POST /api/voice
  → JWT 解析手机号(resourceId)
  → Mastra agent.stream(system 人设 + user 文本, memory: { resource, thread })
  → parseSSE 读 agent 流
       text-delta → 立即 textDelta 事件
                 → splitter.push(delta) → TTS 队列
  → Semaphore(3) 并发合成,结果按 seq 排序
  → 同步 flush 剩余文本
  → 首次消息更新会话标题(isNewThread)
  → done
```

关键设计:

- **文字不被 TTS 阻塞**:`textDelta` 先发,TTS 异步合成;
- **并发 + 有序**:最多 3 个 MiniMax 请求同时在飞,`Map<seq, audio>` 保证按句序发送;
- **可中断**:`req.signal` abort 时 `parseSSE` cancel 上游 reader,停止 LLM 生成;
- **可降级**:单句 TTS 失败只丢该句音频,不中断回复;
- **可省钱**:`tts=false` 时完全不调用 MiniMax;
- **切句**:`lib/sentence.ts` 线性扫描;首句最短 4 字(更早出音),后续 6 字合并;超过 40 字按最后一个逗号兜底;剥离 Markdown 记号。

## 6. 播放

- 单例 `HTMLAudioElement` + FIFO 队列,逐句播放;
- 移动端首次用户手势播放静音 WAV 解锁自动播放;
- `play()` 失败也会推进队列,不会卡死;
- 新音频到达时若未在播放则立即开始。

## 7. 记忆

`apps/agent/src/mastra/agents/companion.ts`:

| 能力 | 配置 |
|---|---|
| 存储 | `PostgresStore`(`@mastra/pg`) |
| 向量 | `PgVector`,同一 `DATABASE_URL` |
| Embedding | SiliconFlow `BAAI/bge-m3` |
| 短期上下文 | `messageHistory.maxTokens: 8000` |
| 用户画像 | `workingMemory`,`scope: 'resource'`,模板:名字/喜好/心情近况/重要的事 |
| 长期记忆 | `semanticRecall`,`topK: 3`,`messageRange: 2`,`scope: 'resource'` |

隔离维度:`resourceId = 手机号`,`threadId = 会话 ID`。画像和语义记忆跨会话,消息历史按会话。

记忆管理接口(agent):

- `GET /api/memory/profile?resourceId=...`
- `POST /api/memory/clear`(清空 working memory + 该 resource 的向量)

Web 侧对应 `/api/memory/profile`、`/api/memory/clear`,会先校验 JWT 再转发。

## 8. 认证与会话

- `POST /api/auth/login`:手机号正则 + 固定密码 `123` → 7 天 JWT;
- 前端 `localStorage` 保存 token,请求带 `Authorization: Bearer`;
- 所有业务 Route Handler 用 `getPhoneFromRequest()` 解析手机号;
- 会话列表/历史/删除通过 `@mastra/client-js` 访问 agent memory;
- 新会话首条消息到达时,服务端用前 15 字设置标题。

## 9. 部署

- CI:`.github/workflows/deploy.yml`,push master 触发;先 `npm ci + typecheck + vitest`,再构建两个镜像推 ACR,最后 SSH 到 ECS 执行 compose。
- 镜像:多阶段 `node:22-alpine`;web 使用 Next standalone,并显式复制 `public/`(AudioWorklet 需要)。
- 编排:`docker-compose.prod.yml`;agent 加入外部网络 `mall_default` 直连共用 PostgreSQL;agent healthcheck 通过后 web 才启动。
- TLS/域名由仓库外的反向代理负责:应用统一走 `emotional.yanlong.ltd`;`/api/ws/asr` 由宿主 nginx 反代到 agent(4112),agent 不再单独暴露公网域名。

## 10. 已知技术债

1. **Agent 暴露面**:4112 端口及 `/api/ws/asr`、记忆接口没有鉴权,公网可达时可被滥用。建议只在内网暴露,或加 JWT + Origin 校验。
2. **认证**:固定密码 `123`;JWT 存 localStorage;无刷新/吊销机制。
3. **会话删除**:只校验登录,不校验 thread 归属。
4. **TTS**:仍是整句合成;若要进一步降首包,可评估 MiniMax 流式 TTS + Web Audio PCM 调度。
5. **切句**:中文标点为主,英文句号 `.` 未作为边界(避免误切小数/域名)。
