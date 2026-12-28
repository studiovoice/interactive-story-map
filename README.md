# VOICE Platform

A public map and archive of what people did, saw and felt in public space. Anyone can share a photo, video, recording or note at a place and time, without an account. The VOICE team reviews what's shared and groups it into stories that play back on the map.

This is a new version of the VOICE platform, following [studiovoice/web](https://github.com/studiovoice/web).

> **Early days:** this is an MVP and still changing. Expect missing features and rough edges.

## Concepts

| Thing          | What it is                                                                                                                                                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Point**      | One upload at a place and time: one photo, video, audio clip or document (or none, for a note), plus description and tags. Its type is derived from its file. Points stand on their own and can be reused by any number of stories. |
| **Collection** | A big umbrella project, such as a campaign or movement ("Spring Mobilization 2026"). Holds stories.                                                                                                                                 |
| **Story**      | One event inside a collection ("March over the Brooklyn Bridge"). Draft or published.                                                                                                                                               |
| **Chapter**    | An ordered section of a story. Groups points and sets how they connect: **Path** (a drawn route revealed as it plays, e.g. a march) or **Timeline** (chronological, no line).                                                       |

A point's location can be **exact**, **approximate** (somewhere within a radius) or **hidden for privacy**. For
hidden points the server stores a center moved to a random spot inside the circle, and the exact spot is never
saved (see [`src/lib/location.ts`](src/lib/location.ts)). Fuzzy points are drawn as dashed circles (can be turned off in
the header's settings menu), and routes don't snap to them.

Within a story a point belongs to at most one chapter. Chapters can each have a saved camera view; otherwise they fit
their points.

## Getting started

The app runs with `pnpm dev`; `docker-compose.yml` runs Postgres (with PostGIS) and
[RustFS](https://github.com/rustfs/rustfs), an S3-compatible object store for uploads.

```bash
pnpm install
cp .env.example .env.local   # Postgres + uploads, matching docker-compose.yml
pnpm services:up             # start Postgres + RustFS, create the bucket
pnpm db:migrate              # create the tables
pnpm db:vocab                # load the label lists (issues, space types) from data/vocab/*.csv; rerun after editing them
pnpm db:seed                 # load data/seed.json (or: pnpm db:seed data/db.json to import old json-driver data)
pnpm admin:create you@example.org   # your staff account (see "Staff sign-in")
pnpm dev                     # http://localhost:3000
```

The seed is the prototype's fictional Brooklyn Bridge story plus 26 unrelated nearby points. The RustFS console is at
http://localhost:9001 (log in with `rustfs-dev` / `rustfs-dev-secret`). `pnpm services:down` stops the services and
keeps the data; `pnpm services:reset` wipes it. `pnpm db:reset` re-seeds the database.

Postgres is required. Without Docker, point `DATABASE_URL` at any Postgres with PostGIS and `pg_trgm` (a local install
or a hosted one such as Neon). Without a bucket, set `NEXT_PUBLIC_STORAGE_DRIVER=none`; media can then only be linked
by URL.

Other scripts: `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm test` (see "Tests"),
`pnpm db:generate` (new migration after changing the schema), `pnpm db:studio`, `pnpm auth:schema` (regenerate Better
Auth's tables after changing its plugins).

## Staff sign-in

Only staff (admins and curators) have accounts; the public never signs in. Sign-in uses
[Better Auth](https://www.better-auth.com) with one-time email codes, and optionally Google: no passwords and no
sign-up. See [`docs/plans/auth-and-roles.md`](docs/plans/auth-and-roles.md) for roles and the plan.

- `pnpm admin:create <email> [--name <name>] [--role admin|curator]` creates an account, or changes an existing one's
  role (and un-bans it). Defaults to `admin`. That's how the first admin gets in.
- Sign in at `/sign-in` (or "Sign in" in the header). Without `RESEND_API_KEY` the code is printed in the `pnpm dev`
  terminal instead of emailed.
- Codes have 6 digits, expire after 10 minutes, work once and allow 3 tries. Sessions last 7 days and renew while in
  use.
- Production needs `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `RESEND_API_KEY` and `EMAIL_FROM` (see `.env.example`).
- **No email yet?** Set `SIGN_IN_DELIVERY=links` (then `RESEND_API_KEY` isn't needed). Nothing is emailed: inviting
  someone at `/admin/users` gives you a one-time sign-in link to send them by chat, and "Get sign-in link" on their
  row makes a new one whenever they need to sign in again. Links work once, for an hour, and are logged. The first
  admin gets one with `pnpm admin:sign-in-link you@example.org` (also handy if every admin is signed out). Switch back
  to email by unsetting it. Takedown notices to admins aren't emailed meanwhile: check the Reports queue.
- **Sign in with Google** is optional and sits next to codes. The button shows once both keys are set: see
  "Setting up Google sign-in" below.

Code: [`src/lib/auth/`](src/lib/auth) (`config.ts` the setup, `permissions.ts` roles, `server.ts` `auth` and
`getViewer()`, `client.ts` for the browser), routes at `/api/auth/*`. Its tables are in their own Postgres schema,
`auth` (`auth.users`, `auth.sessions`, …; our content stays in `public`), defined in
[`src/lib/data/drizzle/auth-schema.ts`](src/lib/data/drizzle/auth-schema.ts).

**Roles.** `admin` does everything. `curator` manages collections and stories (including publishing and deleting),
adds points, and edits a point's time and tags only. Every server action checks permissions
([`src/lib/auth/permissions.ts`](src/lib/auth/permissions.ts) is the list), staff pages check the viewer, and
[`src/proxy.ts`](src/proxy.ts) sends signed-out visitors from staff pages to `/sign-in`. The public sees the home page, the map and
story playback. Each point records whether staff or the public added it, and which staff member.

### Setting up Google sign-in

1. In [Google Cloud](https://console.cloud.google.com/auth/clients), create an OAuth client of type "Web application".
2. Add a redirect URI for each address the app runs at: `<BETTER_AUTH_URL>/api/auth/callback/google`, such as
   `http://localhost:3000/api/auth/callback/google`.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then restart `pnpm dev`, or redeploy (`/sign-in` is prerendered).
4. Under [Branding](https://console.cloud.google.com/auth/branding), link the live site's `/privacy` and `/terms`.

Who gets in:

- **Only invited people**, with the Google account of the email they were invited with. Their first Google sign-in links
  to their account, which keeps its name and role. We store the Google account's ID, but no Google tokens.
- **Our invite check is what keeps others out, not Google.** Google's test user list doesn't apply to apps that only ask
  for name, email and profile, so any Google account can get as far as our check, even while the app is in "Testing".
- **Someone who isn't invited** is sent back to `/sign-in` with an error, and no account is made. Google has already sent
  us their name, email and picture by then (we don't save them), so it emails them that they shared data with the app and
  lists it in their Google account. We can't prevent that from our side.

## Screens

| Route                              | What it does                                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                | Home page: what VOICE is, and the featured stories, which admins pick there. Sections are in `src/components/home/`.                                                            |
| `/map`                             | Map of every point (clustered when zoomed out). Search, click for details, "Play from here" into any story that uses the point, drop a new point on the map.                    |
| `/points`                          | Table of points with search, an "Added by" filter, edit and delete (staff).                                                                                                     |
| `/points/new`, `/points/[id]/edit` | Point form with a map location picker (`?lng=&lat=` pre-fills the pin).                                                                                                         |
| `/collections`                     | Collections grid; create.                                                                                                                                                       |
| `/collections/[id]`                | Collection detail: edit/delete it, list/create/delete its stories.                                                                                                              |
| `/stories`                         | Every published story, under its collection, latest first. Public.                                                                                                              |
| `/stories/[id]`                    | Playback: the prototype's story view, driven by real data. `?at=<pointId>` starts at a point, `&autoplay=1` plays.                                                              |
| `/guestbook`                       | The exhibition's guestbook: a photo, a message or both. Entries are only shown in stories, not on the map. Set up in `src/lib/guestbook.ts`.                                    |
| `/terms`, `/privacy`               | Terms of service (people agree to them when they submit) and privacy policy. Their text is in `src/lib/legal/`.                                                                 |
| `/sign-in`                         | Staff sign-in with an emailed code.                                                                                                                                             |
| `/stories/[id]/edit`               | Story editor: chapters (add, reorder, delete), points per chapter (from the map or a searchable list), path/timeline, route drawing, camera, notes. Save with the button or ⌘S. |

## Project layout

```
src/
  app/                      routes (thin: fetch data inside <Suspense>, render a component)
  components/
    map/                    MapLibre wrapper: <MapView>, <PointsLayer> (many points, WebGL, clustering), <MapLayer> (GeoJSON),
                            <MapMarker> (one DOM marker, React portal), camera helpers, marker CSS
    home/                   the home page's sections
    points/                 explore map, detail panel, table, form, location picker, media/placeholder
    collections/            dialogs and actions for collections/stories
    stories/                player, timeline track, editor, chapter card, point browser
    ui/                     shadcn/ui components (generated)
  lib/
    domain/schema.ts        zod schemas + types for everything (single source of truth)
    auth/                   Better Auth setup, roles and permissions, sign-in emails
    data/                   persistence: DataStore interface, drizzle (Postgres) implementation, contract tests
    storage/                object storage: S3 provider, upload rules, client-safe media URLs
    story/timeline.ts       pure: story → playback timeline (chapter spans, compressed gaps, positions, clock, route front)
    actions.ts              server actions (all mutations)
    queries.ts              server-side reads for pages
    time.ts, geo.ts         helpers
data/seed.json              sample data
drizzle/                    SQL migrations (generated by drizzle-kit)
scripts/                    seed/reset scripts, bucket CORS rules
docker-compose.yml          local Postgres + RustFS
docs/plans/                 plans and decisions
prototype/                  original HTML prototypes
```

## Persistence: Postgres

Pages and server actions only use `store` from `src/lib/data`, which implements the `DataStore` interface in
[`src/lib/data/repository.ts`](src/lib/data/repository.ts), backed by Postgres via [Drizzle](https://orm.drizzle.team)
and `postgres.js` (`DATABASE_URL`; outside production it defaults to the compose database). Tables are in
[`src/lib/data/drizzle/schema.ts`](src/lib/data/drizzle/schema.ts), migrations in `drizzle/`. Locations are PostGIS
`geometry(Point, 4326)`; search uses a trigram-indexed `search_text` column; `saveChapters` and other multi-step writes
run in one transaction.

`data/seed.json` is a snapshot (one array per table: `points`, `collections`, `stories`, `chapters`, `chapterPoints`),
validated by [`src/lib/data/snapshot.ts`](src/lib/data/snapshot.ts) and loaded with `pnpm db:seed`. (An earlier
json-file driver used the same format; its `data/db.json` can be imported with `pnpm db:seed data/db.json`.)

To change the schema: edit `schema.ts`,
`pnpm db:generate`, review the SQL in `drizzle/`, `pnpm db:migrate`. (drizzle-kit 0.31 drops the SRID from geometry
columns; check new geometry columns say `geometry(point, 4326)`.)

IDs are prefixed strings (`pt_…`, `col_…`), used as text primary keys.

**Times:** `capturedAt` is stored as the local wall-clock time at the place (`2026-03-14T10:05`, no offset), and all
math treats it as UTC. Playback then always shows the event's local time, whatever the viewer's timezone. In Postgres
it's a `timestamp` without time zone. Add a `timezone` column if you need real instants.

See [`docs/plans/postgres-and-s3.md`](docs/plans/postgres-and-s3.md) for the decisions and what's left.

## Tests

`pnpm test` runs [Vitest](https://vitest.dev). The `DataStore` contract suite
([`src/lib/data/__tests__/contract.ts`](src/lib/data/__tests__/contract.ts)) runs against the drizzle store on [PGlite](https://pglite.dev) (Postgres with PostGIS compiled to WASM, in-process, no Docker).
Set `TEST_DATABASE_URL` to also run it against a real Postgres (it wipes that database). A second test checks that
`data/seed.json` loads into Postgres and reads back unchanged. Storage tests cover the upload rules and URL signing.

## Media and storage

`MediaAsset` has a `source`: `external` (a plain URL) or `storage` (an object key in our bucket). Points without media
get a generated placeholder scene, like the prototype.

`NEXT_PUBLIC_STORAGE_DRIVER` picks the storage:

- `none` (default): media are linked by URL only; "Upload files" is disabled.
- `s3`: any S3-compatible bucket: RustFS locally, Amazon S3 or Cloudflare R2 in production (set the `S3_*` variables,
  see `.env.example`).

Upload flow: the point form calls the `createMediaUpload` server action, which checks the file's type and size and
returns a presigned PUT to `tmp/<mediaId>/<kind>.<ext>` (e.g. `image.jpg`; the uploader's file name stays out of
URLs). The browser uploads straight to the bucket (no bytes go through
Next.js) and adds `{ source: "storage", storageKey: "tmp/…" }` to the form. When the point is saved, the server checks
each new file in the bucket (a `tmp/` key, exists, allowed type, under `MEDIA_MAX_BYTES`), deletes bad ones, and moves
good ones to `points/<mediaId>/<kind>.<ext>` (copy, save the point, then delete the `tmp/` copy). Files removed from a point,
or of a deleted point, are deleted from the bucket.

Uploads that are never saved (form abandoned, file removed, save failed) stay in `tmp/`, where a bucket lifecycle rule
deletes them after a day ([`scripts/storage/lifecycle.json`](scripts/storage/lifecycle.json)). Because new files must
come from `tmp/`, a point can't claim a file that's already on another point.

The bucket stays private. Stored media are shown through `/api/media/<storageKey>`, which redirects to a short-lived
presigned URL; that's also where access checks go once there's auth. Code: [`src/lib/storage`](src/lib/storage)
(`client.ts` is the browser half, `index.ts` / `s3-storage.ts` / `media.ts` the server half).

A production bucket needs CORS for the app's origin (`PUT`, `GET`, `HEAD`, header `Content-Type`; see
[`scripts/storage/cors.json`](scripts/storage/cors.json)) and the lifecycle rule
([`scripts/storage/lifecycle.json`](scripts/storage/lifecycle.json)). Locally, `pnpm services:up` sets both.

## Loading points on maps

Maps that show many points (explore, the point form's location picker, the story editor) draw them with
[`<PointsLayer>`](src/components/map/points-layer.tsx): one GPU-drawn GeoJSON layer instead of a DOM element per point,
with hover labels and click handling. On the explore map nearby points merge into numbered clusters when zoomed out
(click one to zoom in), and approximate areas only show from street level.

The explore map gets a small `MapPoint` per point (`getMapPoints()` → `store.points.mapList()`: id, title, mediaKinds,
location, precision, in-a-story). Everything else is loaded when a point is opened (`GET /api/points/:id`), and the
search box asks the server (`GET /api/points/search?q=&lat=&lng=`), which returns every matching id (to filter the map)
and the closest few in full. This holds up to tens of thousands of points: with 10,000 the page is about 200 KB
gzipped and panning stays at 60 fps.

Next step, when that's not enough: make `mapList` take a map tile (`/api/points/tiles/{z}/{x}/{y}`) and load tiles as
the map moves, then move the query to PostGIS (a GiST index, and eventually `ST_AsMVT` vector tiles). `PointsLayer`
only needs its data source changed. Still loading everything today: the points table (`/points`) and the story
editor (it needs full points for its chapter lists); both should page or search on the server once data grows.

## Place search

The map search boxes also find places (streets, parks, neighbourhoods, cities) and fly the map there. On the explore
map one box does both: typing filters the points and lists matching points and places together. The point form uses
it to jump to a spot (dropping the pin and filling the place name if they're empty), and the story editor has a
"Jump to a place" box.

The browser calls `GET /api/geocode?q=…&lat=…&lng=…`, which calls [`src/lib/geocoding`](src/lib/geocoding). Results
are biased toward the current map center and cached for a day with `"use cache"`. The default provider is the public
[Photon](https://photon.komoot.io) instance (OpenStreetMap data, fair use, made for search-as-you-type, no key), but it
is often too slow to use (searches taking 30+ seconds and timing out). `GEOCODER=geoapify` with `GEOAPIFY_API_KEY`
uses [Geoapify](https://www.geoapify.com) instead (also OpenStreetMap data; free plan 3,000 requests a day, commercial
use allowed with attribution). The same provider fills in a point's neighbourhood and city. Each provider's required
credit comes back with the results and shows under them. For heavy traffic, self-host Photon and set `PHOTON_URL`, or
add another provider (Pelias, MapTiler, Mapbox) as a new `GEOCODER` case. The public Nominatim server isn't used
because its policy forbids autocomplete.

## Notes

- Next.js 16 with Cache Components: data reads call `connection()` and render inside `<Suspense>`. Mutations call
  `revalidatePath("/", "layout")`. See `AGENTS.md` and `node_modules/next/dist/docs/` for this version's APIs.
- Maps: MapLibre GL 5 with OpenFreeMap tiles (Positron / Dark, following the theme), in globe projection (flat from city
  zoom; pass `projection="mercator"` to `<MapView>` for an always-flat map), with 3D buildings from zoom 14
  (`buildings={false}` turns them off; see [`src/components/map/buildings.ts`](src/components/map/buildings.ts)). Points are drawn by `<PointsLayer>`
  (see "Loading points on maps"); `<MapMarker>` is for a handful of special markers.
- Viewer preferences (theme, map display options) live in the header's settings menu and are stored in localStorage via
  [`src/lib/settings.ts`](src/lib/settings.ts). Add a setting there and a row in `src/components/settings-menu.tsx`.
- **Home area and start view:** every viewer has a home area: the place they picked in the settings menu, or else
  the site's default area (`NEXT_PUBLIC_DEFAULT_VIEW` in `.env`, e.g. a city), or else, if that isn't set, a fit of
  all points. The explore map's ⌂ button goes there. "Map starts at" opens the explore and new-point maps on the
  default area, where you left off, or your chosen place. Story screens follow the story; links with a location
  (`?lng=&lat=`) still win. See [`src/components/map/start-view.ts`](src/components/map/start-view.ts).
- There's no auth yet. Every server action has a `TODO(auth)` spot (see the top of `src/lib/actions.ts`).
