"use client"

import { useState } from "react"
import Link from "next/link"
import { Loader2, Plus } from "lucide-react"

import type { Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

import { useAdminAction } from "../use-admin-action"
import { saveStockRules } from "./actions"
import { Alerts, CARD, SELECT, StockHeader } from "./parts"
import { Quantity } from "./quantity"
import type { StockRow, StockRules } from "./queries"
import { CATEGORIES, EVENTS } from "./validation"

export function StockContent({ lang, items, rules, canSetRules, withoutRecipe }: { lang: Locale; items: StockRow[]; rules: StockRules; canSetRules: boolean; withoutRecipe: number }) {
  const dict = useDictionary()
  const t = dict?.admin?.stock
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("")
  const [archived, setArchived] = useState(false)
  const warned = items.filter((i) => i.alerts.length > 0)
  const shown = items.filter(
    (i) => (archived || i.isActive) && (!category || i.category === category) && `${i.name} ${i.sku ?? ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  )
  return (
    <main id="main-content" className="space-y-4">
      <StockHeader lang={lang} hint={t?.hint}>
        <Button asChild variant="black" className="rounded-full">
          <Link href={`/${lang}/admin/stock/new`}>
            <Plus />
            {t?.addItem}
          </Link>
        </Button>
      </StockHeader>

      <Rules key={`${rules.deductAt}${rules.autoHide}`} rules={rules} editable={canSetRules} />

      {warned.length > 0 && (
        <section className={CARD} data-testid="stock-alerts">
          <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.alerts}</h2>
          <ul className="space-y-2 text-sm">
            {warned.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2">
                <Link href={`/${lang}/admin/stock/${i.id}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                  <bdi>{i.name}</bdi>
                </Link>
                <Quantity value={i.quantity} unit={i.unit} />
                <Alerts alerts={i.alerts} />
                {i.maxStock !== null && i.quantity < i.maxStock && i.alerts.some((a) => a === "OUT" || a === "LOW" || a === "BELOW_MIN") && (
                  <span>
                    {t?.orderAbout} <Quantity value={i.maxStock - i.quantity} unit={i.unit} />
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs">{t?.alertsHint}</p>
        </section>
      )}

      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm">{t?.empty}</p>
      ) : (
        <section className="rounded-2xl border bg-background">
          <div className="flex flex-wrap items-center gap-3 border-b p-3">
            <Input type="search" className="w-48 flex-1" placeholder={dict?.common?.search} aria-label={dict?.common?.search} value={query} onChange={(e) => setQuery(e.target.value)} />
            <select className={cn(SELECT, "w-auto")} aria-label={t?.category} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">{t?.allCategories}</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {dict?.enums?.stockCategory?.[c]}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={archived} onCheckedChange={setArchived} />
              {dict?.admin?.menu?.showArchived}
            </label>
          </div>
          <ul className="divide-y">
            {shown.map((i) => (
              <li key={i.id} data-testid="stock-row" data-name={i.name}>
                <Link href={`/${lang}/admin/stock/${i.id}`} className={cn("flex items-center gap-3 px-4 py-3 hover:bg-muted/40", !i.isActive && "opacity-60")}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground">
                      <bdi>{i.name}</bdi>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-sm">
                      {dict?.enums?.stockCategory?.[i.category]}
                      {i.location && <bdi>· {i.location}</bdi>}
                      <Alerts alerts={i.alerts} />
                    </span>
                  </span>
                  {i.countedAt ? <Quantity value={i.quantity} unit={i.unit} className="font-semibold text-foreground" /> : <span className="text-sm">{t?.notCounted}</span>}
                </Link>
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p className="p-6 text-center text-sm">{t?.noMatch}</p>}
        </section>
      )}
      {withoutRecipe > 0 && (
        <p className="text-sm">
          {interpolate(t?.withoutRecipe ?? "", { count: withoutRecipe })}{" "}
          <Link href={`/${lang}/admin/menu`} className="font-medium text-foreground underline underline-offset-2">
            {dict?.admin?.nav?.menu}
          </Link>
        </p>
      )}
    </main>
  )
}

/** When stock is taken. Nothing is deducted until somebody chooses. */
function Rules({ rules, editable }: { rules: StockRules; editable: boolean }) {
  const dict = useDictionary()
  const t = dict?.admin?.stock?.rules
  const { run, pending } = useAdminAction()
  const [v, setV] = useState({ deductAt: rules.deductAt ?? "", autoHide: rules.autoHide })
  const dirty = v.deductAt !== (rules.deductAt ?? "") || v.autoHide !== rules.autoHide
  return (
    <section className={cn(CARD, !rules.deductAt && "border-amber-400")} data-testid="stock-rules">
      <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.title}</h2>
      {!rules.deductAt && <p className="text-sm">{editable ? t?.choose : t?.askOwner}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <select className={cn(SELECT, "sm:w-80")} aria-label={t?.title} disabled={!editable} value={v.deductAt} onChange={(e) => setV({ ...v, deductAt: e.target.value })} data-testid="deduct-at">
          <option value="">{t?.off}</option>
          {EVENTS.map((e) => (
            <option key={e} value={e}>
              {t?.events?.[e]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={v.autoHide} disabled={!editable || !v.deductAt} onCheckedChange={(autoHide) => setV({ ...v, autoHide })} />
          {t?.autoHide}
        </label>
        {editable && dirty && (
          <Button className="rounded-full" disabled={pending} onClick={() => run(() => saveStockRules({ deductAt: v.deductAt || null, autoHide: v.autoHide }))} data-testid="save-rules">
            {pending && <Loader2 className="animate-spin" />}
            {dict?.common?.save}
          </Button>
        )}
      </div>
      <p className="text-xs">{t?.cancelHint}</p>
    </section>
  )
}
