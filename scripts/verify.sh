#!/bin/bash
# Pre-push verification: frontend lint/test/build + backend tests
# Usage: ./scripts/verify.sh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PYTHON_BIN="$ROOT_DIR/.venv/bin/python"
if [ ! -x "$PYTHON_BIN" ]; then
  PYTHON_BIN="python3"
fi

echo "🔍 Verifying changes..."

# 1. Frontend checks (lint, unit tests, TypeScript + Vite build)
echo ""
echo "🧹 Frontend lint..."
(cd "$ROOT_DIR/frontend" && npm run lint)

echo ""
echo "🧪 Frontend tests..."
(cd "$ROOT_DIR/frontend" && npm test)

echo ""
echo "📦 Frontend build..."
(cd "$ROOT_DIR/frontend" && npm run build)

# 2. Backend tests (uses backend/pytest.ini discovery)
echo ""
echo "🧪 Backend tests..."
(cd "$ROOT_DIR/backend" && "$PYTHON_BIN" -m pytest -q)

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✅ All checks passed"
