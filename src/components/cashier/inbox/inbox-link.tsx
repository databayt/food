"use client"

import { useState } from "react"
import Link from "next/link"
import { MessageCircle } from "lucide-react"

import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useVisiblePoll } from "@/hooks/use-visible-poll"

import { fetchUnread } from "./actions"

/** Header link to the WhatsApp inbox with an unread badge (15 s poll). */
export function InboxLink({ lang }: { lang: Locale }) {
  const dict = useDictionary()
  const [unread, setUnread] = useState(0)

  useVisiblePoll(async () => {
    try {
      const res = await fetchUnread()
      if (res.success) setUnread(res.data)
    } catch {
      // offline: keep the last count
    }
  }, 15_000)

  return (
    <Link
      href={`/${lang}/cashier/inbox`}
      className="relative inline-flex h-9 items-center gap-1.5 rounded-full border bg-background px-3 text-sm font-medium"
      data-testid="inbox-link"
    >
      <MessageCircle className="size-4" />
      {dict?.cashier?.inbox?.title}
      {unread > 0 && (
        <span className="grid min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-semibold tabular-nums text-primary-foreground" data-testid="inbox-unread">
          {unread}
        </span>
      )}
    </Link>
  )
}
