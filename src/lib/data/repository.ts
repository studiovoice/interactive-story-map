/**
 * The persistence contract. UI code and server actions only talk to `DataStore`;
 * nothing outside `src/lib/data/drizzle/` knows how data is stored. The contract tests
 * (`src/lib/data/__tests__/contract.ts`) describe how any implementation must behave.
 */
import type {
  ChapterDraft,
  Collection,
  LngLat,
  MapPoint,
  PointDetail,
  PointPage,
  PointSearchResult,
  CollectionInput,
  CollectionSummary,
  Point,
  PointInput,
  PointOrigin,
  PointSource,
  Story,
  StoryDetail,
  StoryInput,
  StorySummary,
} from "@/lib/domain/schema"

/**
 * Who a read is for. `public` (signed-out visitors) only sees published stories: draft stories
 * don't load, don't count and aren't listed where a point is used. `staff` sees everything.
 * Required on every read that differs, so a new caller has to decide (no open default).
 */
export type Audience = "public" | "staff"
export type ReadOptions = { audience: Audience }

export interface PointRepository {
  list(): Promise<Point[]>
  get(id: string): Promise<Point | null>
  /**
   * `origin` says who made it (default: staff, creator unknown). Set by the server from the
   * session, never from user input.
   */
  create(input: PointInput, origin?: PointOrigin): Promise<Point>
  update(id: string, input: Partial<PointInput>): Promise<Point>
  /** Also removes the point from any chapters it is in. */
  delete(id: string): Promise<void>
  /**
   * Lightweight rows for drawing points on a map.
   * Stage 2 (see README): takes a map tile / bbox and returns only the points (or clusters) in it.
   * `inStory` only counts stories the audience may see.
   */
  mapList(opts: ReadOptions): Promise<MapPoint[]>
  /** One point plus the stories that use it (only those the audience may see), for the details panel. */
  detail(id: string, opts: ReadOptions): Promise<PointDetail | null>
  /** Text search over title, description, place name and tags. */
  search(opts: PointSearchOptions): Promise<PointSearchResult>
  /**
   * One page of points, most recently updated first, for the points table. `q` matches like
   * `search`. A page past the end has no rows (but still the total). `storyCount` only counts
   * stories the audience may see.
   */
  page(opts: PointPageOptions): Promise<PointPage>
}

export type PointPageOptions = ReadOptions & {
  q?: string
  /** Only points from the public or from staff. */
  source?: PointSource
  /** Only points this staff member added. */
  createdBy?: string
  /** 1-based. */
  page?: number
  pageSize?: number
}

export const DEFAULT_PAGE_SIZE = 50

/** Clamp paging input to whole numbers ≥ 1. */
export function pageBounds({ page = 1, pageSize = DEFAULT_PAGE_SIZE }: Pick<PointPageOptions, "page" | "pageSize">) {
  const size = Math.max(1, Math.floor(pageSize) || DEFAULT_PAGE_SIZE)
  const n = Math.max(1, Math.floor(page) || 1)
  return { limit: size, offset: (n - 1) * size }
}

export type PointSearchOptions = {
  q: string
  /** Rank `top` by distance from here (usually the map center). */
  near?: LngLat
  /** How many full points to return in `top`. */
  limit?: number
  /** Max ids to return. */
  maxIds?: number
}

export interface CollectionRepository {
  list(): Promise<CollectionSummary[]>
  get(id: string): Promise<Collection | null>
  create(input: CollectionInput): Promise<Collection>
  update(id: string, input: Partial<CollectionInput>): Promise<Collection>
  /** Cascades to the collection's stories and chapters (never to points). */
  delete(id: string): Promise<void>
}

export interface StoryRepository {
  listByCollection(collectionId: string): Promise<StorySummary[]>
  get(id: string): Promise<Story | null>
  /** The story with its chapters and points; null if it's missing or the audience may not see it (a draft, for the public). */
  getDetail(id: string, opts: ReadOptions): Promise<StoryDetail | null>
  create(input: StoryInput): Promise<Story>
  update(id: string, input: Partial<Omit<StoryInput, "collectionId">>): Promise<Story>
  delete(id: string): Promise<void>
  /** Replace the story's chapters (and their point memberships) with `chapters`, in order. */
  saveChapters(storyId: string, chapters: ChapterDraft[]): Promise<StoryDetail>
}

export interface DataStore {
  points: PointRepository
  collections: CollectionRepository
  stories: StoryRepository
}

export class NotFoundError extends Error {
  constructor(entity: string, id: string) {
    super(`${entity} ${id} not found`)
    this.name = "NotFoundError"
  }
}
