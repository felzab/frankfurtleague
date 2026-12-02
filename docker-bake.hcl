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

group "default" {
  targets = ["frontend", "backend"]
}

target "docker-metadata-action" {}

# No layer cache on either target: a hit downloads the dependency layer about as slowly as a cold
# fetch, `next build` runs in full either way, and the backend finishes before the frontend.

target "frontend" {
  inherits = ["docker-metadata-action"]
  context  = "fl_frontend"
  tags     = ["${VERIFY_TAG}:frontend", "${FRONTEND_IMAGE}:${APP_VERSION}"]
  args     = { APP_VERSION = APP_VERSION }
  output   = ["type=docker,dest=${TARBALL_DIR}/frontend.tar"]
}

target "backend" {
  inherits = ["docker-metadata-action"]
  context  = "fl_backend"
  tags     = ["${VERIFY_TAG}:backend", "${BACKEND_IMAGE}:${APP_VERSION}"]
  args     = { APP_VERSION = APP_VERSION }
  output   = ["type=docker,dest=${TARBALL_DIR}/backend.tar"]
}
