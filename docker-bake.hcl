# CI's images job sets every variable below, and docker/metadata-action's bake file adds the labels.
# The gate's images scope bakes the same targets on a machine of its own, overriding only their tags
# and output, so a context, a Dockerfile or an argument changes for both builds here alone.

variable "FRONTEND_IMAGE" {}
variable "BACKEND_IMAGE" {}
variable "VERIFY_TAG" {}

# `sha-<commit>`: each image's published tag and the version it is stamped with.
variable "APP_VERSION" {}

# Where each image's tarball is written, the bytes the job checks and the publish pushes.
variable "TARBALL_DIR" {}

variable "READ_CACHE" {
  default = false
}
variable "WRITE_CACHE" {
  default = false
}

group "default" {
  targets = ["frontend", "backend"]
}

target "docker-metadata-action" {}

# No layer cache: a hit downloads the 354 MB dependency layer in about the time a cold fetch takes,
# and `next build` runs in full either way, where exporting it costs every push 64 to 76 s.
target "frontend" {
  inherits = ["docker-metadata-action"]
  context  = "fl_frontend"
  tags     = ["${VERIFY_TAG}:frontend", "${FRONTEND_IMAGE}:${APP_VERSION}"]
  args     = { APP_VERSION = APP_VERSION }
  output   = ["type=docker,dest=${TARBALL_DIR}/frontend.tar"]
}

# A cache scope of its own, buildx overwriting rather than merging a key, and `version` left to
# buildx, which picks the live cache service.
target "backend" {
  inherits   = ["docker-metadata-action"]
  context    = "fl_backend"
  tags       = ["${VERIFY_TAG}:backend", "${BACKEND_IMAGE}:${APP_VERSION}"]
  args       = { APP_VERSION = APP_VERSION }
  output     = ["type=docker,dest=${TARBALL_DIR}/backend.tar"]
  cache-from = READ_CACHE ? ["type=gha,scope=backend"] : []
  cache-to   = WRITE_CACHE ? ["type=gha,scope=backend,mode=max"] : []
}
