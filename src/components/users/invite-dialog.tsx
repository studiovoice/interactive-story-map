"use client"

import { UserPlusIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SignInLink } from "@/components/users/sign-in-link"
import { inviteUser } from "@/lib/actions"
import type { SignInDelivery } from "@/lib/auth/config"
import { roleLabels, roleNames, type Role } from "@/lib/auth/permissions"

const roleHelp: Record<Role, string> = {
  curator: "Adds and labels points, builds collections and stories, and submits stories for review.",
  admin: "Everything a curator does, plus publishing stories, editing any point, and managing staff.",
}

/**
 * Creates an account and emails them a link to sign in. There's no password to set. In links mode
 * nothing is emailed: the dialog shows a sign-in link to send them. With `google`, they can also use
 * a Google account with the invited email.
 */
export function InviteDialog({
  delivery,
  codeMinutes,
  google,
}: {
  delivery: SignInDelivery
  codeMinutes: number
  google: boolean
}) {
  const [open, setOpen] = useState(false)
  const [invited, setInvited] = useState<{ name: string; link: string } | null>(null)
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [role, setRole] = useState<Role>("curator")
  const [errors, setErrors] = useState<{ form?: string; email?: string; name?: string }>({})
  const [pending, start] = useTransition()

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        if (v) {
          setEmail("")
          setName("")
          setRole("curator")
          setErrors({})
          setInvited(null)
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserPlusIcon /> Invite
        </Button>
      </DialogTrigger>
      <DialogContent>
        {invited ? (
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{invited.name} has been added</DialogTitle>
              <DialogDescription>
                {google
                  ? "Nothing was emailed, so let them know. If their email is a Google account, they can use “Continue with Google” on the sign-in page. Otherwise, send them this link."
                  : "Email isn't set up, so send them this link to sign in."}
              </DialogDescription>
            </DialogHeader>
            <SignInLink link={invited.link} name={invited.name} minutes={codeMinutes} />
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button">Done</Button>
              </DialogClose>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              start(async () => {
                const res = await inviteUser({ email, name, role })
                if (!res.ok) {
                  const { email: emailError, name: nameError } = res.fieldErrors ?? {}
                  if (emailError || nameError) setErrors({ email: emailError?.[0], name: nameError?.[0] })
                  else setErrors({ form: res.error })
                  return
                }
                if (res.data.signInLink) {
                  setInvited({ name: name.trim() || email.trim(), link: res.data.signInLink })
                  return
                }
                toast.success(`Invite sent to ${email.trim()}`)
                setOpen(false)
              })
            }}
          >
            <DialogHeader>
              <DialogTitle>Invite someone</DialogTitle>
              <DialogDescription>
                {delivery === "links" && google
                  ? "If their email is a Google account, they can sign in with Google. If not, send them the one-time sign-in link you'll get; they need a new one from an admin each time."
                  : delivery === "links"
                    ? "You'll get a one-time sign-in link to send them (email isn't set up). They ask an admin for a new one when they need to sign in again."
                    : "They'll get an email with a link to sign in. Each sign-in uses a one-time code sent to this address."}
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field data-invalid={!!errors.email}>
                <FieldLabel htmlFor="invite-email">Email</FieldLabel>
                <Input
                  id="invite-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoFocus
                  required
                  aria-invalid={!!errors.email}
                />
                {errors.email && <FieldError>{errors.email}</FieldError>}
              </Field>
              <Field data-invalid={!!errors.name}>
                <FieldLabel htmlFor="invite-name">Name (optional)</FieldLabel>
                <Input
                  id="invite-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={100}
                  aria-invalid={!!errors.name}
                />
                {errors.name ? (
                  <FieldError>{errors.name}</FieldError>
                ) : (
                  <FieldDescription>Shown on what they add. Defaults to the start of their email.</FieldDescription>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="invite-role">Role</FieldLabel>
                <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                  <SelectTrigger id="invite-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roleNames.map((r) => (
                      <SelectItem key={r} value={r}>
                        {roleLabels[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>{roleHelp[role]}</FieldDescription>
              </Field>
            </FieldGroup>
            {errors.form && <FieldError>{errors.form}</FieldError>}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="ghost" disabled={pending}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={pending}>
                {pending ? "Inviting…" : delivery === "links" ? "Invite" : "Send invite"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
