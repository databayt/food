"use client"

import { useEffect, useState } from "react"
import { Minus, Plus } from "lucide-react"

import { cn } from "@/lib/utils"

import { Price } from "../atom/price"
import { useI18n } from "../internationalization/provider"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet"
import { computeLine, groupsOk, MAX_QUANTITY, type CartLine, type MenuItemView } from "./pure"

/** Options for one item: required choices (which drink) and extras, with the live line price. */
export function ItemSheet({ item, open, onOpenChange, onAdd }: { item: MenuItemView | null; open: boolean; onOpenChange: (o: boolean) => void; onAdd: (line: Omit<CartLine, "key">) => void }) {
  const { t } = useI18n()
  const [picked, setPicked] = useState<string[]>([])
  const [quantity, setQuantity] = useState(1)
  const [note, setNote] = useState("")

  useEffect(() => {
    if (open) {
      setPicked([])
      setQuantity(1)
      setNote("")
    }
  }, [open, item?.id])

  if (!item) return null
  const options = item.modifierGroups.flatMap((g) => g.options).filter((o) => picked.includes(o.id))
  const valid = groupsOk(item, picked)
  const total = computeLine(item.price, quantity, options.map((o) => o.price))

  const toggle = (groupId: string, optionId: string) => {
    const g = item.modifierGroups.find((x) => x.id === groupId)
    if (!g) return
    setPicked((cur) => {
      const inGroup = cur.filter((id) => g.options.some((o) => o.id === id))
      if (cur.includes(optionId)) return cur.filter((id) => id !== optionId)
      // one-of group: the new pick replaces the old one; many-of: stop at the maximum.
      if (g.maxSelect === 1) return [...cur.filter((id) => !inGroup.includes(id)), optionId]
      if (inGroup.length >= g.maxSelect) return cur
      return [...cur, optionId]
    })
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-4">
          <SheetTitle>{item.name}</SheetTitle>
          <SheetDescription>
            <Price amount={item.price} />
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          {item.modifierGroups.map((g) => (
            <fieldset key={g.id} className="space-y-2">
              <legend className="mb-1 flex w-full items-center justify-between text-sm font-bold">
                {g.name}
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", g.minSelect > 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                  {g.minSelect > 0 ? t("desk.sell.required") : g.maxSelect > 1 ? t("desk.sell.upTo", { max: g.maxSelect }) : t("common.optional")}
                </span>
              </legend>
              {g.options.map((o) => {
                const on = picked.includes(o.id)
                return (
                  <button
                    key={o.id}
                    type="button"
                    role={g.maxSelect === 1 ? "radio" : "checkbox"}
                    aria-checked={on}
                    disabled={!o.isAvailable}
                    onClick={() => toggle(g.id, o.id)}
                    className={cn("flex h-12 w-full items-center justify-between rounded-xl border px-3 text-start text-sm font-medium disabled:opacity-40", on && "border-foreground bg-foreground/5 ring-1 ring-foreground")}
                    data-testid="pos-option"
                  >
                    <span>
                      {o.name}
                      {!o.isAvailable && <span className="ms-2 text-xs text-destructive">{t("order.soldOut")}</span>}
                    </span>
                    {o.price > 0 && <Price amount={o.price} className="text-muted-foreground" />}
                  </button>
                )
              })}
            </fieldset>
          ))}
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} className="h-11" placeholder={t("desk.sell.itemNote")} />
        </div>
        <div className="flex items-center gap-3 border-t p-4">
          <div className="flex items-center rounded-full border">
            <Button variant="ghost" size="icon" className="size-10 rounded-full px-0" disabled={quantity <= 1} onClick={() => setQuantity((q) => q - 1)} aria-label={t("order.decrease")}>
              <Minus />
            </Button>
            <span className="w-7 text-center font-semibold tabular-nums">{quantity}</span>
            <Button variant="ghost" size="icon" className="size-10 rounded-full px-0" disabled={quantity >= MAX_QUANTITY} onClick={() => setQuantity((q) => q + 1)} aria-label={t("order.increase")}>
              <Plus />
            </Button>
          </div>
          <Button
            className="h-12 flex-1 rounded-2xl text-base"
            disabled={!valid}
            onClick={() => {
              onAdd({ itemId: item.id, optionIds: picked, quantity, note: note.trim() })
              onOpenChange(false)
            }}
            data-testid="pos-sheet-add"
          >
            {t("desk.sell.addToTicket")} · <Price amount={total} />
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
