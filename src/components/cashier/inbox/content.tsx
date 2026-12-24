"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Check, CheckCheck, Loader2, MessageCircle, Send, WifiOff } from "lucide-react"
import { toast } from "sonner"

import { localeConfig, type Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useVisiblePoll } from "@/hooks/use-visible-poll"
import { formatLocalPhone } from "@/lib/order/phone"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"
import type { InboxContact, InboxList, InboxThread } from "@/lib/whatsapp/inbox"

import { fetchInbox, fetchThread, sendReply } from "./actions"
import { ConnectWhatsApp } from "./connect"

const POLL_MS = 5_000

function label(c: { name: string | null; phone: string }) {
  return c.name || formatLocalPhone(`+${c.phone}`)
}

/** WhatsApp inbox: contacts (unread first) and the open thread, both on a 5 s poll. */
export function InboxContent({ lang, initial, canConnect }: { lang: Locale; initial: InboxList; canConnect: boolean }) {
  const dict = useDictionary()
  const t = dict?.cashier?.inbox
  const [list, setList] = useState(initial)
  const [offline, setOffline] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [thread, setThread] = useState<InboxThread | null>(null)
  const openRef = useRef<string | null>(null)
  const errorText = (code: string) => (dict?.errors as Record<string, string> | undefined)?.[code] ?? code

  const time = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(localeConfig[lang].intl, { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short", timeZone: TIME_ZONE }).format(new Date(iso))
      : ""

  const refresh = async () => {
    try {
      const [inbox, open] = await Promise.all([fetchInbox(), openRef.current ? fetchThread(openRef.current) : Promise.resolve(null)])
      if (inbox.success) setList(inbox.data)
      if (open?.success && openRef.current === open.data.contact.id) setThread(open.data)
      setOffline(!inbox.success)
    } catch {
      setOffline(true)
    }
  }
  useVisiblePoll(refresh, POLL_MS, true, true)

  const open = async (c: InboxContact) => {
    openRef.current = c.id
    setOpenId(c.id)
    setThread(null)
    try {
      const res = await fetchThread(c.id)
      if (res.success && openRef.current === c.id) setThread(res.data)
      void refresh()
    } catch {
      setOffline(true)
    }
  }
  const close = () => {
    openRef.current = null
    setOpenId(null)
    setThread(null)
  }

  const connected = list.connection === "open"
  const Back = localeConfig[lang].dir === "rtl" ? ArrowRight : ArrowLeft

  return (
    <main id="main-content" className="mx-auto max-w-5xl px-4 py-4">
      <h1 className="mb-3 text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t?.title}</h1>
      {!connected && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p className="flex min-w-60 flex-1 items-start gap-2" role="status" data-testid="inbox-banner">
            <WifiOff className="mt-0.5 size-4 shrink-0" />
            {list.connection === "not_configured" ? t?.notConfigured : list.connection === "unreachable" ? t?.unreachable : t?.notPaired}
          </p>
          {canConnect && (list.connection === "close" || list.connection === "connecting") && <ConnectWhatsApp />}
        </div>
      )}
      {offline && <p className="mb-3 text-sm text-destructive">{dict?.staff?.reconnecting}</p>}

      <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
        <section className={cn("space-y-2", openId && "hidden md:block")} aria-label={t?.title}>
          {list.contacts.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed px-4 py-10 text-center">
              <MessageCircle className="size-7 text-muted-foreground" />
              <p className="mt-2 text-sm font-medium text-foreground">{t?.empty}</p>
            </div>
          ) : (
            list.contacts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => open(c)}
                className={cn("block w-full rounded-xl border bg-background p-3 text-start", openId === c.id && "border-foreground")}
                data-testid="inbox-contact"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className={cn("truncate text-sm text-foreground", c.unreadCount > 0 ? "font-bold" : "font-medium")}>{label(c)}</span>
                  <span className="shrink-0 text-xs tabular-nums">{time(c.lastMessageAt)}</span>
                </span>
                <span className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="truncate text-sm">
                    {c.previewDirection === "OUT" && <span className="text-xs">{t?.you} </span>}
                    {c.preview}
                  </span>
                  {c.unreadCount > 0 && (
                    <span className="grid min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1 text-xs font-semibold tabular-nums text-primary-foreground">
                      {c.unreadCount}
                    </span>
                  )}
                </span>
              </button>
            ))
          )}
        </section>

        <section className={cn("rounded-2xl border bg-background", !openId && "hidden md:block")} aria-label={t?.thread}>
          {!openId ? (
            <p className="p-8 text-center text-sm">{t?.pick}</p>
          ) : !thread ? (
            <p className="p-8 text-center text-sm">
              <Loader2 className="mx-auto size-5 animate-spin" />
            </p>
          ) : (
            <Thread thread={thread} time={time} onBack={close} Back={Back} onSent={refresh} errorText={errorText} />
          )}
        </section>
      </div>
    </main>
  )
}

function Thread({
  thread,
  time,
  onBack,
  Back,
  onSent,
  errorText,
}: {
  thread: InboxThread
  time: (iso: string | null) => string
  onBack: () => void
  Back: typeof ArrowLeft
  onSent: () => void
  errorText: (code: string) => string
}) {
  const dict = useDictionary()
  const t = dict?.cashier?.inbox
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const count = thread.messages.length

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" })
  }, [count])

  const send = async () => {
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    try {
      const res = await sendReply(thread.contact.id, body)
      if (res.success) {
        setText("")
        if (!res.data.sent && res.data.fallbackUrl) {
          toast.message(t?.sendFailed)
          window.open(res.data.fallbackUrl, "_blank", "noopener,noreferrer")
        }
      } else toast.error(errorText(res.error))
    } catch {
      toast.error(errorText("NETWORK"))
    } finally {
      setBusy(false)
      onSent()
    }
  }

  return (
    <div className="flex h-[70dvh] flex-col">
      <header className="flex items-center gap-2 border-b p-3">
        <Button variant="ghost" size="icon" className="rounded-full md:hidden" onClick={onBack} aria-label={dict?.common?.back}>
          <Back />
        </Button>
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground">{label(thread.contact)}</p>
          <p className="text-xs" dir="ltr">
            +{thread.contact.phone}
          </p>
        </div>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto p-3" data-testid="inbox-thread">
        {thread.messages.map((m) => (
          <div key={m.id} className={cn("flex", m.direction === "OUT" ? "justify-end" : "justify-start")}>
            <div
              className={cn(
                "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
                m.direction === "OUT" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
              )}
            >
              {m.body}
              <span className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-70">
                {time(m.createdAt)}
                {m.direction === "OUT" &&
                  (m.status === "READ" ? (
                    <CheckCheck className="size-3" />
                  ) : m.status === "FAILED" ? (
                    <span>{t?.failed}</span>
                  ) : (
                    <Check className="size-3" />
                  ))}
              </span>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form
        className="flex items-end gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={1000}
          placeholder={interpolate(t?.placeholder ?? "Reply to {name}", { name: label(thread.contact) })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
          data-testid="inbox-input"
        />
        <Button type="submit" size="icon" className="size-11 shrink-0 rounded-full" disabled={busy || !text.trim()} aria-label={t?.send} data-testid="inbox-send">
          {busy ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </form>
    </div>
  )
}
