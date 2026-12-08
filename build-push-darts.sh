#!/usr/bin/env bash
set -euo pipefail

# Build and push the darts backend & frontend images to Docker Hub.
# Usage:   bash build-push-darts.sh [username]

USERNAME="${1:-kkoch986}"
BACKEND_TAG="docker.io/${USERNAME}/darts-backend:latest"
FRONTEND_TAG="docker.io/${USERNAME}/darts-frontend:latest"

echo "Building and pushing images for user: $USERNAME"

if [ ! -d "backend/Dockerfile" ] && [ ! -f "backend/Dockerfile" ]; then
  echo "ERROR: not a darts repo (no backend/Dockerfile)" >&2
  exit 1
fi

echo "==> Building backend"
docker build -f ./backend/Dockerfile -t "$BACKEND_TAG" ./backend

# Frontend version baked into the image (version.json, shown in the UI footer)
# so deployed clients can see which build is running; falls back to "dev"
# outside a git checkout.
VERSION="$(git rev-parse --short HEAD 2>/dev/null || echo dev)"
if [ -n "$(git status --porcelain 2>/dev/null)" ]; then VERSION="${VERSION}-dirty"; fi
BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "==> Frontend version: $VERSION (built $BUILD_TIME)"

echo "==> Building frontend (DARTS_BACKEND_HOST=darts-backend)"
docker build \
  --build-arg DARTS_BACKEND_HOST=darts-backend \
  --build-arg DARTS_VERSION="$VERSION" \
  --build-arg DARTS_BUILD_TIME="$BUILD_TIME" \
  -f ./frontend/Dockerfile \
  -t "$FRONTEND_TAG" \
  ./frontend

echo "==> Pushing $BACKEND_TAG"
docker push "$BACKEND_TAG"

echo "==> Pushing $FRONTEND_TAG"
docker push "$FRONTEND_TAG"

echo
echo "Done. Images pushed:"
echo "  $BACKEND_TAG"
echo "  $FRONTEND_TAG"
