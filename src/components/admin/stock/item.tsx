"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"

import type { StockUnit } from "@/generated/prisma/client"
import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { bigUnit } from "@/lib/stock/rules"
import { cn } from "@/lib/utils"

import { useAdminAction } from "../use-admin-action"
import { moveStock, saveStockItem, setStockItemActive } from "./actions"
import { Alerts, CARD, SELECT, StockHeader } from "./parts"
import { Quantity, QuantityField } from "./quantity"
import type { StockRow } from "./queries"
import { CATEGORIES, MANUAL_KINDS, UNITS } from "./validation"

type Supplier = { id: string; name: string }

export function StockItemContent({
  lang,
  item,
  suppliers,
  uses = [],
  children,
}: {
  lang: Locale
  item: StockRow | null
  suppliers: Supplier[]
  uses?: { id: string; menuItemId: string | null; name: string; quantity: number }[]
  children?: React.ReactNode
}) {
  const dict = useDictionary()
  const t = dict?.admin?.stock
  const { run, pending } = useAdminAction()
  return (
    <main id="main-content" className="space-y-4">
      <StockHeader lang={lang} title={item?.name ?? t?.addItem}>
        {item && (
          <div className="flex flex-wrap items-center gap-2">
            <Alerts alerts={item.alerts} />
            <span className="text-xl font-bold text-foreground" data-testid="stock-quantity">
              <Quantity value={item.quantity} unit={item.unit} />
            </span>
          </div>
        )}
      </StockHeader>
      {item && !item.countedAt && <p className="rounded-2xl border border-amber-400 bg-background p-4 text-sm">{t?.notCountedHint}</p>}
      {item?.isActive && <MoveForm item={item} />}
      <ItemForm key={item?.id ?? "new"} lang={lang} item={item} suppliers={suppliers} />
      {item && (
        <section className={CARD}>
          <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.usedIn}</h2>
          {uses.length === 0 ? (
            <p className="text-sm">{t?.usedNowhere}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {uses.map((u) => (
                <li key={u.id}>
                  <Link className="font-medium text-foreground underline-offset-2 hover:underline" href={`/${lang}/admin/${u.menuItemId ? `menu/${u.menuItemId}` : "modifiers"}`}>
                    <bdi>{u.name}</bdi>
                  </Link>{" "}
                  · <Quantity value={u.quantity} unit={item.unit} />
                </li>
              ))}
            </ul>
          )}
          {(!item.isActive || uses.length === 0) && (
            <Button variant="outline" className="rounded-full" disabled={pending} onClick={() => run(() => setStockItemActive(item.id, !item.isActive))}>
              {item.isActive ? dict?.admin?.menu?.archive : dict?.admin?.menu?.restore}
            </Button>
          )}
        </section>
      )}
      {children}
    </main>
  )
}

/** Count, waste, expired, transfer or return, each kept in the history. */
function MoveForm({ item }: { item: StockRow }) {
  const dict = useDictionary()
  const t = dict?.admin?.stock
  const { run, pending, errorText } = useAdminAction()
  const blank = () => ({ key: crypto.randomUUID(), kind: "COUNT" as (typeof MANUAL_KINDS)[number], incoming: false, quantity: null as number | null, reason: "" })
  const [v, setV] = useState(blank)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setErrors({})
    run(
      async () => {
        const res = await moveStock({ ...v, stockItemId: item.id, quantity: v.quantity ?? Number.NaN })
        if (!res.success) setErrors(res.errors ?? {})
        return res
      },
      { onSuccess: () => setV(blank()) }
    )
  }
  return (
    <form onSubmit={submit} className={CARD}>
      <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.record}</h2>
      <div className="flex flex-wrap items-start gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="move-kind">{t?.what}</Label>
          <select id="move-kind" className={cn(SELECT, "w-52")} value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as typeof v.kind })} data-testid="move-kind">
            {MANUAL_KINDS.map((k) => (
              <option key={k} value={k}>
                {t?.moves?.[k]}
              </option>
            ))}
          </select>
        </div>
        {v.kind === "TRANSFER" && (
          <div className="space-y-1.5">
            <Label htmlFor="move-way">{t?.direction}</Label>
            <select id="move-way" className={cn(SELECT, "w-40")} value={v.incoming ? "in" : "out"} onChange={(e) => setV({ ...v, incoming: e.target.value === "in" })}>
              <option value="out">{t?.outgoing}</option>
              <option value="in">{t?.incoming}</option>
            </select>
          </div>
        )}
        <QuantityField
          key={v.key}
          id="move-quantity"
          label={v.kind === "COUNT" ? t?.countedNow : t?.quantity}
          unit={item.unit}
          value={v.quantity}
          onChange={(quantity) => setV((p) => ({ ...p, quantity }))}
          error={errors.quantity && errorText(errors.quantity)}
        />
        <div className="min-w-48 flex-1 space-y-1.5">
          <Label htmlFor="move-reason">{v.kind === "TRANSFER" ? t?.where : t?.reason}</Label>
          <Input id="move-reason" maxLength={200} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} data-testid="move-reason" />
          {errors.reason && <p className="text-sm text-destructive">{errorText(errors.reason)}</p>}
        </div>
        <Button type="submit" className="rounded-full sm:mt-5.5" disabled={pending} data-testid="move-save">
          {pending && <Loader2 className="animate-spin" />}
          {dict?.common?.save}
        </Button>
      </div>
    </form>
  )
}

