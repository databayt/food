"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Bell } from "lucide-react"

import type { Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useVisiblePoll } from "@/hooks/use-visible-poll"

import { SEEN_EVENT } from "./form"

/** Header bell for managers and above, on every staff screen (30 s poll). */
export function NotificationBell({ lang }: { lang: Locale }) {
  const t = useDictionary()?.notifications
  const [unseen, setUnseen] = useState(0)

  const load = async () => {
    try {
      const res = await fetch("/api/notifications/unseen", { cache: "no-store" })
      if (res.ok) setUnseen(((await res.json()) as { unseen: number }).unseen)
    } catch {
      // offline: keep the last count
    }
  }
  useVisiblePoll(load, 30_000)
  useEffect(() => {
    const first = window.setTimeout(load, 0)
    window.addEventListener(SEEN_EVENT, load)
    return () => {
      window.clearTimeout(first)
      window.removeEventListener(SEEN_EVENT, load)
    }
  }, [])

  return (
    <Link href={`/${lang}/admin/notifications`} className="relative grid size-9 place-items-center rounded-full hover:bg-muted" aria-label={unseen > 0 ? interpolate(t?.unseen, { count: unseen }) : t?.title} data-testid="bell">
      <Bell className="size-4" />
      {unseen > 0 && (
        <span className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold tabular-nums text-primary-foreground" data-testid="bell-count" dir="ltr">
          {unseen > 99 ? "99+" : unseen}
        </span>
      )}
    </Link>
  )
}
