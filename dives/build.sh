#!/bin/sh
# Each Dive must be one file: imports + its own rules + the shared code.
cd "$(dirname "$0")" || exit 1
cat src/head.tsx src/finance.tsx src/kit.tsx src/quality.tsx > finance_quality/index.tsx
cat src/head.tsx src/vpic.tsx src/kit.tsx src/quality.tsx > vpic_quality/index.tsx
cat src/head.tsx src/silver.tsx src/kit.tsx > silver_quality/index.tsx
{ cat src/head.tsx src/gold.tsx; node src/gold_sql.mjs; cat src/kit.tsx; } > gold_layer/index.tsx
