import Link from "next/link"

import { localeConfig, type Locale } from "@/components/internationalization/config"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { Button } from "@/components/ui/button"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"

import { AREAS, PAGE_SIZE, type Area, type getAuditLog } from "./queries"

type Row = Awaited<ReturnType<typeof getAuditLog>>["rows"][number]

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v))

/** field: old → new, one line each. */
function Changes({ row }: { row: Row }) {
  const before = (row.before ?? {}) as Record<string, unknown>
  const after = (row.after ?? {}) as Record<string, unknown>
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !row.before || !row.after || show(before[k]) !== show(after[k]))
  if (keys.length === 0) return null
  return (
    <ul className="mt-1 space-y-0.5 break-words text-xs text-muted-foreground" dir="ltr">
      {keys.map((k) => (
        <li key={k}>
          {k}: {row.before ? `${show(before[k])} → ` : ""}
          {show(after[k])}
        </li>
      ))}
    </ul>
  )
}

export function AuditContent({ lang, dict, rows, total, area, page }: { lang: Locale; dict: Dictionary; rows: Row[]; total: number; area: Area | ""; page: number }) {
  const t = dict.admin.audit
  const fmt = new Intl.DateTimeFormat(localeConfig[lang].intl, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE })
  const href = (a: Area | "", p = 1) => `/${lang}/admin/audit?${new URLSearchParams({ ...(a ? { area: a } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  return (
    <main id="main-content" className="space-y-4">
      <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t.title}</h1>
      <p className="text-sm text-muted-foreground">{t.hint}</p>
      <nav aria-label={t.title} className="flex flex-wrap gap-2">
        {(["", ...AREAS] as const).map((a) => (
          <Link
            key={a || "all"}
            href={href(a)}
            aria-current={a === area ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-medium", a === area ? "bg-foreground text-background" : "bg-background")}
          >
            {a ? t.areas[a] : t.all}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed bg-background/60 px-4 py-10 text-center text-sm">{t.empty}</p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-background px-4">
          {rows.map((row) => (
            <li key={row.id} className="py-3 text-sm" data-testid="audit-row" data-action={row.action}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-foreground">{(t.actions as Record<string, string>)[row.action.replaceAll(".", "_")] ?? row.action}</span>
                <span className="text-muted-foreground">
                  <bdi>{row.actorName}</bdi> · {fmt.format(row.createdAt)}
                </span>
              </div>
              {row.reason && <p>{row.reason}</p>}
              <Changes row={row} />
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <Link href={href(area, page - 1)}>{t.newer}</Link>
            </Button>
          ) : (
            <span />
          )}
          {page < pages && (
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <Link href={href(area, page + 1)}>{t.older}</Link>
            </Button>
          )}
        </div>
      )}
    </main>
  )
}
