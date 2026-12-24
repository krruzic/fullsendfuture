# syntax=docker/dockerfile:1.7
# RUSH BATTLE image (docs/deploy.md): the built game (dist/, made on the host by `pnpm build`: the lightmaps need
# python3 + PIL) and the online relay in one node process on one port (8080), like QUICKLORE's: tools/server.ts with
# @kindling/server (static files, the build's .gz, cache headers, /healthz) and @kindling/net's relay (/net/ws,
# /net/info, /net/stats). rushbattle links ../kindling/packages/* (link:), so kindling comes in as a second, named
# build context and lands beside the game in the image (/app/rushbattle, /app/kindling) where the links resolve.
#   pnpm build && docker build -f deploy/Dockerfile --build-context kindling=../kindling -t rushbattle:latest .
#   docker run --rm --read-only --tmpfs /tmp --cap-drop ALL -p 127.0.0.1:5232:8080 rushbattle:latest
# Env: PORT (8080), PUBLIC_URL (optional: shown in the relay's room list), STATIC_DIR (/app/rushbattle/dist).
# Runs as any uid (the host's compose sets 101:101): every file is world-readable, nothing is written.
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS deps
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /src/kindling
# kindling: the workspace manifests, the lockfile and the packages' sources; only the two server-side packages and
# their one dependency (ws) are installed, production only.
COPY --from=kindling package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json /src/kindling/
COPY --from=kindling packages /src/kindling/packages
COPY --from=kindling examples/brawl/package.json /src/kindling/examples/brawl/package.json
RUN rm -rf /src/kindling/packages/*/node_modules \
 && CI=true pnpm install --frozen-lockfile --prod --filter @kindling/net --filter @kindling/server

FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    PORT=8080 \
    HOME=/tmp \
    STATIC_DIR=/app/rushbattle/dist
WORKDIR /app/rushbattle
COPY --from=deps /src/kindling/package.json /app/kindling/package.json
COPY --from=deps /src/kindling/node_modules /app/kindling/node_modules
COPY --from=deps /src/kindling/packages/net /app/kindling/packages/net
COPY --from=deps /src/kindling/packages/server /app/kindling/packages/server
COPY package.json /app/rushbattle/package.json
COPY tools/server.ts /app/rushbattle/tools/server.ts
COPY dist /app/rushbattle/dist
# The two @kindling links the server imports (what pnpm's link: makes in development).
RUN mkdir -p /app/rushbattle/node_modules/@kindling \
 && ln -s ../../../kindling/packages/net /app/rushbattle/node_modules/@kindling/net \
 && ln -s ../../../kindling/packages/server /app/rushbattle/node_modules/@kindling/server \
 && chmod -R a+rX /app
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" > /dev/null || exit 1
CMD ["node", "--experimental-transform-types", "--no-warnings", "tools/server.ts"]
