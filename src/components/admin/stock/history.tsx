import Link from "next/link"

import { Money } from "@/components/cashier/shift/movements"
import { localeConfig, type Locale } from "@/components/internationalization/config"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { Button } from "@/components/ui/button"
import type { StockMovementKind } from "@/generated/prisma/client"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"

import { StockHeader } from "./parts"
import { Quantity } from "./quantity"
import { HISTORY_SIZE, KINDS, type MovementView } from "./queries"

/** Every change to stock: who, when, why, and the balance it left. */
export function MovementList({ lang, dict, rows, showItem }: { lang: Locale; dict: Dictionary; rows: MovementView[]; showItem: boolean }) {
  const t = dict.admin.stock
  const intl = localeConfig[lang].intl
  const time = new Intl.DateTimeFormat(intl, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE, numberingSystem: "latn" })
  const day = new Intl.DateTimeFormat(intl, { dateStyle: "medium", timeZone: "UTC", numberingSystem: "latn" })
  if (rows.length === 0) return <p className="rounded-2xl border border-dashed bg-background/60 px-4 py-10 text-center text-sm">{t.noHistory}</p>
  return (
    <ul className="divide-y rounded-2xl border bg-background px-4" data-testid="stock-history">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm" data-kind={r.kind}>
          <div className="min-w-0">
            <p className="font-medium text-foreground">
              {dict.enums.stockMovement[r.kind]}
              {showItem && (
                <>
                  {" · "}
                  <Link href={`/${lang}/admin/stock/${r.stockItemId}`} className="underline-offset-2 hover:underline">
                    <bdi>{r.name}</bdi>
                  </Link>
                </>
              )}
            </p>
            <p className="flex flex-wrap gap-x-2">
              <span>{time.format(r.createdAt)}</span>
              <bdi>{r.by ?? t.automatic}</bdi>
              {r.order && (
                <Link href={`/${lang}/admin/orders/${r.order.id}`} className="underline underline-offset-2">
                  #{r.order.number}
                </Link>
              )}
              {r.supplier && <bdi>{r.supplier}</bdi>}
              {r.paid !== null && <Money amount={r.paid} />}
              {r.expiresOn && (
                <span>
                  {t.expiresOn} {day.format(new Date(`${r.expiresOn}T00:00:00Z`))}
                </span>
              )}
              {r.reason && <bdi>{r.reason}</bdi>}
            </p>
          </div>
          <div className="text-end">
            <Quantity value={r.quantity} unit={r.unit} signed className={cn("font-semibold", r.quantity < 0 ? "text-destructive" : "text-foreground")} />
            <p>
              {t.left} <Quantity value={r.balanceAfter} unit={r.unit} />
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function StockHistoryContent({ lang, dict, rows, total, item, itemName, kind, page }: { lang: Locale; dict: Dictionary; rows: MovementView[]; total: number; item: string; itemName: string | null; kind: StockMovementKind | ""; page: number }) {
  const t = dict.admin.stock
  const href = (k: string, p = 1) => `/${lang}/admin/stock/history?${new URLSearchParams({ ...(item ? { item } : {}), ...(k ? { kind: k } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`
  const pages = Math.max(1, Math.ceil(total / HISTORY_SIZE))
  return (
    <main id="main-content" className="space-y-4">
      <StockHeader lang={lang} hint={itemName ?? t.historyHint} />
      <nav aria-label={t.what} className="flex flex-wrap gap-2">
        {(["", ...KINDS] as const).map((k) => (
          <Link key={k || "all"} href={href(k)} aria-current={k === kind ? "page" : undefined} className={cn("rounded-full border px-3 py-1.5 text-sm font-medium", k === kind ? "bg-foreground text-background" : "bg-background")}>
            {k ? dict.enums.stockMovement[k] : dict.admin.audit.all}
          </Link>
        ))}
      </nav>
      <MovementList lang={lang} dict={dict} rows={rows} showItem={!item} />
      {pages > 1 && (
        <div className="flex items-center justify-between">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <Link href={href(kind, page - 1)}>{dict.admin.audit.newer}</Link>
            </Button>
          ) : (
            <span />
          )}
          {page < pages && (
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <Link href={href(kind, page + 1)}>{dict.admin.audit.older}</Link>
            </Button>
          )}
        </div>
      )}
    </main>
  )
}
