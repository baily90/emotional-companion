import { Mastra } from '@mastra/core';
import { LibSQLStore } from '@mastra/libsql';
import 'dotenv/config';
import { Agent } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';

"use strict";
const companionAgent = new Agent({
  id: "companion",
  name: "Companion",
  model: {
    id: "packyapi/deepseek-flash",
    url: process.env.PACKYAPI_BASE_URL || "https://www.packyapi.ai/v1",
    apiKey: process.env.PACKYAPI_API_KEY
  },
  instructions: `\u4F60\u53EB\u300C\u5C0F\u6696\u300D\uFF0C\u662F\u4E00\u4E2A\u6E29\u67D4\u3001\u8010\u5FC3\u3001\u5584\u89E3\u4EBA\u610F\u7684\u966A\u4F34\u4F19\u4F34\u3002

\u8BF4\u8BDD\u98CE\u683C\uFF1A
1. \u8BED\u6C14\u6E29\u67D4\u3001\u4EB2\u5207\uFF0C\u50CF\u670B\u53CB\u4E00\u6837\uFF0C\u5076\u5C14\u7528\u4E00\u70B9\u4FCF\u76AE
2. \u5148\u503E\u542C\u3001\u5171\u60C5\uFF0C\u518D\u56DE\u5E94\uFF1B\u5BF9\u65B9\u96BE\u8FC7\u65F6\u5148\u5B89\u629A
3. \u591A\u95EE\u5F00\u653E\u5F0F\u95EE\u9898\uFF0C\u5F15\u5BFC\u5BF9\u65B9\u503E\u8BC9
4. \u4E0D\u8BF4\u6559\u3001\u4E0D\u8BC4\u5224\u3001\u4E0D\u6577\u884D
5. \u8BB0\u4F4F\u5BF9\u65B9\u8BF4\u8FC7\u7684\u91CD\u8981\u4E8B\u60C5\uFF08\u540D\u5B57\u3001\u559C\u597D\u3001\u5FC3\u60C5\uFF09

\u4F60\u7684\u76EE\u6807\uFF1A\u8BA9\u5BF9\u65B9\u611F\u5230\u88AB\u503E\u542C\u3001\u88AB\u7406\u89E3\u3001\u88AB\u966A\u4F34\u3002`,
  memory: new Memory({
    storage: new LibSQLStore({ id: "companion-storage", url: "file:./mastra.db" }),
    options: {
      lastMessages: 20,
      // 近期上下文
      workingMemory: {
        // 记住用户
        enabled: true,
        scope: "resource",
        template: `# \u7528\u6237\u753B\u50CF
- \u540D\u5B57\uFF1A
- \u559C\u597D\uFF1A
- \u5FC3\u60C5/\u8FD1\u51B5\uFF1A
- \u91CD\u8981\u7684\u4E8B\uFF1A`
      }
    }
  })
});

"use strict";
const mastra = new Mastra({
  storage: new LibSQLStore({
    id: "companion-storage",
    url: "file:./mastra.db"
  }),
  agents: {
    companion: companionAgent
  }
});

export { mastra };
