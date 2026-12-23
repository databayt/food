import Link from "next/link"

import { localeConfig, type Locale } from "@/components/internationalization/config"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { interpolate } from "@/components/internationalization/interpolate"
import { describe } from "@/lib/notifications/text"
import { isKind, KINDS, type Topic } from "@/lib/notifications/topics"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"

import { AlertsForm, ReportHour, Seen } from "./form"
import { LIST_SIZE, type NotificationsPage } from "./queries"

type Row = NotificationsPage["rows"][number]

/** What needs someone, what happened, and who wants it on WhatsApp. Rendered on the server: the dates have one author. */
export function NotificationsContent({ lang, dict, data, topic, page, canSetHour }: { lang: Locale; dict: Dictionary; data: NotificationsPage; topic: Topic | ""; page: number; canSetHour: boolean }) {
  const t = dict.notifications
  const intl = localeConfig[lang].intl
  const time = new Intl.DateTimeFormat(intl, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE, numberingSystem: "latn" })
  const href = (query: Record<string, string>) => {
    const sp = new URLSearchParams(query).toString()
    return `/${lang}/admin/notifications${sp ? `?${sp}` : ""}`
  }
  const pages = Math.max(1, Math.ceil(data.total / LIST_SIZE))
  const newest = [...data.open, ...data.rows].reduce<Date | null>((max, n) => (!max || n.createdAt > max ? n.createdAt : max), null)
  const isNew = (n: Row) => !data.seenAt || n.createdAt > data.seenAt

  const list = (rows: Row[], testId: string) => (
    <ul className="divide-y rounded-2xl border bg-background" data-testid={testId}>
      {rows.map((n) => {
        const line = describe(n, dict, lang, { amounts: true })
        if (!line) return null
        return (
          <li key={n.id} data-kind={n.kind} data-subject={n.subject}>
            <Link href={line.href} className="flex items-start gap-3 px-4 py-3 hover:bg-muted/40">
              <span className={cn("mt-2 size-2 shrink-0 rounded-full", isNew(n) ? "bg-primary" : "bg-transparent")}>{isNew(n) && <span className="sr-only">{t.new}</span>}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-foreground">
                  <bdi>{line.title}</bdi>
                </span>
                {line.body && <span className="block text-sm">{line.body}</span>}
                <span className="block text-xs text-muted-foreground">
                  {isKind(n.kind) && t.topics[KINDS[n.kind]]} · {time.format(n.createdAt)}
                  {n.resolvedAt && ` · ${interpolate(t.over, { when: time.format(n.resolvedAt) })}`}
                </span>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )

  const last = data.lastMessage
  const lastText = last && interpolate(last.status === "SENT" ? t.alerts.lastSent : last.error === "TIMEOUT" ? t.alerts.lastUnsure : t.alerts.lastFailed, { when: time.format(last.sentAt ?? last.claimedAt ?? new Date(0)) })
  return (
    <main id="main-content" className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t.title}</h1>
        <p className="text-sm">{t.hint}</p>
      </div>

      {data.job.late || data.job.error ? (
        <p className="rounded-2xl border border-amber-400 bg-background p-4 text-sm" data-testid="job-late">
          {data.job.late ? (data.job.ranAt ? interpolate(t.job.late, { when: time.format(data.job.ranAt) }) : t.job.never) : t.job.failed}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground" data-testid="job-ok">
          {interpolate(t.job.ok, { when: time.format(data.job.ranAt!) })}
        </p>
      )}

      <nav aria-label={t.title} className="flex flex-wrap gap-2">
        {(["", ...data.topics] as const).map((key) => (
          <Link key={key} href={href(key ? { topic: key } : {})} aria-current={topic === key ? "page" : undefined} className={cn("rounded-full border px-4 py-2 text-sm font-medium", topic === key ? "bg-foreground text-background" : "bg-background")}>
            {key ? t.topics[key] : t.all}
          </Link>
        ))}
      </nav>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold sm:text-lg lg:text-lg">{t.now}</h2>
        {data.open.length ? list(data.open, "open") : <p className="rounded-2xl border border-dashed p-6 text-center text-sm">{t.nothingNow}</p>}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold sm:text-lg lg:text-lg">{t.earlier}</h2>
        {data.rows.length ? list(data.rows, "earlier") : <p className="rounded-2xl border border-dashed p-6 text-center text-sm">{t.nothingEarlier}</p>}
        {pages > 1 && (
          <div className="flex items-center justify-center gap-4 text-sm">
            {page > 1 && <Link className="underline underline-offset-2" href={href({ ...(topic && { topic }), page: String(page - 1) })}>{t.newer}</Link>}
            <span dir="ltr" className="tabular-nums">{page} / {pages}</span>
            {page < pages && <Link className="underline underline-offset-2" href={href({ ...(topic && { topic }), page: String(page + 1) })}>{t.older}</Link>}
          </div>
        )}
      </section>

      <AlertsForm topics={data.topics} initial={data.alerts.phone ? data.alerts : { ...data.alerts, locale: lang }} available={data.whatsapp} last={lastText || null} />
      {canSetHour && <ReportHour initial={data.reportHour} />}
      {/* Only the whole list was really seen; a filter hides the rest. */}
      {!topic && page === 1 && newest && (!data.seenAt || newest > data.seenAt) && <Seen until={newest.toISOString()} />}
    </main>
  )
}
