/**
 * Reports and moderators' decisions (`ModerationRepository`), for the Drizzle store. Holds use the
 * same `held_at` / `held_reason` columns the visibility rule already checks.
 */
import { and, count, desc, eq, gte, inArray, isNotNull, lt, or, sql } from "drizzle-orm"
import {
  REPORT_HOLD_THRESHOLD,
  REPORT_HOLD_WINDOW_DAYS,
  REPORT_KEPT_THRESHOLD,
  REPORT_REASONS,
  type ModerationItem,
  type Report,
  type ReportTarget,
} from "@/lib/domain/schema"
import { newId } from "@/lib/ids"
import { NotFoundError, WorkflowError, type ModerationRepository } from "../repository"
import { insertAudit, type Db } from "./drizzle-store"
import { toIso, toPoint, toReport } from "./mappers"
import { points, reports, stories } from "./schema"

const DAY_MS = 24 * 60 * 60 * 1000
const now = () => new Date()

const entityName = (t: ReportTarget) => (t.type === "point" ? "Point" : "Story")
const onTarget = (t: ReportTarget) => eq(t.type === "point" ? reports.pointId : reports.storyId, t.id)
const targetColumns = (t: ReportTarget) =>
  t.type === "point" ? { pointId: t.id, storyId: null } : { pointId: null, storyId: t.id }

/** Spacing and case don't make a copied text different. */
const sameText = (text: string) =>
  sql`lower(regexp_replace(btrim(${reports.justification}), ${"\\s+"}, ' ', 'g')) = ${text.trim().toLowerCase().replace(/\s+/g, " ")}`

/** The item's title, status and hold, locking its row until the transaction ends; null if it's gone. */
async function lockTarget(tx: Db, t: ReportTarget) {
  const [row] =
    t.type === "point"
      ? await tx
          .select({ title: points.title, status: points.status, heldAt: points.heldAt })
          .from(points)
          .where(eq(points.id, t.id))
          .for("update")
      : await tx
          .select({ title: stories.title, status: stories.status, heldAt: stories.heldAt })
          .from(stories)
          .where(eq(stories.id, t.id))
          .for("update")
  return row ?? null
}

/** Hold (a reason) or release (null). Not an edit: `updatedAt` stays. */
async function setHeld(tx: Db, t: ReportTarget, reason: string | null) {
  const values = reason === null ? { heldAt: null, heldReason: null } : { heldAt: now(), heldReason: reason }
  if (t.type === "point") await tx.update(points).set(values).where(eq(points.id, t.id))
  else await tx.update(stories).set(values).where(eq(stories.id, t.id))
}

/** `point_id`/`story_id` = the outer row's id, written out (Drizzle would print it unqualified). */
const hasOpenReports = (type: ReportTarget["type"]) =>
  sql`exists (select 1 from ${reports} r where r.${sql.raw(type === "point" ? "point_id" : "story_id")} = ${sql.raw(
    type === "point" ? `"points"."id"` : `"stories"."id"`,
  )} and r.status = 'open')`

