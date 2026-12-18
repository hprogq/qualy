# The authoring sandbox image: source policy, TS7 and esbuild behind one
# unix socket. It turns untrusted sources into artifacts and never runs
# one. Same host-identical workspace shape as the runtime image (node only
# type-strips real paths outside node_modules), pruned to the compiler's
# closure; platform binaries (tsc, esbuild) resolve for linux at install.
# the exact node the repository's toolchain pins (mise.toml, CI), by digest
ARG NODE_IMAGE=node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
FROM ${NODE_IMAGE} AS builder
# Node 25 stopped bundling corepack; it comes from npm at a pinned version
# and still takes pnpm's version from package.json#packageManager
RUN npm install --global corepack@0.37.0 && corepack enable
WORKDIR /app
COPY . .
# --ignore-scripts on purpose: the repo root's prepare patches a dev-only
# toolchain that is not (and must not be) in this closure
RUN pnpm install --frozen-lockfile --ignore-scripts --prod --filter-prod @qualy/sandbox-authoring... \
 && node tools/quality/prune-image-tree.mjs @qualy/sandbox-authoring

FROM ${NODE_IMAGE}
ARG QUALY_RELEASE=dev
ARG QUALY_REVISION=unknown
LABEL org.opencontainers.image.title="qualy-sandbox-authoring" \
      org.opencontainers.image.version="${QUALY_RELEASE}" \
      org.opencontainers.image.revision="${QUALY_REVISION}" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
COPY --from=builder /app /app
# The package managers the base image ships (npm, npx, corepack, yarn) are
# for building, which happened in the stage before; nothing here runs them,
# and kept they are a second dependency tree the scanners report on.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg
# the socket directory, owned by the runtime user so a fresh named volume
# mounted there (deploy/compose.yaml) takes that ownership on first mount
RUN mkdir -p /run/qualy-sandbox/authoring && chown node:node /run/qualy-sandbox/authoring
USER node
WORKDIR /app
ENV NODE_ENV=production
ENV QUALY_SANDBOX_AUTHORING_SOCKET=/run/qualy-sandbox/authoring/authoring.sock
CMD ["node", "apps/sandbox-authoring/src/main.ts"]
