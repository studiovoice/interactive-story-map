"use client"

import { MonitorIcon, MoonIcon, SettingsIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import type { ReactNode, RefObject } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { resetSettings, updateSettings, useSettings } from "@/lib/settings"
import { StartViewSetting } from "./start-view-setting"

const TITLE = "Settings"
const DESCRIPTION = "Saved in this browser."

/** The header's gear button, with the settings under it. */
export function SettingsMenu({ className }: { className?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={TITLE} className={className}>
          <SettingsIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="px-4 pt-3 pb-2">
          <h2 className="text-sm font-semibold">{TITLE}</h2>
          <p className="text-xs text-muted-foreground">{DESCRIPTION}</p>
        </div>
        <SettingsPanel />
      </PopoverContent>
    </Popover>
  )
}

/** The same settings as a dialog, opened from the phone menu. */
export function SettingsDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where focus goes when it closes: the menu item that opened it is gone by then. */
  returnFocusTo: RefObject<HTMLElement | null>
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          props.returnFocusTo.current?.focus()
        }}
      >
        <DialogHeader className="gap-1 px-4 pt-4 pb-3">
          <DialogTitle>{TITLE}</DialogTitle>
          <DialogDescription className="text-xs">{DESCRIPTION}</DialogDescription>
        </DialogHeader>
        <SettingsPanel />
      </DialogContent>
    </Dialog>
  )
}

/** Add new preferences as another <Section> / row. */
function SettingsPanel() {
  const settings = useSettings()
  const { theme, setTheme } = useTheme()
  return (
    <>
      <Separator />
      <Section title="Appearance">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={theme}
          onValueChange={(v) => v && setTheme(v)}
          className="w-full"
          aria-label="Theme"
        >
          <ToggleGroupItem value="light" className="flex-1">
            <SunIcon /> Light
          </ToggleGroupItem>
          <ToggleGroupItem value="dark" className="flex-1">
            <MoonIcon /> Dark
          </ToggleGroupItem>
          <ToggleGroupItem value="system" className="flex-1">
            <MonitorIcon /> System
          </ToggleGroupItem>
        </ToggleGroup>
      </Section>
      <Separator />

      <Section title="Map">
        <StartViewSetting />
        <SwitchRow
          id="setting-approx-areas"
          label="Show all approximate areas"
          description="Circle every point whose location is approximate or hidden for privacy, not just the selected one."
          checked={settings.showApproxAreas}
          onChange={(v) => updateSettings({ showApproxAreas: v })}
        />
      </Section>
      <Separator />

      <div className="flex justify-end px-2 py-1.5">
        <Button variant="ghost" size="xs" onClick={resetSettings}>
          Reset to defaults
        </Button>
      </div>
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 px-4 py-3">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

function SwitchRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string
  label: string
  description?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex-1">
        <Label htmlFor={id} className="text-sm font-normal">
          {label}
        </Label>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} className="mt-0.5" />
    </div>
  )
}