export function moderationRepository(db: Db): ModerationRepository {
  return {
    async report(input) {
      const { target } = input
      const justification = input.justification.trim()
      const { severe } = REPORT_REASONS[input.reason]
      return db.transaction(async (tx) => {
        // Locked, so reports on one item are counted one at a time.
        const item = await lockTarget(tx, target)
        if (!item) throw new NotFoundError(entityName(target), target.id)

        const sameReporter = input.ipHash
          ? or(eq(reports.reporterKey, input.reporterKey), eq(reports.ipHash, input.ipHash))
          : eq(reports.reporterKey, input.reporterKey)
        const [already] = await tx
          .select({ id: reports.id })
          .from(reports)
          .where(and(onTarget(target), sameReporter))
          .limit(1)
        if (already) return { status: "duplicate" }

        // The same words as another report today: copied, so probably a campaign.
        const repeated =
          !input.spam &&
          !!justification &&
          (
            await tx
              .select({ id: reports.id })
              .from(reports)
              .where(and(gte(reports.createdAt, new Date(Date.now() - DAY_MS)), sameText(justification)))
              .limit(1)
          ).length > 0
        const spam = !!input.spam || repeated

        const [row] = await tx
          .insert(reports)
          .values({
            id: newId("rpt"),
            ...targetColumns(target),
            reason: input.reason,
            severe,
            justification,
            reporterKey: input.reporterKey,
            ipHash: input.ipHash ?? null,
            spam,
            createdAt: now(),
          })
          .onConflictDoNothing()
          .returning()
        if (!row) return { status: "duplicate" }

        let held = false
        if (!spam && !item.heldAt) {
          const [kept] = await tx
            .select({ id: reports.id })
            .from(reports)
            .where(and(onTarget(target), eq(reports.reason, input.reason), eq(reports.status, "kept")))
            .limit(1)
          const [{ reporters }] = await tx
            .select({ reporters: sql<number>`count(distinct ${reports.reporterKey})::int` })
            .from(reports)
            .where(
              and(
                onTarget(target),
                eq(reports.status, "open"),
                eq(reports.spam, false),
                gte(reports.createdAt, new Date(Date.now() - REPORT_HOLD_WINDOW_DAYS * DAY_MS)),
              ),
            )
          held = kept ? reporters >= REPORT_KEPT_THRESHOLD : severe || reporters >= REPORT_HOLD_THRESHOLD
          if (held) {
            const reason = `Reported: ${REPORT_REASONS[input.reason].label}`
            await setHeld(tx, target, reason)
            await insertAudit(tx, {
              actorId: null,
              action: target.type === "point" ? "point.hold" : "story.hold",
              entityType: target.type,
              entityId: target.id,
              note: reason,
              details: { title: item.title, reporters },
            })
          }
        }
        return { status: "recorded", report: toReport(row), held }
      })
    },

    async queue() {
      const open = (
        await db.select().from(reports).where(eq(reports.status, "open")).orderBy(desc(reports.createdAt))
      ).map(toReport)
      const ids = (type: ReportTarget["type"]) => [
        ...new Set(open.filter((r) => r.target.type === type).map((r) => r.target.id)),
      ]
      const columns = <T extends typeof points | typeof stories>(t: T) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        heldAt: t.heldAt,
        heldReason: t.heldReason,
      })
      const [pointRows, storyRows] = await Promise.all([
        db
          .select(columns(points))
          .from(points)
          .where(or(isNotNull(points.heldAt), inArray(points.id, ids("point")))),
        db
          .select(columns(stories))
          .from(stories)
          .where(or(isNotNull(stories.heldAt), inArray(stories.id, ids("story")))),
      ])
      type Row = (typeof pointRows)[number] | (typeof storyRows)[number]
      const item = (type: ReportTarget["type"], row: Row): ModerationItem => {
        const own: Report[] = open.filter((r) => r.target.type === type && r.target.id === row.id)
        const heldAt = row.heldAt ? toIso(row.heldAt) : null
        return {
          target: { type, id: row.id },
          title: row.title,
          status: row.status,
          heldAt,
          heldReason: row.heldReason,
          reports: own,
          severe: own.some((r) => r.severe && !r.spam),
          since: own.at(-1)?.createdAt ?? heldAt!,
        }
      }
      return [...pointRows.map((r) => item("point", r)), ...storyRows.map((r) => item("story", r))].sort(
        (a, b) => Number(b.severe) - Number(a.severe) || a.since.localeCompare(b.since),
      )
    },

    async countQueue() {
      const [[{ p }], [{ s }]] = await Promise.all([
        db
          .select({ p: count() })
          .from(points)
          .where(or(isNotNull(points.heldAt), hasOpenReports("point"))),
        db
          .select({ s: count() })
          .from(stories)
          .where(or(isNotNull(stories.heldAt), hasOpenReports("story"))),
      ])
      return p + s
    },

    async hold(target, reason, by) {
      const note = reason.trim() || "Held by an admin"
      await db.transaction(async (tx) => {
        const item = await lockTarget(tx, target)
        if (!item) throw new NotFoundError(entityName(target), target.id)
        // Before that it's in the screening queue, which accepts or rejects it.
        if (target.type === "point" && item.status !== "accepted")
          throw new WorkflowError("Only an accepted point can be taken down. Handle this one under Submissions.")
        await setHeld(tx, target, note)
        await insertAudit(tx, {
          actorId: by,
          action: target.type === "point" ? "point.hold" : "story.hold",
          entityType: target.type,
          entityId: target.id,
          note,
          details: { title: item.title },
        })
      })
    },

    async decide(target, decision) {
      const { by } = decision
      const note = decision.note.trim() || null
      return db.transaction(async (tx) => {
        const item = await lockTarget(tx, target)
        if (!item) throw new NotFoundError(entityName(target), target.id)
        const closed = await tx
          .update(reports)
          .set({ status: decision.action === "keep" ? "kept" : "upheld", closedAt: now(), closedBy: by })
          .where(and(onTarget(target), eq(reports.status, "open")))
          .returning({ id: reports.id })
        const audit = (action: "release" | "remove", details: Record<string, unknown> = {}) =>
          insertAudit(tx, {
            actorId: by,
            action: `${target.type}.${action}`,
            entityType: target.type,
            entityId: target.id,
            note,
            details: { title: item.title, reports: closed.length, ...details },
          })

        if (decision.action !== "remove") {
          await setHeld(tx, target, null)
          await audit("release", { decision: decision.action })
          return { deleted: null }
        }
        if (target.type === "story") {
          // Offline until it's reviewed again; the note is what its curators see in the editor.
          await tx
            .update(stories)
            .set({
              status: "draft",
              reviewedAt: now(),
              reviewedBy: by,
              reviewNote: note ?? "Taken offline by a moderator",
              heldAt: null,
              heldReason: null,
              updatedAt: now(),
            })
            .where(eq(stories.id, target.id))
          await audit("remove", { from: item.status })
          return { deleted: null }
        }
        if (decision.deleteNow) {
          const [row] = await tx.delete(points).where(eq(points.id, target.id)).returning()
          await audit("remove", { from: item.status, deleted: true })
          return { deleted: toPoint(row) }
        }
        // Rejected like a screened-out submission: out of the pool and its stories, purged after 30 days.
        await tx
          .update(points)
          .set({
            status: "rejected",
            screenedAt: now(),
            screenedBy: by,
            rejectedReason: note ?? "Removed by a moderator",
            heldAt: null,
            heldReason: null,
          })
          .where(eq(points.id, target.id))
        await audit("remove", { from: item.status })
        return { deleted: null }
      })
    },

    async clearIpHashes(before) {
      const rows = await db
        .update(reports)
        .set({ ipHash: null })
        .where(and(isNotNull(reports.ipHash), lt(reports.createdAt, before)))
        .returning({ id: reports.id })
      return rows.length
    },

    async purgeClosed(before) {
      const rows = await db
        .delete(reports)
        .where(and(isNotNull(reports.closedAt), lt(reports.closedAt, before)))
        .returning({ id: reports.id })
      return rows.length
    },
  }
}
