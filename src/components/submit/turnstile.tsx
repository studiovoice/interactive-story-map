"use client"

import Script from "next/script"
import { useEffect, useRef, useState } from "react"

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

/**
 * Cloudflare Turnstile's widget. Calls `onToken` with a token once the visitor passes, and with null
 * when it expires or fails. A token works once: change `resetKey` to get a new one (after a refused
 * submission).
 */
export function Turnstile({
  siteKey,
  onToken,
  resetKey = 0,
}: {
  siteKey: string
  onToken: (token: string | null) => void
  resetKey?: number
}) {
  const container = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const [ready, setReady] = useState(false)
  const latest = useRef(onToken)
  useEffect(() => {
    latest.current = onToken
  })

  useEffect(() => {
    if (!ready || !container.current || !window.turnstile) return
    const id = window.turnstile.render(container.current, {
      sitekey: siteKey,
      callback: (token: string) => latest.current(token),
      "expired-callback": () => latest.current(null),
      "error-callback": () => latest.current(null),
    })
    widget.current = id
    return () => {
      window.turnstile?.remove(id)
      widget.current = null
    }
  }, [ready, siteKey])

  useEffect(() => {
    if (!resetKey || !widget.current) return
    window.turnstile?.reset(widget.current)
    latest.current(null)
  }, [resetKey])

  return (
    <>
      {/* onReady runs on every mount, also when the script was already loaded by an earlier visit. */}
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
      />
      <div ref={container} className="min-h-[65px]" />
    </>
  )
}
