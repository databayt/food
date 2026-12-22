"use client"

import { useState } from "react"
import Link from "next/link"
import { Loader2, Plus, Trash2 } from "lucide-react"

import { Money } from "@/components/cashier/shift/movements"
import type { Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { portions } from "@/lib/stock/rules"

import { useAdminAction } from "../use-admin-action"
import { saveRecipe } from "./actions"
import { SELECT } from "./parts"
import { QuantityField } from "./quantity"
import type { RecipeRow, StockChoice } from "./queries"
import type { RecipeTarget } from "./validation"

type Line = { key: string; stockItemId: string; quantity: number | null }

/** What one portion uses up, with what that costs and how many the stock still allows. */
export function RecipeEditor({ lang, target, recipe, stock, price }: { lang: Locale; target: RecipeTarget; recipe: RecipeRow[]; stock: StockChoice[]; price: number }) {
  const dict = useDictionary()
  const t = dict?.admin?.stock?.recipe
  const { run, pending, errorText } = useAdminAction()
  const [lines, setLines] = useState<Line[]>(() => recipe.map((r) => ({ key: r.stockItemId, ...r })))
  const [error, setError] = useState<string | null>(null)
  const set = (key: string, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const known = lines.flatMap((l) => {
    const item = stock.find((s) => s.id === l.stockItemId)
    return item && l.quantity ? [{ item, quantity: l.quantity }] : []
  })
  const costed = known.length > 0 && known.length === lines.length && known.every((k) => k.item.avgCost !== null)
  const cost = Math.round(known.reduce((sum, k) => sum + (k.item.avgCost ?? 0) * k.quantity, 0))
  const left = portions(known.flatMap((k) => (k.item.free === null ? [] : [{ quantity: k.quantity, free: k.item.free }])))

  const save = () => {
    setError(null)
    run(async () => {
      const res = await saveRecipe({ target, lines: lines.map((l) => ({ stockItemId: l.stockItemId, quantity: l.quantity ?? Number.NaN })) })
      if (!res.success) setError(Object.values(res.errors ?? {})[0] ?? res.error)
      return res
    })
  }

  if (stock.length === 0)
    return (
      <p className="text-sm">
        {t?.noStock}{" "}
        <Link href={`/${lang}/admin/stock/new`} className="font-medium text-foreground underline underline-offset-2">
          {dict?.admin?.stock?.addItem}
        </Link>
      </p>
    )
  return (
    <div className="space-y-3" data-testid="recipe">
      {lines.length === 0 && <p className="text-sm">{t?.none}</p>}
      <ul className="space-y-2">
        {lines.map((l) => (
          <li key={l.key} className="flex flex-wrap items-center gap-2">
            <select className={`${SELECT} sm:w-64`} aria-label={dict?.admin?.stock?.item} value={l.stockItemId} onChange={(e) => set(l.key, { stockItemId: e.target.value, quantity: null })} data-testid="recipe-item">
              <option value="">{dict?.admin?.stock?.choose}</option>
              {stock
                .filter((s) => s.id === l.stockItemId || !lines.some((x) => x.stockItemId === s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
            <QuantityField key={l.stockItemId} id={`recipe-${l.key}`} testId="recipe-quantity" unit={stock.find((s) => s.id === l.stockItemId)?.unit ?? "PIECE"} value={l.quantity} onChange={(quantity) => set(l.key, { quantity })} className="w-40" />
            <Button type="button" variant="ghost" size="icon" className="rounded-full" aria-label={dict?.admin?.stock?.removeLine} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      {known.length > 0 && (
        <p className="flex flex-wrap gap-x-4 text-sm" data-testid="recipe-cost">
          {costed ? (
            <>
              <span>
                {t?.cost} <Money amount={cost} />
              </span>
              {price > 0 && (
                <span>
                  {t?.leaves} <Money amount={price - cost} />
                </span>
              )}
            </>
          ) : (
            <span>{t?.noCost}</span>
          )}
          {left !== null && <span data-testid="recipe-portions">{interpolate(t?.portions ?? "", { count: left })}</span>}
        </p>
      )}
      {error && <p className="text-sm text-destructive">{errorText(error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setLines([...lines, { key: crypto.randomUUID(), stockItemId: "", quantity: null }])} data-testid="recipe-add">
          <Plus />
          {t?.add}
        </Button>
        <Button type="button" size="sm" className="shrink-0 rounded-full px-4" disabled={pending} onClick={save} data-testid="recipe-save">
          {pending && <Loader2 className="animate-spin" />}
          {t?.save}
        </Button>
      </div>
    </div>
  )
}
