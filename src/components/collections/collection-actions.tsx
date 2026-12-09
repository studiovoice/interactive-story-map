"use client"

import { EyeIcon, MoreHorizontalIcon, PencilIcon, PlayIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { deleteCollection, deleteStory } from "@/lib/actions"
import type { Collection, StorySummary } from "@/lib/domain/schema"
import { CollectionDialog } from "./collection-dialogs"

/** Edit the collection; delete it only if `canDelete` (the viewer may delete every story in it). */
export function CollectionActions({
  collection,
  storyCount,
  canDelete,
}: {
  collection: Collection
  storyCount: number
  canDelete: boolean
}) {
  const router = useRouter()
  return (
    <>
      <CollectionDialog
        collection={collection}
        trigger={
          <Button variant="outline">
            <PencilIcon /> Edit
          </Button>
        }
      />
      {canDelete && (
        <ConfirmDelete
          title="Delete this collection?"
          description={
            storyCount
              ? `“${collection.title}” and its ${storyCount} ${storyCount === 1 ? "story" : "stories"} will be deleted. Points are kept.`
              : `“${collection.title}” will be deleted.`
          }
          action={() => deleteCollection(collection.id)}
          successMessage="Collection deleted"
          onDone={() => router.push("/collections")}
          trigger={
            <Button variant="destructive" size="icon" aria-label="Delete collection">
              <Trash2Icon />
            </Button>
          }
        />
      )}
    </>
  )
}

/** `editable` / `canDelete`: from src/lib/stories/workflow.ts, worked out on the server. */
export function StoryRowMenu({
  story,
  editable,
  canDelete,
}: {
  story: StorySummary
  editable: boolean
  canDelete: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${story.title}`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/stories/${story.id}`}>
              <PlayIcon /> Play
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/stories/${story.id}/edit`}>
              {editable ? <PencilIcon /> : <EyeIcon />} {editable ? "Edit" : "View in editor"}
            </Link>
          </DropdownMenuItem>
          {canDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                <Trash2Icon /> Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDelete
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete this story?"
        description={`“${story.title}” and its chapters will be deleted. Its points are kept.`}
        action={() => deleteStory(story.id)}
        successMessage="Story deleted"
      />
    </>
  )
}
