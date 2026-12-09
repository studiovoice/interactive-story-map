"use client"

import { BanIcon, LinkIcon, LogOutIcon, MoreHorizontalIcon, RotateCcwIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { ConfirmDelete } from "@/components/confirm-delete"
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
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { SignInLink } from "@/components/users/sign-in-link"
import { banUser, createUserSignInLink, endUserSessions, setUserRole, unbanUser } from "@/lib/actions"
import type { SignInDelivery } from "@/lib/auth/config"
import { roleLabels, roleNames, type Role } from "@/lib/auth/permissions"
import type { StaffAccount } from "@/lib/auth/staff"
import { formatInstant } from "@/lib/time"

/**
 * Every staff account, for admins. Your own row is read-only: you can't change your own role or
 * disable yourself (the server refuses too), so there's always an admin left. In links mode
 * (no email), each row's menu also makes a one-time sign-in link to send that person.
 */
export function StaffTable({
  accounts,
  viewerId,
  delivery,
  codeMinutes,
}: {
  accounts: StaffAccount[]
  viewerId: string
  delivery: SignInDelivery
  codeMinutes: number
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Person</TableHead>
            <TableHead className="w-36">Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Last active</TableHead>
            <TableHead className="w-10">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {accounts.map((a) => {
            const self = a.id === viewerId
            return (
              <TableRow key={a.id} className={a.banned ? "text-muted-foreground" : undefined}>
                <TableCell>
                  <div className="flex items-center gap-2 font-medium">
                    {a.name}
                    {self && <Badge variant="secondary">You</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">{a.email}</div>
                </TableCell>
                <TableCell>{self ? a.role && roleLabels[a.role] : <RoleSelect account={a} />}</TableCell>
                <TableCell>
                  {a.banned ? (
                    <>
                      <Badge variant="destructive">Disabled</Badge>
                      {a.banReason && <div className="mt-1 max-w-64 text-xs">{a.banReason}</div>}
                    </>
                  ) : a.hasSignedIn ? (
                    <Badge variant="outline">Active</Badge>
                  ) : (
                    <Badge variant="outline">Invited</Badge>
                  )}
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap">
                  {a.lastActiveAt ? formatInstant(a.lastActiveAt) : a.hasSignedIn ? "Signed out" : "Never signed in"}
                  <div className="text-xs text-muted-foreground">
                    {a.activeSessions > 0
                      ? `Signed in on ${a.activeSessions} ${a.activeSessions === 1 ? "device" : "devices"}`
                      : `Joined ${formatInstant(a.joinedAt)}`}
                  </div>
                </TableCell>
                <TableCell>
                  {!self && <AccountActions account={a} delivery={delivery} codeMinutes={codeMinutes} />}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

/** Changes the role at once; it applies on their next page load. */
function RoleSelect({ account }: { account: StaffAccount }) {
  const [pending, start] = useTransition()
  return (
    <Select
      value={account.role ?? undefined}
      disabled={pending}
      onValueChange={(role) =>
        start(async () => {
          const res = await setUserRole(account.id, role as Role)
          if (res.ok) toast.success(`${account.name} is now ${articled(role as Role)}`)
          else toast.error(res.error)
        })
      }
    >
      <SelectTrigger size="sm" aria-label={`Role for ${account.name}`}>
        <SelectValue placeholder="No role" />
      </SelectTrigger>
      <SelectContent>
        {roleNames.map((r) => (
          <SelectItem key={r} value={r}>
            {roleLabels[r]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function AccountActions({
  account,
  delivery,
  codeMinutes,
}: {
  account: StaffAccount
  delivery: SignInDelivery
  codeMinutes: number
}) {
  const [dialog, setDialog] = useState<"disable" | "enable" | "sign-out" | "link" | null>(null)
  const close = (open: boolean) => !open && setDialog(null)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${account.name}`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {delivery === "links" && !account.banned && (
            <DropdownMenuItem onSelect={() => setDialog("link")}>
              <LinkIcon /> Get sign-in link
            </DropdownMenuItem>
          )}
          {account.activeSessions > 0 && (
            <DropdownMenuItem onSelect={() => setDialog("sign-out")}>
              <LogOutIcon /> Sign out everywhere
            </DropdownMenuItem>
          )}
          {account.banned ? (
            <DropdownMenuItem onSelect={() => setDialog("enable")}>
              <RotateCcwIcon /> Re-enable account
            </DropdownMenuItem>
          ) : (
            <>
              {account.activeSessions > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog("disable")}>
                <BanIcon /> Disable account
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDelete
        open={dialog === "sign-out"}
        onOpenChange={close}
        title={`Sign ${account.name} out everywhere?`}
        description="They'll need a new sign-in code on every device. Use this if a device was lost or shared."
        destructive={false}
        confirmLabel="Sign out everywhere"
        pendingLabel="Signing out…"
        successMessage={`${account.name} is signed out`}
        action={() => endUserSessions(account.id)}
      />
      <ConfirmDelete
        open={dialog === "enable"}
        onOpenChange={close}
        title={`Re-enable ${account.name}?`}
        description={`They'll be able to sign in again as ${account.role ? articled(account.role) : "before"}.`}
        destructive={false}
        confirmLabel="Re-enable"
        pendingLabel="Re-enabling…"
        successMessage={`${account.name} can sign in again`}
        action={() => unbanUser(account.id)}
      />
      <DisableDialog account={account} open={dialog === "disable"} onOpenChange={close} />
      <SignInLinkDialog account={account} minutes={codeMinutes} open={dialog === "link"} onOpenChange={close} />
    </>
  )
}

/**
 * Disabling (Better Auth's ban) signs them out at once and stops them signing in. Accounts are
 * never deleted, so what they made still shows who made it.
 */
function DisableDialog({
  account,
  open,
  onOpenChange,
}: {
  account: StaffAccount
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [reason, setReason] = useState("")
  const [pending, start] = useTransition()
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (v) setReason("")
        onOpenChange(v)
      }}
    >
      <DialogContent>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            start(async () => {
              const res = await banUser(account.id, reason)
              if (!res.ok) return void toast.error(res.error)
              toast.success(`${account.name}'s account is disabled`)
              onOpenChange(false)
            })
          }}
        >
          <DialogHeader>
            <DialogTitle>Disable {account.name}&apos;s account?</DialogTitle>
            <DialogDescription>
              They&apos;ll be signed out everywhere and can&apos;t sign in until an admin re-enables the account. Points
              and stories they made stay as they are.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="disable-reason">Reason (optional)</FieldLabel>
            <Textarea
              id="disable-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
            />
            <FieldDescription>Only admins see this.</FieldDescription>
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Disabling…" : "Disable account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Links mode: makes a sign-in link only when the admin confirms, since each one replaces the last
 * (a link sent earlier stops working) and is written to the audit log.
 */
function SignInLinkDialog({
  account,
  minutes,
  open,
  onOpenChange,
}: {
  account: StaffAccount
  minutes: number
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [link, setLink] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (v) setLink(null)
        onOpenChange(v)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign-in link for {account.name}</DialogTitle>
          <DialogDescription>
            {link
              ? "Copy it and send it to them."
              : `A one-time link that signs ${account.email} in, to send them by chat or text. Any link you made for them before stops working.`}
          </DialogDescription>
        </DialogHeader>
        {link && <SignInLink link={link} name={account.name} minutes={minutes} />}
        <DialogFooter>
          {link ? (
            <DialogClose asChild>
              <Button type="button">Done</Button>
            </DialogClose>
          ) : (
            <>
              <DialogClose asChild>
                <Button type="button" variant="ghost" disabled={pending}>
                  Cancel
                </Button>
              </DialogClose>
              <Button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await createUserSignInLink(account.id)
                    if (res.ok) setLink(res.data.signInLink)
                    else toast.error(res.error)
                  })
                }
              >
                <LinkIcon /> {pending ? "Making link…" : "Make link"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** "an admin", "a curator". */
export function articled(role: Role): string {
  const label = roleLabels[role].toLowerCase()
  return `${/^[aeiou]/.test(label) ? "an" : "a"} ${label}`
}
