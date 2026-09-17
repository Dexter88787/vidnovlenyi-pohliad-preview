import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const sql = neon(process.env.DATABASE_URL);
const directory = resolve(import.meta.dirname, "..", "migrations");

await sql.query(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`);

for (const name of (await readdir(directory)).filter((item) => item.endsWith(".sql")).sort()) {
  const applied = await sql.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name]);
  if (applied.length) continue;
  const source = await readFile(resolve(directory, name), "utf8");
  const statements = source.split(/;\s*(?:\r?\n|$)/).map((item) => item.trim()).filter(Boolean);
  for (const statement of statements) await sql.query(statement);
  await sql.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
  process.stdout.write(`Applied ${name}\n`);
}
