"use client"

import { CheckIcon, XIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { screenSubmissions } from "@/lib/actions"
import { RejectDialog, reportScreened } from "./reject-dialog"

/** Accept or reject one submission where it's shown, instead of going to the queue. */
export function ScreenButtons({ id, onRejected }: { id: string; onRejected: () => void }) {
  const [rejecting, setRejecting] = useState(false)
  const [pending, start] = useTransition()
  return (
    <div className="flex gap-1.5">
      <Button
        size="xs"
        disabled={pending}
        onClick={() =>
          start(async () => {
            reportScreened(await screenSubmissions([id], { accept: true }), "Accepted into the pool")
          })
        }
      >
        <CheckIcon /> Accept
      </Button>
      <Button size="xs" variant="outline" disabled={pending} onClick={() => setRejecting(true)}>
        <XIcon /> Reject
      </Button>
      <RejectDialog ids={rejecting ? [id] : null} onClose={() => setRejecting(false)} onDone={onRejected} />
    </div>
  )
}
