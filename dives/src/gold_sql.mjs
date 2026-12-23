// Prints gold/sql/*.sql as one constant, a statement per table, so the gold Dive shows the SQL that really built it.
import fs from "node:fs";
const dir = new URL("../../gold/sql/", import.meta.url);
const out = {};
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  const text = fs.readFileSync(new URL(file, dir), "utf8").replace(/\r\n/g, "\n");
  for (const part of text.split(/(?<=^(?!--).*;.*)\n/m)) {
    const table = part.match(/^CREATE OR REPLACE TABLE gold\.(\w+)/m)?.[1];
    if (table) out[table] = { file: `gold/sql/${file}`, sql: part.trim() };
  }
}
console.log(`const GOLD_SQL: Record<string, { file: string; sql: string }> = ${JSON.stringify(out, null, 2)};\n`);