function ItemForm({ lang, item, suppliers }: { lang: Locale; item: StockRow | null; suppliers: Supplier[] }) {
  const dict = useDictionary()
  const t = dict?.admin?.stock
  const router = useRouter()
  const { run, pending, errorText } = useAdminAction()
  const per = (unit: StockUnit) => (bigUnit(unit) ? 1000 : 1)
  const [v, setV] = useState({
    name: item?.name ?? "",
    sku: item?.sku ?? "",
    category: item?.category ?? ("INGREDIENT" as const),
    unit: item?.unit ?? ("G" as StockUnit),
    minStock: item?.minStock ?? null,
    maxStock: item?.maxStock ?? null,
    reorderAt: item?.reorderAt ?? null,
    supplierId: item?.supplierId ?? "",
    location: item?.location ?? "",
    opening: null as number | null,
  })
  // Shown per kilo, litre or piece; rounded for reading, sent back only when edited.
  const shownCost = item?.avgCost != null ? String(Math.round(item.avgCost * per(item.unit) * 100) / 100) : ""
  const [cost, setCost] = useState(shownCost)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const err = (key: string) => errors[key] && <p className="text-sm text-destructive">{errorText(errors[key])}</p>
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setErrors({})
    const avgCost = item && cost === shownCost && v.unit === item.unit ? item.avgCost : cost.trim() === "" ? null : Number(cost.replace(",", ".")) / per(v.unit)
    run(
      async () => {
        const res = await saveStockItem(item?.id ?? null, { ...v, avgCost })
        if (!res.success) setErrors(res.errors ?? {})
        return res
      },
      { onSuccess: (data) => !item && router.replace(`/${lang}/admin/stock/${data.id}`) }
    )
  }
  const level = (key: "minStock" | "reorderAt" | "maxStock") => (
    <QuantityField key={`${key}${v.unit}`} id={key} label={t?.levels?.[key]} unit={v.unit} value={v[key]} onChange={(n) => setV((p) => ({ ...p, [key]: n }))} error={errors[key] && errorText(errors[key])} />
  )
  const bigName = dict?.enums?.stockUnit?.[bigUnit(v.unit) ?? v.unit]
  return (
    <form onSubmit={submit} className={CARD}>
      <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.details}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="stock-name">{t?.name}</Label>
          <Input id="stock-name" maxLength={80} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} data-testid="stock-name" />
          {err("name")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="stock-category">{t?.category}</Label>
          <select id="stock-category" className={SELECT} value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as typeof v.category })}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {dict?.enums?.stockCategory?.[c]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="stock-unit">{t?.measuredIn}</Label>
          <select
            id="stock-unit"
            className={SELECT}
            disabled={item?.hasHistory}
            value={v.unit}
            onChange={(e) => setV({ ...v, unit: e.target.value as StockUnit, minStock: null, maxStock: null, reorderAt: null, opening: null })}
            data-testid="stock-unit"
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t?.units?.[u]}
              </option>
            ))}
          </select>
          {err("unit")}
        </div>
        {!item && (
          <QuantityField
            key={`opening${v.unit}`}
            id="stock-opening"
            label={t?.opening}
            unit={v.unit}
            value={null}
            onChange={(opening) => setV((p) => ({ ...p, opening }))}
            error={errors.opening && errorText(errors.opening)}
          />
        )}
        <div className="space-y-1.5">
          <Label htmlFor="stock-cost">
            {t?.costPer} {bigName}
          </Label>
          <Input id="stock-cost" dir="ltr" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} data-testid="stock-cost" />
          {err("avgCost")}
        </div>
        {level("reorderAt")}
        {level("minStock")}
        {level("maxStock")}
        <div className="space-y-1.5">
          <Label htmlFor="stock-supplier">{t?.supplier}</Label>
          <select id="stock-supplier" className={SELECT} value={v.supplierId} onChange={(e) => setV({ ...v, supplierId: e.target.value })}>
            <option value="">–</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="stock-location">{t?.location}</Label>
          <Input id="stock-location" maxLength={80} value={v.location} onChange={(e) => setV({ ...v, location: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="stock-sku">{t?.sku}</Label>
          <Input id="stock-sku" dir="ltr" maxLength={40} value={v.sku} onChange={(e) => setV({ ...v, sku: e.target.value })} />
          {err("sku")}
        </div>
      </div>
      <p className="text-xs">{t?.costHint}</p>
      <Button type="submit" className="rounded-full" disabled={pending} data-testid="save-stock-item">
        {pending && <Loader2 className="animate-spin" />}
        {dict?.common?.save}
      </Button>
    </form>
  )
}
