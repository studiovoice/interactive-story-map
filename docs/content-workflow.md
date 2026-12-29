# Content, roles and moderation

How something gets from an anonymous upload to the public map, who can do what along the way, and how it's taken down
again. For how staff sign in, see [Staff sign-in](staff-sign-in.md).

## Concepts

| Thing          | What it is                                                                                                                                                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Point**      | One contribution at a place and time: a photo, video, audio clip or document (or no file, for a note), plus a description and labels. Its type is derived from its file. Points stand on their own and can be used by any number of stories. |
| **Collection** | A big umbrella project, such as a campaign or movement ("Spring Mobilization 2026"). Holds stories.                                                                                                                                          |
| **Story**      | One event inside a collection ("March over the Brooklyn Bridge"). Draft, in review or published.                                                                                                                                             |
| **Chapter**    | An ordered section of a story. Groups points and sets how they connect: **Path** (a drawn route revealed as it plays, such as a march) or **Timeline** (chronological, no line).                                                             |

Within a story, a point belongs to at most one chapter. A chapter can have a saved camera view; otherwise the map fits
its points.

Points are labelled with **issues** (what they're about) and their files with **space types** (what kind of place they
show). Both lists come from [`data/vocab`](../data/vocab): edit the CSVs, then run `pnpm db:vocab`. An entry's id comes
from its label, so renaming a label creates a new entry. Entries removed from a CSV stay in the database, since points
may use them.

## From submission to published story

```mermaid
flowchart LR
  public(["Public submission"]) --> submitted
  staff(["Staff add a point"]) --> pool

  subgraph points["Points"]
    submitted -- "admin accepts" --> pool["accepted<br/>(the pool)"]
    submitted -- "admin rejects" --> rejected["rejected<br/>(deleted after 30 days)"]
  end

  subgraph stories["Stories"]
    draft -- "curator submits" --> review["in review"]
    review -- "admin publishes" --> published
    review -- "sent back with a note" --> draft
    published -- "withdraw to edit" --> draft
  end

  pool -- "curator adds to a story" --> draft
```

**A point is public only while it's in a published story.** It must also be accepted, and neither it nor that story may
be held for moderation. This is worked out on every read (`visiblePoints` in
[`drizzle-store.ts`](../src/lib/data/drizzle/drizzle-store.ts)), never stored. So publishing a story makes its points
public, and withdrawing it hides the ones that aren't in another published story.

Details worth knowing:

