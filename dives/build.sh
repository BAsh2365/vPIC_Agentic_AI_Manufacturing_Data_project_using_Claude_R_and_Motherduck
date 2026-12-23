#!/bin/sh
# Each Dive must be one file: imports + its own rules + the shared page code.
cd "$(dirname "$0")" || exit 1
cat src/head.tsx src/finance.tsx src/kit.tsx > finance_quality/index.tsx
cat src/head.tsx src/vpic.tsx src/kit.tsx > vpic_quality/index.tsx
