import type { Camera, ChapterConnection, ChapterDraft, LngLat, StoryDetail, StoryInput } from "@/lib/domain/schema"
import { newId } from "@/lib/ids"

export type EditorChapter = {
  id: string
  title: string
  narrative: string
  connection: ChapterConnection
  route: LngLat[]
  camera: Camera | null
  points: { pointId: string; note: string }[]
}

// TODO(review): the editor stops setting the status once it uses submit / withdraw.
export type EditorMeta = { title: string; summary: string; status: NonNullable<StoryInput["status"]> }

export type EditorState = { meta: EditorMeta; chapters: EditorChapter[] }

export type EditorMode = "select" | "add" | "route"

export function stateFromStory(story: StoryDetail): EditorState {
  return {
    meta: { title: story.title, summary: story.summary, status: story.status === "published" ? "published" : "draft" },
    chapters: story.chapters.map((c) => ({
      id: c.id,
      title: c.title,
      narrative: c.narrative,
      connection: c.connection,
      route: c.route,
      camera: c.camera,
      points: c.points.map((cp) => ({ pointId: cp.pointId, note: cp.note })),
    })),
  }
}

export const toDrafts = (chapters: EditorChapter[]): ChapterDraft[] => chapters.map((c) => ({ ...c }))

export const newChapterId = () => newId("ch")
