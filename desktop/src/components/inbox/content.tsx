"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Loader2, Send } from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"

import { useI18n } from "../internationalization/provider"
import { api } from "../sync/actions"
import { useSync } from "../sync/provider"
import { Button } from "../ui/button"
import { Input } from "../ui/input"

// Shapes of src/lib/whatsapp/inbox.ts (the server owns them).
type Contact = { id: string; phone: string; name: string | null; unreadCount: number; lastMessageAt: string | null; preview: string; previewDirection: "IN" | "OUT" | null }
type Inbox = { contacts: Contact[]; unread: number; connection: "open" | "connecting" | "close" | "not_configured" | "unreachable" }
type Message = { id: string; direction: "IN" | "OUT"; body: string; status: string; kind: string | null; createdAt: string }
type Thread = { contact: { id: string; phone: string; name: string | null }; messages: Message[] }

const LIST_MS = 10_000
const THREAD_MS = 5_000

/** WhatsApp chats: the list, one thread, a reply box. Needs a connection — it never shows a stale chat as live. */
export function InboxContent() {
  const { t } = useI18n()
  const { online } = useSync()
  const [inbox, setInbox] = useState<Inbox | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [thread, setThread] = useState<Thread | null>(null)
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)

  const loadList = useCallback(async () => {
    const res = await api<Inbox>("GET", "/api/pos/inbox")
    if (res.ok) setInbox(res.data)
  }, [])
  const loadThread = useCallback(async (id: string) => {
    const res = await api<Thread>("GET", `/api/pos/inbox/${id}`)
    if (res.ok) setThread(res.data)
  }, [])

  useEffect(() => {
    if (!online) return
    void loadList()
    const id = window.setInterval(() => void loadList(), LIST_MS)
    return () => window.clearInterval(id)
  }, [online, loadList])

  useEffect(() => {
    if (!online || !openId) return
    void loadThread(openId)
    const id = window.setInterval(() => void loadThread(openId), THREAD_MS)
    return () => window.clearInterval(id)
  }, [online, openId, loadThread])

  useEffect(() => bottom.current?.scrollIntoView({ block: "end" }), [thread?.messages.length])

  const send = async () => {
    const body = text.trim()
    if (!body || !openId || sending) return
    setSending(true)
    try {
      const res = await api<{ sent: boolean; fallbackUrl: string | null }>("POST", `/api/pos/inbox/${openId}/reply`, { text: body })
      if (!res.ok) return void toast.error(t(`errors.${res.error}`) === `errors.${res.error}` ? t("errors.GENERIC") : t(`errors.${res.error}`))
      setText("")
      if (!res.data.sent) toast.warning(t("desk.inbox.notSent"), res.data.fallbackUrl ? { description: res.data.fallbackUrl, duration: 20_000 } : undefined)
      await loadThread(openId)
      void loadList()
    } finally {
      setSending(false)
    }
  }

  if (!online) return <p className="grid h-full place-items-center p-8 text-center text-muted-foreground" data-testid="inbox-offline">{t("desk.inbox.needsConnection")}</p>

  return (
    <main className="grid h-full [grid-template-columns:340px_minmax(0,1fr)]">
      <aside className="min-h-0 overflow-y-auto border-e bg-background">
        {inbox && inbox.connection !== "open" && <p className="bg-amber-100 px-4 py-2 text-xs font-semibold text-amber-900">{t(`desk.inbox.connection.${inbox.connection}`)}</p>}
        {inbox === null ? (
          <Loader2 className="mx-auto mt-8 animate-spin" />
        ) : inbox.contacts.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">{t("desk.inbox.empty")}</p>
        ) : (
          <ul className="divide-y">
            {inbox.contacts.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => setOpenId(c.id)} className={cn("flex w-full flex-col gap-0.5 px-4 py-3 text-start hover:bg-muted/60", openId === c.id && "bg-muted")} data-testid="inbox-contact">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{c.name || c.phone}</span>
                    {c.unreadCount > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-primary px-1 text-xs text-primary-foreground tabular-nums">{c.unreadCount}</span>}
                  </span>
                  <span dir="auto" className="truncate text-sm text-muted-foreground">{c.previewDirection === "OUT" ? "↪ " : ""}{c.preview}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="flex min-h-0 flex-col">
        {!openId || !thread || thread.contact.id !== openId ? (
          <p className="grid flex-1 place-items-center text-muted-foreground">{t("desk.inbox.choose")}</p>
        ) : (
          <>
            <header className="shrink-0 border-b bg-background px-4 py-3">
              <p className="font-semibold">{thread.contact.name || thread.contact.phone}</p>
              {thread.contact.name && <p className="text-xs text-muted-foreground" dir="ltr">{thread.contact.phone}</p>}
            </header>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4" data-testid="inbox-thread">
              {thread.messages.map((m) => (
                <div key={m.id} className={cn("max-w-[70%] rounded-2xl px-3 py-2 text-sm", m.direction === "OUT" ? "ms-auto bg-primary text-primary-foreground" : "bg-background")}>
                  <p dir="auto" className="whitespace-pre-wrap">{m.body}</p>
                </div>
              ))}
              <div ref={bottom} />
            </div>
            <form
              className="flex shrink-0 gap-2 border-t bg-background p-3"
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
            >
              <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} className="h-11" placeholder={t("desk.inbox.reply")} aria-label={t("desk.inbox.reply")} data-testid="inbox-reply" />
              <Button type="submit" size="lg" className="h-11 rounded-xl" disabled={!text.trim() || sending} data-testid="inbox-send">
                {sending ? <Loader2 className="animate-spin" /> : <Send className="rtl:-scale-x-100" />}
                {t("desk.inbox.send")}
              </Button>
            </form>
          </>
        )}
      </section>
    </main>
  )
}
