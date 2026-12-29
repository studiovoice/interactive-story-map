# Staff sign-in

Only staff (admins and curators) have accounts; the public never signs in. Sign-in uses
[Better Auth](https://www.better-auth.com) with one-time codes, and optionally Google. There are no passwords and no
sign-up: people are invited. For what each role can do, see [Roles](content-workflow.md#roles).

## Creating accounts

- **First admin:** `pnpm admin:create you@example.org`. Options: `--name "Your Name"` and `--role admin|curator`
  (default `admin`). Running it for an existing account changes its role and re-enables it if it was disabled.
- **Everyone else:** an admin invites them at `/admin/users`.

The scripts use `DATABASE_URL` from `.env.local`, unless it's set in the shell.

## How people sign in

| Setting                                           | What happens                                                     |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| Local, no `RESEND_API_KEY`                        | The code is printed in the `pnpm dev` terminal                   |
| `RESEND_API_KEY` and `EMAIL_FROM` set             | The code is emailed with [Resend](https://resend.com)            |
| `SIGN_IN_DELIVERY=links`                          | Nothing is emailed; an admin hands out sign-in links (see below) |
| `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set | "Continue with Google" also shows on `/sign-in`                  |

Emailed codes last 10 minutes, work once and allow 3 tries. Sessions last 7 days and renew while in use. Inviting people,
changing roles and disabling accounts need a sign-in from the last day.

### Without email: sign-in links

`SIGN_IN_DELIVERY=links` is for running the site before the organization's email is set up:

- Inviting someone at `/admin/users` gives you a one-time link to send them by chat. "Get sign-in link" on their row
  makes a new one.
- Links work once, for an hour. Making one in the app is recorded in the audit log.
- If every admin is signed out, or for the first admin, run `pnpm admin:sign-in-link you@example.org`. For a deployed
  site, set that site's `DATABASE_URL` and `BETTER_AUTH_URL`, and `SIGN_IN_DELIVERY=links` when you
  run it.
- Takedown notices aren't emailed either, so check the Reports queue.

To switch to email, set `RESEND_API_KEY` and `EMAIL_FROM`, and unset `SIGN_IN_DELIVERY`.

## Setting up Google sign-in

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

## Code

- [`src/lib/auth/`](../src/lib/auth): `config.ts` (the Better Auth setup), `permissions.ts` (roles), `server.ts`
  (`getViewer()` and permission checks), `client.ts` (for the browser), `email.ts` (messages).
- Better Auth's tables are in their own Postgres schema, `auth`; everything else is in `public`. They're defined in
  [`auth-schema.ts`](../src/lib/data/drizzle/auth-schema.ts), which is generated. After changing Better Auth's plugins,
  run `pnpm auth:schema`, then `pnpm db:generate`.
