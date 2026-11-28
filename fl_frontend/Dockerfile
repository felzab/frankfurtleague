# The OS layer the build and the runtime share, so anything added here ships in the image. Debian
# rather than Alpine: Node's glibc builds are its Tier 1 platform, its musl builds experimental.

# The tag names the Node `devEngines` pins in package.json, and Dependabot moves it together with
# the digest.
FROM node:26.13.1-trixie-slim@sha256:e6bedef217677b276c591795e169840edd9096dbf13f29df8ef8d1856b8820bc AS base

ENV NEXT_TELEMETRY_DISABLED=1

# This stage sits between base and the build stages so the runner inherits none of it: pnpm is
# 57 MB of installer no CMD invokes, and CI/PNPM_HOME are build-time answers that have no business
# in a production process environment.
FROM base AS toolchain
# The release package.json's `packageManager` names: the offline install below fails under any
# other, being unable to download the one it names.
ARG PNPM_VERSION=11.28.9

# npm's cache is a mount, so none of it is written into the layer.
RUN --mount=type=cache,id=npm,target=/root/.npm npm install -g pnpm@${PNPM_VERSION}

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
# pnpm prompts interactively without it, and nothing here can answer.
ENV CI=true

FROM toolchain AS deps
WORKDIR /app

# Only what `pnpm fetch` reads (pnpm.io/cli/fetch): with package.json in this layer's key, renaming
# a script re-downloads every package.
COPY pnpm-lock.yaml pnpm-workspace.yaml* ./
# `pnpm fetch` fails on a `patchedDependencies` entry whose file it cannot read.
COPY patches ./patches
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch
COPY package.json ./

# `--no-runtime`: the image's own node is the runtime, so the Node `devEngines` pins for a checkout
# is not linked ahead of it. `pnpm fetch` above still downloads that Node into the store cache, and
# ignores the flag.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline --no-runtime

# FROM deps, never `COPY --from=deps` of node_modules: a second transfer on a cold build, and a
# second copy in what `mode=max` exports.
FROM deps AS builder

# This stage holds none of the settings a stack hands the server, so the startup gate would reject
# every variable and the build would die on the first module that reads config. The schema is still enforced where the image boots, on every
# deploy and every local stack.
ENV SKIP_ENV_VALIDATION=true

# Everything but what `deps` installed from: a `deps` layer restored from the cache ran its install
# before this context was checked out, and pnpm's check before each `pnpm run` re-validates any
# manifest, lockfile or patch written after it.
COPY --exclude=package.json --exclude=pnpm-lock.yaml --exclude=pnpm-workspace.yaml* --exclude=patches . .

# The build reads it as Next's `deploymentId`. An `ARG` reaches only the stage that
# declares it, so the runner declares it again.
ARG APP_VERSION
RUN --mount=type=cache,id=next-cache,target=/app/.next/cache \
    pnpm run build

FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
# Next's standalone server binds localhost otherwise, which no other container can reach.
ENV HOSTNAME="0.0.0.0"

# Pinned rather than allocated: the host's secret files are owned by this uid and gid, Compose
# giving a file secret no owner of its own.
RUN groupadd --system --gid 1001 nodejs && \
    useradd --system --no-log-init --uid 1001 --gid nodejs --no-create-home --shell /usr/sbin/nologin nextjs

# Root-owned, so the running server cannot rewrite the code it serves.
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# The two folders Next's server writes at run time, the runtime user's alone: a revalidated page goes
# to `.next/server/route-cache` (Next's `cacheHandler` reference: "promotes the complete response to
# `server/route-cache`"), a cached fetch to `.next/cache/fetch-cache`. Either folder unwritable, each
# revalidation fails to save and the stale copy keeps serving.
RUN mkdir -p .next/cache .next/server/route-cache && \
    chown -R nextjs:nodejs .next/cache .next/server/route-cache

USER nextjs
EXPOSE 3000

# The version CI builds the image with, as a build argument, its `sha-<commit>` tag and the value its
# `org.opencontainers.image.version` label carries, which the start-up line logs. Last, so a new value per commit
# rebuilds no layer above it. A build handed none sets the variable to the empty string, since an `ENV` cannot
# leave it unset, and the settings read an empty variable as unset, so that build logs it as null.
ARG APP_VERSION
ENV APP_VERSION=$APP_VERSION

# No init of its own: Compose's `init: true` runs Docker's in front of it.
CMD ["node", "server.js"]
