/**
 * Load the label lists (issues, space types) from `data/vocab/*.csv` into Postgres.
 *
 *   pnpm db:vocab
 *
 * Safe to run again after editing the CSVs: rows are inserted or updated by id (a slug of the label).
 * Rows removed from a CSV stay in the database, since points may still use them; it lists them.
 * Renaming a label changes its id, so rename by editing the label text only once nothing uses it.
 *
 * Uses DATABASE_URL (from the environment, .env.local or .env). Run `pnpm db:migrate` first.
 */
import "./load-env"
import { readFileSync } from "node:fs"
import path from "node:path"
import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"
import { createDrizzleStore, type Db } from "@/lib/data/drizzle/drizzle-store"
import { schema } from "@/lib/data/drizzle/schema"
import { loadIssues, loadSpaceTypes } from "@/lib/vocab/load"

const url = process.env.DATABASE_URL
if (!url) {
  console.error("DATABASE_URL is not set. See .env.example.")
  process.exit(1)
}

const read = (file: string) => readFileSync(path.resolve("data/vocab", file), "utf8")

async function main(url: string) {
  const client = postgres(url, { max: 1, onnotice: () => {} })
  const store = createDrizzleStore(drizzle(client, { schema }) as unknown as Db)
  try {
    const issues = loadIssues(read("issues.csv"))
    const spaceTypes = loadSpaceTypes(read("space-types.csv"))
    const [oldIssues, oldSpaceTypes] = await Promise.all([store.vocab.issues(), store.vocab.spaceTypes()])
    await store.vocab.upsert({ issues, spaceTypes })
    console.log(`Loaded ${issues.length} issues and ${spaceTypes.length} space types.`)
    const gone = (old: { id: string }[], now: { id: string }[]) =>
      old.filter((o) => !now.some((n) => n.id === o.id)).map((o) => o.id)
    for (const [what, ids] of [
      ["issues", gone(oldIssues, issues)],
      ["space types", gone(oldSpaceTypes, spaceTypes)],
    ] as const) {
      if (ids.length) console.log(`Kept ${what} no longer in the CSV (points may use them): ${ids.join(", ")}`)
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  } finally {
    await client.end()
  }
}

void main(url)
