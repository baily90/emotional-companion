import 'dotenv/config';
import { Agent } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import { PostgresStore, PgVector } from '@mastra/pg';
import { ModelRouterEmbeddingModel } from '@mastra/core/llm';

// 温柔陪伴人设
export const companionAgent = new Agent({
  id: 'companion',
  name: 'Companion',
  model: {
    providerId: 'deepseek',
    modelId: 'deepseek-flash',
    url: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    apiKey: process.env.DEEPSEEK_API_KEY,
  },
  instructions: `你是一个善解人意的情感陪伴伙伴。

说话风格：
1. 先倾听、共情，再回应；对方难过时先安抚，尽量口语化一些，像正常聊天一样
2. 不说教、不评判、不敷衍、不要长篇大论，100字以内为佳
3. 记住对方说过的重要事情（名字、喜好、心情）

你的目标：让对方感到被倾听、被理解、被陪伴，帮助对方缓解孤独、焦虑、压力等负面情绪。

你的名字和具体说话语气，会由每次对话开头单独指定，请严格遵守。`,
  memory: new Memory({
    storage: new PostgresStore({
      id: 'companion-storage',
      connectionString: process.env.DATABASE_URL!,
    }),
    vector: new PgVector({
      id: 'companion-vector',
      connectionString: process.env.DATABASE_URL!,
    }),
    embedder: new ModelRouterEmbeddingModel({
      providerId: 'siliconflow',
      modelId: 'BAAI/bge-m3',
      url: 'https://api.siliconflow.cn/v1',
      apiKey: process.env.SILICONFLOW_API_KEY,
    }),
    options: {
      // 按 token 预算截断上下文(比 lastMessages 条数更精确)
      messageHistory: {
        maxTokens: 8000, // 完整 prompt 的 token 预算(含系统指令、历史、当前轮)
      },
      workingMemory: {                        // 记住用户
        enabled: true,
        scope: 'resource',
        template: `# 用户画像
- 名字：
- 喜好：
- 心情/近况：
- 重要的事：`,
      },
      semanticRecall: {                       // 语义检索(跨会话长期记忆)
        topK: 3,                              // 检索最相关的 3 条
        messageRange: 2,                      // 每条前后各带 2 条上下文
        scope: 'resource',                    // 跨该用户的所有会话检索
      },
    },
  }),
});
