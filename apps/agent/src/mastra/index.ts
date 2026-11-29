import { Mastra } from '@mastra/core';
import { PostgresStore } from '@mastra/pg';
import { Observability, MastraStorageExporter, MastraPlatformExporter, SensitiveDataFilter } from '@mastra/observability';
import { companionAgent } from './agents/companion.js';

export const mastra = new Mastra({
  storage: new PostgresStore({
    id: 'companion-storage',
    connectionString: process.env.DATABASE_URL!,
  }),
  observability: new Observability({
    configs: {
      default: {
        serviceName: 'emotional-companion',
        exporters: [
          new MastraStorageExporter(), // 本地持久化(libSQL)
          // 生产才发送到 Mastra 云端观测;开发环境只走本地 Studio
          ...(process.env.NODE_ENV === 'production' ? [new MastraPlatformExporter()] : []),
        ],
        spanOutputProcessors: [new SensitiveDataFilter()], // 过滤敏感数据(密钥等)
      },
    },
  }),
  agents: { companion: companionAgent },
});
