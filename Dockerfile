# syntax=docker/dockerfile:1

# The Qualy server release: one immutable image, built from this repository
# and nothing else.
#
# Its inputs are the checkout - package.json, pnpm-lock.yaml, qualy.yml, the
# committed qualy.lock.json, the committed db/migrations and the sources. It
# reads no deployment's state, generates no migration, rewrites no lock, and
# comes out the same whatever instance it is later deployed to. The same
# image serves (its default command), deploys (`node apps/cli/src/main.ts
# deploy`, run once per release against the instance's database) and is the
# sandbox (`node apps/sandbox/src/main.ts`, in a container with nothing but a
# socket): one build of everything that has to agree.
#
# Three stages. `web` installs everything, checks the lock describes this
# tree, and builds the browser application into the web plugin's release
# store. `runtime` installs only the production dependencies of what runs -
# the application's plugins (the root package), the server host, the deploy
# CLI and the sandbox - fetches the native tools plugins bring the sandbox,
# and prunes the tree to that closure. The final stage is that
# tree plus the staged web release, on a clean base, as an unprivileged user.
#
# The server-side code ships as the TypeScript node runs directly (the
# repository has no emit step: node strips types at load, as `pnpm start`
# does), so the workspace packages stay real directories with node_modules
# symlinks pointing at them - node only type-strips sources whose real path
# is outside node_modules. Tests, the browser halves' sources and the dev
# toolchain are pruned; the browser is served from its built bundle.
#
# glibc rather than alpine: argon2 ships prebuilt binaries for linux-x64 and
# linux-arm64 (glibc), which is what lets the install run with scripts off.

# the exact node the repository's toolchain pins (mise.toml, CI), by digest:
# a tag is a name somebody can move, and a release rebuilt from the same
# commit has to start from the same bytes
ARG NODE_IMAGE=node:26.15.1-bookworm-slim@sha256:7aca44a7e957ff8170d0ea1fcfdc4c5828cd31927abd829007d4e5b668ad207e

FROM ${NODE_IMAGE} AS source
# Node 25 stopped bundling corepack; it comes from npm at a pinned version
# and still takes pnpm's version from package.json#packageManager
RUN npm install --global corepack@0.37.0 && corepack enable
WORKDIR /app
COPY . .

# --- the browser application, built and staged --------------------------------
FROM source AS web
# --ignore-scripts on purpose: the repo root's prepare patches a dev-only
# toolchain (the Effect language service into tsc) that a build has no use for
RUN pnpm install --frozen-lockfile --ignore-scripts
# the lock must describe this tree before anything is built from it; frozen
# writes nothing, and a stale lock is a build failure rather than a repair
RUN node apps/cli/src/main.ts resolve --frozen-lockfile \
 && node packages/build/messages/src/cli.ts \
 && pnpm --filter @qualy/web-app build:rsc \
 && node packages/build/web/src/stage.ts \
 && node tools/quality/check-staged-web.ts

# --- the browser build as files, source maps included --------------------------
# For the reporting platform's uploader only (tools/release/build-image.ts
# --export-web writes it out with --output type=local). Never an image's layer:
# the maps carry the source, and this is not the last stage, so a plain build
# never makes it.
FROM scratch AS web-dist
COPY --from=web /app/apps/web/dist-rsc/client /

# --- the runtime tree: production dependencies of what runs, pruned ------------
FROM source AS runtime
# --filter-prod, not --filter: the closure is followed along production edges
# only, so a package that a plugin needs just for its tests stays out along
# with everything it would have brought
RUN pnpm install --frozen-lockfile --ignore-scripts --prod \
      --filter-prod 'qualy...' --filter-prod '@qualy/app...' --filter-prod '@qualy/cli...' \
      --filter-prod '@qualy/sandbox-app...' \
 && node tools/release/prune-server-image.mjs
# The native programs plugins bring the sandbox: from their makers, each held
# to the hash its plugin names, and kept by the builder from one build to the
# next. The tree is pruned by now, and pnpm would first install over it to
# make sure of the dependencies.
RUN --mount=type=cache,target=/root/.cache/qualy \
      pnpm_config_verify_deps_before_run=false pnpm toolchains
COPY --from=web /app/packages/plugins/infra/web/client-dist /app/packages/plugins/infra/web/client-dist
# the code that draws the release's documents, bundled whole by the build:
# it runs from here, beside the store, and needs nothing from node_modules
COPY --from=web /app/packages/plugins/infra/web/server-dist /app/packages/plugins/infra/web/server-dist
# what the server says in the reader's language: the messages the web build
# compiled, in the one module per locale a server loads at start
COPY --from=web /app/.qualy/i18n/server /app/.qualy/i18n/server

# --- the image ------------------------------------------------------------------
FROM ${NODE_IMAGE}
ARG QUALY_RELEASE=dev
ARG QUALY_REVISION=unknown
LABEL org.opencontainers.image.title="qualy-server" \
      org.opencontainers.image.version="${QUALY_RELEASE}" \
      org.opencontainers.image.revision="${QUALY_REVISION}" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
COPY --from=runtime --chown=node:node /app /app
# The package managers the base image ships (npm, npx, corepack, yarn) are
# for building, which happened in the stage before; nothing here runs them,
# and kept they are a second dependency tree the scanners report on.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg
# The paths a deployment mounts (deploy/compose.yaml): the attachment store,
# the web release store the deploy job installs each image's release into, and
# the directory of the sandbox's socket. Created here and owned by the runtime
# user so that a fresh named volume takes that ownership on its first mount
# instead of arriving root-owned and unwritable.
RUN mkdir -p /var/lib/qualy/storage /var/lib/qualy/web /run/qualy-sandbox \
 && chown -R node:node /var/lib/qualy /run/qualy-sandbox
USER node
WORKDIR /app
# the release it is: what telemetry says, and what the server and the sandbox
# compare with each other
ENV NODE_ENV=production QUALY_VERSION=${QUALY_RELEASE}
EXPOSE 3000
# liveness only: readiness is the orchestrator's question, asked at /health/ready
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/health/live').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/server/src/run.ts", "production"]
