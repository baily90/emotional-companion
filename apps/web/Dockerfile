# ===== 构建阶段 =====
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# 构建时注入浏览器直连的 WS 地址(生产域名)
ARG NEXT_PUBLIC_AGENT_WS_URL
ENV NEXT_PUBLIC_AGENT_WS_URL=${NEXT_PUBLIC_AGENT_WS_URL}
RUN npm run build

# ===== 运行阶段(standalone 输出,镜像小)=====
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
# AudioWorklet 等静态资源:standalone 不会自动带上 public/
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["node", "server.js"]
