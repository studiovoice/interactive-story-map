# Database

Data is stored in Postgres with PostGIS and `pg_trgm`, through [Drizzle](https://orm.drizzle.team) and `postgres.js`.

Pages and server actions never query it directly. They use `store` from [`src/lib/data`](../src/lib/data), which
implements the `DataStore` interface in [`repository.ts`](../src/lib/data/repository.ts). Reads take an audience
(public, staff or screener), so the rules for who sees what are in one place.

- Tables: [`src/lib/data/drizzle/schema.ts`](../src/lib/data/drizzle/schema.ts), and
  [`auth-schema.ts`](../src/lib/data/drizzle/auth-schema.ts) for Better Auth
- Types and validation: [`src/lib/domain/schema.ts`](../src/lib/domain/schema.ts) (zod)
- Migrations: [`drizzle/`](../drizzle)

## Changing the schema

1. Edit `schema.ts`.
2. Run `pnpm db:generate` and review the SQL it adds to `drizzle/`. drizzle-kit 0.31 drops the SRID from geometry
   columns, so check that new ones say `geometry(point, 4326)`.
3. Run `pnpm db:migrate`.

The app never migrates on its own. Production migrations are run by hand, see
[Production deployment](../README.md#production-deployment).

Switching between branches with different migrations can break a shared local database. `pnpm services:reset` gives you
an empty one; then run the `db:*` steps of the [local setup](../README.md#local-development) again.

## Commands

| Command            | What it does                                                                         |
| ------------------ | ------------------------------------------------------------------------------------ |
| `pnpm db:migrate`  | Run new migrations                                                                   |
| `pnpm db:generate` | Create a migration from schema changes                                               |
| `pnpm db:vocab`    | Load the issues and space types from `data/vocab/*.csv`. Safe to rerun               |
| `pnpm db:seed`     | Load `data/seed.json` into an empty database, or another file: `pnpm db:seed <file>` |
| `pnpm db:reset`    | **Deletes all content** and reloads the sample data. Staff accounts are kept         |
| `pnpm db:studio`   | Browse the database with Drizzle Studio                                              |

All of them use `DATABASE_URL` from `.env.local`, unless it's set in the shell. Check which database that is before
running `db:reset`.

Seed files are snapshots with one array per table (`points`, `collections`, `stories`, `chapters`, `chapterPoints`),
validated by [`snapshot.ts`](../src/lib/data/snapshot.ts).

## Conventions

- **IDs** are prefixed strings (`pt_…`, `col_…`), used as text primary keys.
- **Times:** `capturedAt` is the local wall-clock time at the place (`2026-03-14T10:05`, no offset), stored as a
  `timestamp` without time zone. All math treats it as UTC, so playback shows the event's local time whatever the
  viewer's timezone.
- **Locations** are PostGIS `geometry(Point, 4326)`, in `[lng, lat]` order.
- **Search** uses a `search_text` column with a trigram index, which the store keeps up to date.
- **Background jobs, rate limits and the audit log** are Postgres tables too, so there's no Redis or separate queue.

## Tests

`pnpm test` runs [Vitest](https://vitest.dev). It needs no Docker: the store's tests
([`contract.ts`](../src/lib/data/__tests__/contract.ts)) run on [PGlite](https://pglite.dev), an in-process Postgres with
PostGIS. To also run them against a real Postgres, set `TEST_DATABASE_URL`. **The tests wipe that database**, so give
them one of their own.
