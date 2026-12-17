# Multi-stage production Dockerfile for W.A.T.C.H. v2.0 Next.js Web App
FROM node:22-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
RUN npm ci

FROM deps AS builder
COPY packages/shared-types packages/shared-types
COPY apps/web apps/web
RUN npm --prefix apps/web run build

FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared-types ./packages/shared-types
COPY --from=builder /app/apps/web ./apps/web

RUN mkdir -p /app/apps/web/storage/captures /app/apps/web/storage/uploads && \
    chown -R nextjs:nodejs /app/apps/web/storage

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["npm", "--prefix", "apps/web", "start"]

