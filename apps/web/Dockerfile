FROM node:20-bookworm-slim AS base
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile

FROM dependencies AS builder
COPY . .
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ARG RUST_API_URL
ENV RUST_API_URL=${RUST_API_URL}
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS=--max-old-space-size=1536
RUN pnpm --filter @autojj/web build

FROM node:20-bookworm-slim AS runner
WORKDIR /workspace
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS=--max-old-space-size=768
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nextjs \
    && useradd --system --uid 1001 --gid nextjs nextjs

COPY --from=builder --chown=nextjs:nextjs /workspace/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nextjs /workspace/apps/web/node_modules ./apps/web/node_modules
COPY --from=builder --chown=nextjs:nextjs /workspace/apps/web/.next ./apps/web/.next
COPY --from=builder --chown=nextjs:nextjs /workspace/apps/web/package.json ./apps/web/package.json
COPY --from=builder --chown=nextjs:nextjs /workspace/apps/web/next.config.ts ./apps/web/next.config.ts

WORKDIR /workspace/apps/web
USER nextjs
EXPOSE 3000
CMD ["./node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
