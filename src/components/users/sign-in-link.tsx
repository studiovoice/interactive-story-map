"use client"

import { CheckIcon, CopyIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

/**
 * A one-time sign-in link (links mode) for the admin to copy and send by chat. Shown once: it
 * isn't stored anywhere, and asking for another replaces it.
 */
export function SignInLink({ link, name, minutes }: { link: string; name: string; minutes: number }) {
  const [copied, setCopied] = useState(false)
  return (
    <Field>
      <FieldLabel htmlFor="sign-in-link">Sign-in link for {name}</FieldLabel>
      <div className="flex gap-2">
        <Input
          id="sign-in-link"
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="font-mono"
        />
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link)
              setCopied(true)
            } catch {
              toast.error("Couldn't copy. Select the link and copy it yourself.")
            }
          }}
        >
          {copied ? <CheckIcon /> : <CopyIcon />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <FieldDescription>
        Send it to them directly (not in a group chat): it signs in whoever opens it. It works once, within{" "}
        {minutes >= 60 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : `${minutes} minutes`}, and replaces any
        earlier link. Need another? Use &ldquo;Get sign-in link&rdquo; on their row.
      </FieldDescription>
    </Field>
  )
}
