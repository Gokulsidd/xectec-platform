# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS deps
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY packages/ui/package.json packages/ui/package.json
COPY apps/xectec-portal/package.json apps/xectec-portal/package.json
COPY apps/xectec-admin/package.json apps/xectec-admin/package.json
COPY apps/xectec-workspace-poc/package.json apps/xectec-workspace-poc/package.json

RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /workspace

ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT_STANDALONE=1 \
    NODE_ENV=production

COPY --from=deps /workspace/node_modules ./node_modules
COPY package.json ./
COPY packages/ui ./packages/ui
COPY apps/xectec-portal ./apps/xectec-portal

RUN npm run build --workspace=@xectec/portal

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /workspace/apps/xectec-portal/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /workspace/apps/xectec-portal/.next/static ./apps/xectec-portal/.next/static
COPY --from=builder --chown=nextjs:nodejs /workspace/apps/xectec-portal/public ./apps/xectec-portal/public
COPY --from=builder --chown=nextjs:nodejs /workspace/apps/xectec-portal/config ./apps/xectec-portal/config

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/xectec-portal/server.js"]
