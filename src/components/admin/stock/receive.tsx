"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Plus, Trash2 } from "lucide-react"

import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

import { useAdminAction } from "../use-admin-action"
import { receiveStock } from "./actions"
import { CARD, SELECT, StockHeader } from "./parts"
import { QuantityField } from "./quantity"
import type { StockChoice } from "./queries"

type Line = { key: string; stockItemId: string; quantity: number | null; paid: string; expiresOn: string }
const line = (): Line => ({ key: crypto.randomUUID(), stockItemId: "", quantity: null, paid: "", expiresOn: "" })

/** One delivery: who brought it, then a line per item. */
export function ReceiveContent({ lang, stock, suppliers }: { lang: Locale; stock: StockChoice[]; suppliers: { id: string; name: string }[] }) {
  const dict = useDictionary()
  const t = dict?.admin?.stock
  const router = useRouter()
  const { run, pending, errorText } = useAdminAction()
  const [key] = useState(() => crypto.randomUUID())
  const [supplierId, setSupplierId] = useState("")
  const [reference, setReference] = useState("")
  const [lines, setLines] = useState<Line[]>([{ key: "first", stockItemId: "", quantity: null, paid: "", expiresOn: "" }])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (k: string, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === k ? { ...l, ...patch } : l)))
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setErrors({})
    run(
      async () => {
        const res = await receiveStock({
          key,
          supplierId,
          reference,
          lines: lines.map((l) => ({ stockItemId: l.stockItemId, quantity: l.quantity ?? Number.NaN, paid: l.paid.trim(), expiresOn: l.expiresOn })),
        })
        if (!res.success) setErrors(res.errors ?? {})
        return res
      },
      { onSuccess: () => router.push(`/${lang}/admin/stock`) }
    )
  }
  const err = (path: string) => errors[path] && <p className="text-sm text-destructive">{errorText(errors[path])}</p>
  return (
    <main id="main-content" className="space-y-4">
      <StockHeader lang={lang} hint={t?.receiveHint} />
      {stock.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm">{t?.empty}</p>
      ) : (
        <form onSubmit={submit} className={CARD}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="receive-supplier">{t?.supplier}</Label>
              <select id="receive-supplier" className={SELECT} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">–</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="receive-reference">{t?.reference}</Label>
              <Input id="receive-reference" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          </div>
          <ul className="space-y-3">
            {lines.map((l, i) => {
              const item = stock.find((s) => s.id === l.stockItemId)
              return (
                <li key={l.key} className="flex flex-wrap items-start gap-3 rounded-xl bg-muted/50 p-3" data-testid="receive-line">
                  <div className="min-w-44 flex-1 space-y-1.5">
                    <Label htmlFor={`item-${l.key}`}>{t?.item}</Label>
                    <select id={`item-${l.key}`} className={SELECT} value={l.stockItemId} onChange={(e) => set(l.key, { stockItemId: e.target.value, quantity: null })} data-testid="receive-item">
                      <option value="">{t?.choose}</option>
                      {stock.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {err(`lines.${i}.stockItemId`)}
                  </div>
                  <QuantityField
                    key={`${l.key}${l.stockItemId}`}
                    id={`quantity-${l.key}`}
                    testId="receive-quantity"
                    label={t?.quantity}
                    unit={item?.unit ?? "PIECE"}
                    value={null}
                    onChange={(quantity) => set(l.key, { quantity })}
                    error={errors[`lines.${i}.quantity`] && errorText(errors[`lines.${i}.quantity`]!)}
                    className="w-44"
                  />
                  <div className="w-36 space-y-1.5">
                    <Label htmlFor={`paid-${l.key}`}>{t?.paid}</Label>
                    <Input id={`paid-${l.key}`} dir="ltr" inputMode="numeric" className="bg-background" value={l.paid} onChange={(e) => set(l.key, { paid: e.target.value })} data-testid="receive-paid" />
                    {err(`lines.${i}.paid`)}
                  </div>
                  <div className="w-40 space-y-1.5">
                    <Label htmlFor={`exp-${l.key}`}>{t?.expiresOn}</Label>
                    <Input id={`exp-${l.key}`} dir="ltr" type="date" className="bg-background" value={l.expiresOn} onChange={(e) => set(l.key, { expiresOn: e.target.value })} data-testid="receive-expires" />
                    {err(`lines.${i}.expiresOn`)}
                  </div>
                  {lines.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" className="rounded-full sm:mt-5.5" aria-label={t?.removeLine} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>
                      <Trash2 />
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
          <p className="text-xs">{t?.paidHint}</p>
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="outline" className="rounded-full" onClick={() => setLines([...lines, line()])} data-testid="receive-add">
              <Plus />
              {t?.addLine}
            </Button>
            <Button type="submit" className="ms-auto rounded-full" disabled={pending} data-testid="receive-save">
              {pending && <Loader2 className="animate-spin" />}
              {t?.receive}
            </Button>
          </div>
        </form>
      )}
    </main>
  )
}
