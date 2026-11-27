"use client"

import { useEffect, useEffectEvent, useState } from "react"

/** Wait this long after the last keystroke before filtering on the server. */
const FILTER_DELAY_MS = 250

/**
 * A text filter that lives in the URL (`q`, from the server). Typing updates the box at once and
 * calls `navigate` with the new text after a short pause. When the URL changes for another reason
 * (back/forward, a link), its text replaces what's in the box, unless it's the text we just sent,
 * so a slower response doesn't overwrite what's being typed.
 */
export function useUrlQuery(q: string, navigate: (q: string) => void) {
  const [query, setQuery] = useState(q)
  // The query last sent to the URL.
  const [sent, setSent] = useState(q)
  const [prevQ, setPrevQ] = useState(q)
  if (q !== prevQ) {
    // The URL changed (a response arrived, or back/forward): show its query unless it's one we sent.
    setPrevQ(q)
    if (q !== sent) {
      setQuery(q)
      setSent(q)
    }
  }

  const settle = useEffectEvent(navigate)
  useEffect(() => {
    if (query.trim() === sent.trim()) return
    const t = setTimeout(() => {
      setSent(query)
      settle(query)
    }, FILTER_DELAY_MS)
    return () => clearTimeout(t)
  }, [query, sent])

  return [query, setQuery] as const
}
