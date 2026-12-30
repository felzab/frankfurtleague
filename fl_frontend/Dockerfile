# Debian rather than Alpine: Node's glibc builds are its Tier 1 platform, its musl builds experimental.

# The tag stays in the Node major `devEngines` pins in package.json, and Dependabot moves it together
# with the digest.
FROM node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS base

ENV NEXT_TELEMETRY_DISABLED=1

# Apart from `base`, so the runner inherits neither pnpm's 57 MB, which no CMD invokes, nor the build's `CI` and
# `PNPM_HOME`.
FROM base AS toolchain
# The release package.json's `packageManager` names: the offline install below fails under any
# other, being unable to download the one it names.
ARG PNPM_VERSION=12.26.0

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

# The image's own node is the runtime, so the Node `devEngines` pins for a checkout is not linked ahead of it, though
# `pnpm fetch` above still downloads that Node.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline --no-runtime

# FROM deps, never `COPY --from=deps` of node_modules: a second transfer on a cold build, and a
# second copy in what `mode=max` exports.
FROM deps AS builder

# The build holds none of the settings a stack hands the server, so their check waits for the image's boot, on every
# deploy and every local stack.
ENV SKIP_ENV_VALIDATION=true

# Not what `deps` installed from: a cached `deps` layer installed before this checkout, and pnpm's check before each
# `pnpm run` re-validates a manifest, lockfile or patch written after it.
COPY --exclude=package.json --exclude=pnpm-lock.yaml --exclude=pnpm-workspace.yaml* --exclude=patches . .

# Next's `deploymentId`, which the runner declares again, since an `ARG` reaches only the stage that declares it.
ARG APP_VERSION
RUN --mount=type=cache,id=next-cache,target=/app/.next/cache \
    pnpm run build

# The licence text of each package the site is built with, which most licences ask to go with every copy; the typefaces
# the build fetches come from no package, so theirs stand in `licenses/`.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store <<'EOT'
set -eu
pnpm licenses list --prod --json > /tmp/packages.json
node -p 'Object.values(JSON.parse(fs.readFileSync("/tmp/packages.json"))).flat().flatMap((entry) => entry.paths).join("\n")' > /tmp/folders
while read -r folder; do
  package="/licenses/${folder##*/node_modules/}"
  mkdir -p "$package"
  find "$folder/" -maxdepth 1 -type f \( -iname 'licen[cs]e*' -o -iname 'copying*' -o -iname 'notice*' \) -exec cp {} "$package/" \;
done < /tmp/folders
cp -r licenses/. /licenses/
find /licenses -type d -empty -delete
EOT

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
COPY --from=builder /licenses /licenses
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# The two folders Next's server writes at run time: either unwritable, each revalidation fails to save and the stale
# copy keeps serving.
RUN mkdir -p .next/cache .next/server/route-cache && \
    chown -R nextjs:nodejs .next/cache .next/server/route-cache

USER nextjs
EXPOSE 3000

# Last, so a new version per commit rebuilds no layer above it; a build handed none sets it empty, which the settings
# read as unset.
ARG APP_VERSION
ENV APP_VERSION=$APP_VERSION

# No init of its own: Compose's `init: true` runs Docker's in front of it.
CMD ["node", "server.js"]
