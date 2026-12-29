/**
 * Show the bucket's CORS rule, or set it (scripts/storage/cors.json) for the given origins, so
 * browsers can upload straight to it. Uses the S3_* variables, so point them at the bucket you mean:
 *
 *   S3_ENDPOINT=… S3_REGION=… S3_BUCKET=… S3_ACCESS_KEY_ID=… S3_SECRET_ACCESS_KEY=… \
 *     pnpm storage:cors                                                       only show it
 *     pnpm storage:cors https://your-app.vercel.app http://localhost:3000     replace it, then show it
 *
 * Run from the repository root.
 */
import "../load-env"
import { readFileSync } from "node:fs"
import { GetBucketCorsCommand, PutBucketCorsCommand, S3Client, type CORSRule } from "@aws-sdk/client-s3"

const origins = process.argv.slice(2)
if (origins.some((o) => !/^https?:\/\/[^/]+$/.test(o))) {
  console.error("Usage: pnpm storage:cors [origin…]   e.g. https://your-app.vercel.app (no trailing slash)")
  process.exit(1)
}

function env(name: string): string {
  const value = process.env[name]
  if (!value) {
    console.error(`${name} is not set.`)
    process.exit(1)
  }
  return value
}

const bucket = env("S3_BUCKET")
const client = new S3Client({
  endpoint: process.env.S3_ENDPOINT || undefined,
  region: env("S3_REGION"),
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  credentials: { accessKeyId: env("S3_ACCESS_KEY_ID"), secretAccessKey: env("S3_SECRET_ACCESS_KEY") },
})

async function setRules() {
  const template = JSON.parse(readFileSync("scripts/storage/cors.json", "utf8")) as { CORSRules: CORSRule[] }
  const CORSRules = template.CORSRules.map((rule) => ({ ...rule, AllowedOrigins: origins }))
  await client.send(new PutBucketCorsCommand({ Bucket: bucket, CORSConfiguration: { CORSRules } }))
}

/** The bucket's rules; empty when it has none (S3 answers that with an error). */
async function getRules(): Promise<CORSRule[]> {
  try {
    return (await client.send(new GetBucketCorsCommand({ Bucket: bucket }))).CORSRules ?? []
  } catch (error) {
    if (error instanceof Error && error.name === "NoSuchCORSConfiguration") return []
    throw error
  }
}

async function main() {
  if (origins.length) await setRules()
  const rules = await getRules()
  const where = `${bucket} (${process.env.S3_ENDPOINT || "Amazon S3"})`
  console.log(rules.length ? `CORS on ${where}:\n${JSON.stringify(rules, null, 2)}` : `No CORS rule on ${where}.`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