- Submissions with a file wait for [processing](media.md#processing-uploaded-files) before they reach the screening
  queue.
- Nobody can edit a story while it's in review. Curators withdraw a published story to edit it, which takes it offline
  until it's approved again. Admins can also fix a published story in place, or publish their own drafts directly.
- Staff decisions (accepting, publishing, taking down, changing roles) are recorded in the audit log.
- Guestbook entries (`/guestbook`) are public submissions too, but are only shown in stories, never on the map or in
  Browse. The exhibition is set up in [`src/lib/guestbook.ts`](../src/lib/guestbook.ts).

## Roles

The public never signs in. Staff have one of two roles:

| Action                                                    |                 Curator                 | Admin |
| --------------------------------------------------------- | :-------------------------------------: | :---: |
| See the pool, collections and drafts                      |                    ✓                    |   ✓   |
| Add points straight to the pool                           |                    ✓                    |   ✓   |
| Label points: issues, tags, space types, time             |                    ✓                    |   ✓   |
| Edit a point's text, location or file; delete a point     |                                         |   ✓   |
| Create and edit collections and draft stories             |                    ✓                    |   ✓   |
| Submit a story for review; withdraw one to edit it        |                    ✓                    |   ✓   |
| Delete a story                                            |            their own drafts             |   ✓   |
| Delete a collection                                       | only if they may delete all its stories |   ✓   |
| Screen public submissions                                 |                                         |   ✓   |
| Publish stories or send them back; pick the featured ones |                                         |   ✓   |
| Handle reports and take content down                      |                                         |   ✓   |
| Invite staff, change roles, disable accounts              |                                         |   ✓   |

[`src/lib/auth/permissions.ts`](../src/lib/auth/permissions.ts) is the list the code uses, and
[`src/lib/stories/workflow.ts`](../src/lib/stories/workflow.ts) has the rules per story status. Every server action
checks permissions itself, because server actions are public endpoints; hiding a button is never enough.
[`src/proxy.ts`](../src/proxy.ts) only redirects signed-out visitors away from staff pages.

## Reports and takedowns

Anyone can report a public point or story, with a reason and an explanation.

- **Severe reasons** (personal information, putting someone at risk, sexual content or minors, threats) hide the item
  on the first report.
- **Other reasons** hide it once 3 different people report it within a week.
- If a moderator already kept the item up for that reason, it takes 6 reports to hide it again.

Reports that look like spam are kept, but never hide anything. Everything reported lands in `/admin/review/reports`,
where an admin keeps, fixes or removes the item. Admins can also take something down without a report. When email is set
up, they're emailed whenever reports take something down. The reasons and limits are in
[`src/lib/domain/schema.ts`](../src/lib/domain/schema.ts).

## Protecting contributors and preventing spam

- **Hidden locations.** A point's location is exact, approximate (somewhere within a radius) or hidden. For a hidden
  one, the server saves a center shifted to a random spot inside the circle, never the exact spot. The same sender's
  points from the same pin get the same shift, so several of them can't be averaged to find it. See
  [`location.ts`](../src/lib/location.ts) and [`shift.ts`](../src/lib/submissions/shift.ts).
- **Area names.** A hidden point's neighbourhood is looked up before the spot is shifted. The spot goes to the place
  search service once for this, and isn't saved.
- **IP addresses** of submitters and reporters are only stored as keyed hashes that change daily, and are cleared after
  a few days. See [`ip.ts`](../src/lib/submissions/ip.ts).
- **Limits.** The public forms use Cloudflare Turnstile. Submissions are limited to 20 per hour per IP, and reports to 5
  per day per person. The guestbook has no IP limit, since visitors may share one Wi-Fi network.

The privacy policy ([`src/lib/legal/privacy.ts`](../src/lib/legal/privacy.ts)) describes this behaviour to visitors.
Update it whenever the behaviour changes.

## Pages

| Route                                                 | Who      | What it does                                                                       |
| ----------------------------------------------------- | -------- | ---------------------------------------------------------------------------------- |
| `/`                                                   | Everyone | Home page, with the featured stories                                               |
| `/map`                                                | Everyone | Map of the points, with search. `?point=<id>` opens one                            |
| `/browse`                                             | Everyone | The map's points as filterable cards                                               |
| `/stories`                                            | Everyone | Every published story, by collection                                               |
| `/stories/[id]`                                       | Everyone | Story playback. `?at=<pointId>` starts at a point, `&autoplay=1` plays             |
| `/submit`                                             | Everyone | Share something, without an account                                                |
| `/guestbook`                                          | Everyone | The exhibition's guestbook: a photo, a message or both                             |
| `/terms`, `/privacy`                                  | Everyone | Terms of service and privacy policy (text in `src/lib/legal/`)                     |
| `/sign-in`                                            | Everyone | Staff sign-in                                                                      |
| `/points`                                             | Staff    | The pool: accepted points, with filters and labelling                              |
| `/points/new`, `/points/[id]/edit`                    | Staff    | Point form. `?lng=&lat=` places the pin. Curators only get the labels when editing |
| `/collections`, `/collections/[id]`                   | Staff    | Collections and their stories                                                      |
| `/stories/[id]/edit`                                  | Staff    | Story editor: chapters, points, routes, camera views and notes                     |
| `/admin/review/submissions`, `…/stories`, `…/reports` | Admins   | The review queues                                                                  |
| `/admin/users`                                        | Admins   | Invite and manage staff                                                            |
