"use client"

import { ArrowDownIcon, ArrowUpIcon, PencilIcon, XIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { setFeaturedStories } from "@/lib/actions"
import { MAX_FEATURED_STORIES } from "@/lib/domain/schema"

export type FeaturedChoice = { id: string; title: string; collectionTitle: string }

/** Admins choose and order the home page's stories. `choices`: every story the public can see. */
export function FeaturedStoriesDialog({ picks, choices }: { picks: FeaturedChoice[]; choices: FeaturedChoice[] }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(picks)
  const [pending, start] = useTransition()

  const visible = new Set(choices.map((c) => c.id))
  const left = choices.filter((c) => !picked.some((p) => p.id === c.id))
  const byCollection = Map.groupBy(left, (c) => c.collectionTitle)
  const full = picked.length >= MAX_FEATURED_STORIES

  /** Swaps a pick with the next one. */
  const swap = (i: number) =>
    setPicked((p) => p.map((story, at) => (at === i ? p[i + 1] : at === i + 1 ? p[i] : story)))

  function save() {
    start(async () => {
      const res = await setFeaturedStories(picked.map((p) => p.id))
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success("Featured stories saved")
      setOpen(false)
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        if (v) setPicked(picks)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <PencilIcon /> Edit featured
        </Button>
      </DialogTrigger>
      {/* grid-cols-1: lets long titles shorten instead of widening the dialog past the screen. */}
      <DialogContent className="grid-cols-1 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Featured stories</DialogTitle>
          <DialogDescription>
            Pick up to {MAX_FEATURED_STORIES} for the home page, in order. Any spots left show the latest stories.
          </DialogDescription>
        </DialogHeader>

        {picked.length > 0 && (
          <ol className="divide-y border">
            {picked.map((story, i) => (
              <li key={story.id} className="flex items-center gap-3 py-2 pr-1.5 pl-3">
                <span className="text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium" title={story.title}>
                    {story.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{story.collectionTitle}</p>
                  {!visible.has(story.id) && (
                    <Badge variant="secondary" className="mt-1">
                      Not public, so skipped for now
                    </Badge>
                  )}
                </div>
                <div className="flex shrink-0">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={i === 0}
                    onClick={() => swap(i - 1)}
                    aria-label={`Move ${story.title} up`}
                  >
                    <ArrowUpIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={i === picked.length - 1}
                    onClick={() => swap(i)}
                    aria-label={`Move ${story.title} down`}
                  >
                    <ArrowDownIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setPicked((p) => p.filter((s) => s.id !== story.id))}
                    aria-label={`Remove ${story.title}`}
                  >
                    <XIcon />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}

        {/* Always empty: choosing adds the story to the list above. */}
        <Select
          value=""
          disabled={full || !left.length}
          onValueChange={(id) => {
            const story = left.find((c) => c.id === id)
            if (story) setPicked((p) => [...p, story])
          }}
        >
          <SelectTrigger className="w-full" aria-label="Add a story">
            <SelectValue
              placeholder={
                full ? "All spots are taken" : left.length ? "Add a story" : "No more published stories to add"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {[...byCollection].map(([title, stories]) => (
              <SelectGroup key={title}>
                <SelectLabel>{title}</SelectLabel>
                {stories.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.title}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button onClick={save} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
