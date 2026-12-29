# Media: uploads, storage and processing

A point's file is either `external` (a plain URL) or `storage` (an object in our bucket). `NEXT_PUBLIC_STORAGE_DRIVER`
picks the storage:

- `s3`: any S3-compatible bucket, such as RustFS locally. Set the `S3_*` variables (see
  [`.env.example`](../.env.example)).
- `none` (when unset): uploads are off, and staff can only link files by URL.

## Uploading a file

Files go straight from the browser to the bucket, not through Next.js:

1. For photos, the browser first makes a new JPEG with only the pixels, so GPS and camera details never leave the
   device. See [`clean-photo.ts`](../src/lib/clean-photo.ts). A photo the browser can't open, such as HEIC outside
   Safari, is refused.
2. A server action checks the file's type and size and returns a presigned upload to `tmp/<mediaId>/<kind>.<ext>`. The
   uploader's own file name is never saved. The public form checks the captcha first, and hands out a signed one-time
   ticket that names the file.
3. The browser uploads the file to the bucket.
4. When the point is saved, the server checks the file in the bucket (it exists, is an allowed type, and is under
   `MEDIA_MAX_BYTES`), then moves it to `points/<mediaId>/`. Because new files must come from `tmp/`, a point can't claim
   another point's file.

Files that are removed from a point, or whose point is deleted, are deleted from the bucket. Uploads that are never saved
stay in `tmp/` until the bucket's lifecycle rule deletes them after a day.

Allowed types are in [`rules.ts`](../src/lib/storage/rules.ts). The public form doesn't take PDFs, since their hidden data
can't be fully removed.

## Showing a file

The bucket is private. Files are served through `/api/media/<storageKey>`, which checks that the viewer may see the
file's point, then redirects to a short-lived presigned URL.

## Processing uploaded files

The worker ([`worker/`](../worker)) removes hidden data (GPS, camera, names) from uploaded files with exiftool and
ffmpeg, and makes thumbnails for photos and videos. It doesn't blur faces.

It runs separately from the website and needs no database or bucket credentials:

1. It polls the website's `/api/worker/*` routes for a job, signed in with `WORKER_SECRET`.
2. It downloads the file from a presigned URL, processes it, and checks that nothing identifying is left.
3. It uploads the results to presigned URLs and reports back.

Jobs wait in Postgres, are tried up to 5 times, and go to another worker if one stops responding for 15 minutes. The
messages between them are defined in [`protocol.ts`](../src/lib/jobs/protocol.ts).

**With processing on (the default), a worker has to be running.** Submissions with files wait for it before they can be
screened, and the public is never served an unprocessed file.

`MEDIA_PROCESSING=off` is for prototypes. Submissions don't wait, and the public gets files as they were uploaded. Photos
were already cleaned in the browser, but **videos and recordings keep their hidden data, GPS included**. The upload
forms warn people about this. Jobs are still queued, so turning processing back on with a worker running works through
the backlog.

### Running the worker

Set `WORKER_SECRET` in `.env.local` (`openssl rand -base64 32`) and restart `pnpm dev`. Then, with ffmpeg and exiftool
installed (`brew install ffmpeg exiftool`):

```bash
WORKER_SECRET=<the same value> pnpm worker          # keeps polling
WORKER_SECRET=<the same value> pnpm worker --once   # empties the queue, then exits
```

The worker doesn't read `.env.local`, so pass its variables in the shell:

| Variable                       | Default                 | What it is                                  |
| ------------------------------ | ----------------------- | ------------------------------------------- |
| `WORKER_SECRET`                | _required_              | Must match the website's                    |
| `WORKER_APP_URL`               | `http://localhost:3000` | The website                                 |
| `WORKER_POLL_SECONDS`          | `10`                    | How long to wait when there's nothing to do |
| `FFMPEG_PATH`, `EXIFTOOL_PATH` | from the `PATH`         | Where the tools are                         |

[`worker/Dockerfile`](../worker/Dockerfile) packages the worker with both tools, for any host that runs containers. The
bucket's presigned URLs must be reachable from there. The local bucket at `localhost:9000` isn't reachable from inside
Docker, so run the worker directly when developing.

## Setting up a bucket

`pnpm services:up` does this for the local bucket. A production bucket needs:

- **CORS**, so browsers can upload to it from the website: `PUT`, `GET` and `HEAD`, with the `Content-Type` header.
  `pnpm storage:cors https://your-site.example` sets this on the bucket in the `S3_*` variables, replacing any rule it
  had. List every origin you need in one command. Without any, it only shows the current rule.
- **A lifecycle rule** that deletes `tmp/` files after a day
  ([`lifecycle.json`](../scripts/storage/lifecycle.json)). Without it, abandoned uploads stay forever.

## Code

[`src/lib/storage`](../src/lib/storage) has the bucket code: `client.ts` is safe for the browser, and `index.ts`,
`s3-storage.ts` and `media.ts` are server only. [`src/lib/jobs`](../src/lib/jobs) has the job queue.
