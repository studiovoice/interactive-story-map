# VOICE Platform

A public map and archive of what people did, saw and felt in public space.
Anyone can share a photo, video, recording or note at a place and time, without an account. The VOICE team reviews what's shared and groups it into stories that play back on the map.

You can access the site at [studiovoice.vercel.app](https://studiovoice.vercel.app).

> [!NOTE]
> This is an MVP and still changing. Expect missing features and rough edges.

## Repository overview

Most of this repository is one Next.js app: the public pages, the staff pages and the API. The only other program is a small worker that processes uploaded files.

| Path                                       | What it is                                                                           | Runs on           |
| ------------------------------------------ | ------------------------------------------------------------------------------------ | ----------------- |
| [`src`](src)                               | The website: map, stories, submission forms, staff tools and API                     | Vercel            |
| [`worker`](worker)                         | File processing: removes hidden data (GPS, camera) from uploads and makes thumbnails | Node.js or Docker |
| [`drizzle`](drizzle)                       | Database migrations                                                                  |                   |
| [`data`](data)                             | Sample data (`seed.json`) and the lists points are labelled with (`vocab/`)          |                   |
| [`scripts`](scripts)                       | Command-line tools: seeding, staff accounts, bucket setup                            |                   |
| [`docker-compose.yml`](docker-compose.yml) | Local Postgres and S3-compatible storage                                             | Docker            |
| [`docs`](docs)                             | Deep dives into specific parts, see [Documentation](#documentation)                  |                   |
| [`prototype`](prototype)                   | The original HTML prototypes                                                         |                   |

### Systems overview

```mermaid
flowchart LR
  subgraph people["People, in the browser"]
    public(["Public<br/>explore, share, report"])
    staff(["Staff<br/>curators and admins"])
  end
  cron(["Vercel Cron<br/>daily cleanup"])

  subgraph repo["This repository"]
    website["<b>Website & API</b><br/>src<br/><i>Vercel</i>"]
    worker["<b>File processing worker</b><br/>worker<br/><i>Node.js or Docker</i>"]
  end

  subgraph services["Infrastructure & external services"]
    apis["Turnstile (captcha)<br/>Resend (email)<br/>Google (sign-in)<br/>Geoapify or Photon (places)"]
    db[("Postgres + PostGIS<br/>content, accounts, jobs")]
    storage[("S3-compatible storage<br/>uploaded files")]
    tiles["OpenFreeMap<br/>map tiles"]
  end

  cron --> website
  people -- "pages, server actions" --> website
  website --> apis & db & storage
  website <-- "jobs" --> worker
  worker <-- "files" --> storage
  people <-- "files" --> storage
  people -- "map" --> tiles
```

- **Website** (`src`) is the hub. It serves the pages, checks who may see and do what, and is the only part that talks to the database. Changes go through server actions.
- **Database** holds the content and staff accounts, and also the job queue, rate limits and audit log, so there's no separate queue or cache to run.
- **Storage** is a private bucket. Browsers upload to it and read from it directly, with short-lived URLs from the website.
- **Worker** (`worker`) asks the website for uploaded files to process. It has no database or bucket credentials, so it can run anywhere that reaches the website and the bucket. It isn't running in production yet, see [Worker](#worker).
- **Daily cleanup** (`/api/cron/cleanup`) deletes old rejected submissions, IP hashes and finished jobs, and retries failed place lookups.

### How content works

A **point** is one contribution at a place and time. **Stories** arrange points into chapters, and **collections** group stories.

1. Someone submits a point anonymously, and an admin accepts or rejects it.
2. Accepted points go into a shared pool. Curators label them and build stories from them.
3. A curator submits a story for review, and an admin publishes it.

**Points are only public while they're in a published story.** Anyone can report what's public, and reported content can be hidden automatically until an admin has looked at it. See [Content, roles and moderation](docs/content-workflow.md) for the details.

### Finding your way around `src`

- `app/`: pages and API routes (Next.js App Router)
- `components/`: React components, grouped by feature (`map/`, `points/`, `stories/`, `submit/`, …). `ui/` holds the generated [shadcn/ui](https://ui.shadcn.com) components
- `lib/domain/`: the data model, with types and validation for everything
- `lib/data/`: database access. The rest of the app only uses its `store`
- `lib/actions.ts`: server actions for staff. The public ones are in `lib/submissions/` and `lib/reports/`
- `lib/queries.ts`: what pages read
- `lib/auth/`: staff sign-in, roles and permissions
- `lib/storage/`, `lib/jobs/`: uploads and background jobs
- `lib/story/`: the playback timeline

## Tech stack

For development:

- Node.js and pnpm
- Docker Compose (local Postgres and [RustFS](https://github.com/rustfs/rustfs) for S3 storage)
- Vitest (tests), with PGlite as the test database
- ESLint (code linting)
- Prettier (code formatting)

Website:

- TypeScript
- Next.js 16 and React 19 (framework)
- Drizzle (database ORM) with Postgres and PostGIS
- Better Auth (staff sign-in)
- MapLibre GL (maps)
- Tailwind CSS and shadcn/ui (styling and components)
- Zod (validation)

Worker:

- Node.js with ffmpeg and exiftool

Hosting (production):

- Vercel (website and daily cleanup)
- Neon (Postgres database and file storage)

## External services

- Cloudflare Turnstile: captcha on the public forms
- Geoapify or Photon: place search, and naming the area a point is in
- OpenFreeMap: map tiles (no key needed)
- Google: optional staff sign-in
- Resend: optional emails to staff (sign-in codes, takedown notices)

None of these need an account for local development.

## Development setup

### Prerequisites

- [Node.js](https://nodejs.org/en/download), the version in [`.nvmrc`](.nvmrc). With a version manager like [`fnm`](https://github.com/Schniz/fnm) or [`nvm`](https://github.com/nvm-sh/nvm), run `fnm use` or `nvm use` in the project directory
- [pnpm](https://pnpm.io/installation) (it switches to the version pinned in [`package.json`](package.json) by itself)
- [Docker](https://docs.docker.com/get-started/get-docker/) with Docker Compose

### Local development

1. Install dependencies: `pnpm install`
2. Create your environment file: `cp .env.example .env.local`. The values already match the local services.
3. In `.env.local`, set `MEDIA_PROCESSING=off`, unless you plan to [run the worker](docs/media.md#running-the-worker). Otherwise, submissions with files keep waiting to be processed.
4. Start Postgres and the storage bucket: `pnpm services:up`
5. Create the tables: `pnpm db:migrate`
6. Load the label lists: `pnpm db:vocab`
7. Load the sample data: `pnpm db:seed`
8. Create your admin account: `pnpm admin:create you@example.org`
9. Start the dev server: `pnpm dev`
10. Open [http://localhost:3000](http://localhost:3000). To use the staff pages, sign in at `/sign-in` with the email from step 8. The code is printed in the `pnpm dev` terminal.

The storage console is at [http://localhost:9001](http://localhost:9001) (user `rustfs-dev`, password `rustfs-dev-secret`).

**Without Docker:** point `DATABASE_URL` at any Postgres with PostGIS and `pg_trgm`, and set `NEXT_PUBLIC_STORAGE_DRIVER=none` to turn off uploads.

### Useful commands

| Command                                    | What it does                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `pnpm lint`, `pnpm typecheck`, `pnpm test` | Check your changes                                                                   |
| `pnpm format`                              | Format the code                                                                      |
| `pnpm services:down`                       | Stop the local services and keep their data                                          |
| `pnpm services:reset`                      | Delete the local services' data and start again                                      |
| `pnpm db:generate`                         | Create a migration after [changing the schema](docs/database.md#changing-the-schema) |
| `pnpm db:reset`                            | Delete all content and reload the sample data                                        |
| `pnpm db:studio`                           | Browse the database                                                                  |

This version of Next.js has breaking changes compared to older ones. Its guides are in `node_modules/next/dist/docs/`, see [`AGENTS.md`](AGENTS.md).

## Production deployment

### Website

The website runs on Vercel, with Neon for the database and file storage. Any Postgres with PostGIS and any S3-compatible bucket should work too.

1. Create a Postgres database, and a private S3-compatible bucket with an access key.
2. Create a [Turnstile](https://developers.cloudflare.com/turnstile/) widget for your domain.
3. Set up the database from your computer. A variable set in the shell wins over `.env.local`:

   ```bash
   export DATABASE_URL="<production connection string>"
   pnpm db:migrate
   pnpm db:vocab
   pnpm admin:create you@example.org
   unset DATABASE_URL
   ```

4. Allow your domain to upload to the bucket, and delete abandoned uploads after a day. See [Setting up a bucket](docs/media.md#setting-up-a-bucket).
5. Import the repository into a new Vercel project. The default Next.js settings work, and [`vercel.json`](vercel.json) schedules the daily cleanup.
6. Add the [environment variables](#environment-variables) below to the project, then deploy.
7. Sign in at `/sign-in`. Without email or Google set up, [make yourself a sign-in link](docs/staff-sign-in.md#without-email-sign-in-links).

**Migrations don't run on deploy.** When a change adds one, run `pnpm db:migrate` against the production database as in step 3.

### Environment variables

[`.env.example`](.env.example) describes every variable. Production needs these:

| Variable                                                                                                   | What to set                                                             |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`                                                                                             | The Postgres connection string                                          |
| `BETTER_AUTH_SECRET`, `IP_HASH_SECRET`, `CRON_SECRET`                                                      | A different secret for each: `openssl rand -base64 32`                  |
| `BETTER_AUTH_URL`                                                                                          | The site's public URL                                                   |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`                                                   | The keys from step 2                                                    |
| `NEXT_PUBLIC_STORAGE_DRIVER`                                                                               | `s3`                                                                    |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | Your bucket's details                                                   |
| `RESEND_API_KEY` and `EMAIL_FROM`, or `SIGN_IN_DELIVERY=links`                                             | How staff get [sign-in codes](docs/staff-sign-in.md#how-people-sign-in) |
| `WORKER_SECRET`, or `MEDIA_PROCESSING=off`                                                                 | Whether uploads are [processed by the worker](#worker)                  |

Recommended: `GEOCODER=geoapify` with `GEOAPIFY_API_KEY` (the default place search is slow), and `NEXT_PUBLIC_DEFAULT_VIEW` for where the map opens. Optional: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for [Google sign-in](docs/staff-sign-in.md#setting-up-google-sign-in).

`NEXT_PUBLIC_*` variables are built into the site, so redeploy after changing them.

### Worker

The worker isn't running in production yet, so the live site has `MEDIA_PROCESSING=off`. It can run on any machine or container host that stays on. Build it from the repository root and give it the website's `WORKER_SECRET`:

```bash
docker build -f worker/Dockerfile -t story-map-worker .
docker run -d --restart unless-stopped \
  -e WORKER_SECRET="<same as the website>" \
  -e WORKER_APP_URL="https://your-site.example" \
  story-map-worker
```

Then remove `MEDIA_PROCESSING=off` from the website and redeploy. Uploads made in the meantime are still queued, so the worker processes those too.

> [!WARNING]
> Without a worker, `MEDIA_PROCESSING` has to be `off`, and published videos and recordings keep their hidden data, which can include where they were made. Photos are cleaned in the browser either way. See [Processing uploaded files](docs/media.md#processing-uploaded-files).

## Documentation

- [Content, roles and moderation](docs/content-workflow.md): how content gets published and taken down, who can do what, and every page
- [Staff sign-in](docs/staff-sign-in.md): accounts, sign-in links and Google sign-in
- [Database](docs/database.md): schema changes, commands, conventions and tests
- [Media](docs/media.md): uploads, storage and the processing worker
- [Maps and place search](docs/maps.md): map components, loading points and geocoding

## Open source

We plan to open source this project. It doesn't have a license yet, so for now the code isn't licensed for reuse, and we aren't taking outside contributions. We'll add a license and a contributing guide when it's ready.
