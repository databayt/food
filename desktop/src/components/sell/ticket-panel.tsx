"use client"

import { Banknote, Bike, Loader2, Minus, Plus, Smartphone, Store, Trash2, X } from "lucide-react"

import { cn } from "@/lib/utils"

import { Price, Priced } from "../atom/price"
import { useI18n } from "../internationalization/provider"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Textarea } from "../ui/textarea"
import { MAX_QUANTITY, type OfflineBlock, type ResolvedLine } from "./pure"
import { Segmented } from "./segmented"
import { useTicket } from "./ticket"

const NOTES = [2_000, 5_000, 10_000, 20_000]

export type PanelProps = {
  settings: { deliveryEnabled: boolean; deliveryFee: number; momoEnabled: boolean }
  online: boolean
  resolved: ResolvedLine[]
  total: number
  change: number
  cashNow: boolean
  canCharge: boolean
  pending: boolean
  /** Why the ticket cannot be charged while offline (cash pickup is the only thing that can). */
  offlineBlocked: OfflineBlock
  errors: Record<string, string>
  onCharge: () => void
}

/** The ticket: lines, customer, delivery, payment, and the one big Charge button. */
export function TicketPanel(p: PanelProps) {
  const { t } = useI18n()
  const ticket = useTicket()
  const isDelivery = ticket.fulfillment === "DELIVERY"
  const tendered = ticket.cash === "" ? 0 : Number(ticket.cash)
  const err = (code?: string) => (code ? (t(`errors.${code}`) === `errors.${code}` ? code : t(`errors.${code}`)) : undefined)
  const hasBlocking = p.resolved.some((r) => r.unavailable)
  const momoDisabled = !p.online || !p.settings.momoEnabled

  const chargeLabel = p.cashNow ? t("pos.charge") : ticket.method === "MOMO" ? t("pos.sendPrompt") : t("pos.codCharge")

  return (
    <div className="space-y-4" data-testid="pos-ticket">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{t("pos.ticket")}</h2>
        {ticket.lines.length > 0 && (
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => ticket.clear()} data-testid="pos-clear">
            <X />
            {t("pos.clear")}
          </Button>
        )}
      </div>

      {p.resolved.length === 0 ? (
        <p className="rounded-xl border border-dashed px-3 py-8 text-center text-sm text-muted-foreground">{t("pos.empty")}</p>
      ) : (
        <ul className="divide-y">
          {p.resolved.map(({ line, item, options, lineTotal, unavailable }) => (
            <li key={line.key} className={cn("flex items-center gap-2 py-2", unavailable && "opacity-60")} data-testid="pos-line">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  <bdi>{item?.name ?? "—"}</bdi>
                </p>
                {options.length > 0 && <p className="truncate text-xs text-muted-foreground">+ {options.map((o) => o.name).join(", ")}</p>}
                {line.note && <p className="truncate text-xs italic text-muted-foreground">{line.note}</p>}
                {unavailable && <p className="text-xs font-medium text-destructive">{t("order.soldOut")}</p>}
              </div>
              <div className="flex items-center rounded-full border">
                <Button variant="ghost" size="icon" className="size-9 rounded-full px-0" onClick={() => (line.quantity <= 1 ? ticket.remove(line.key) : ticket.setQuantity(line.key, line.quantity - 1))} aria-label={line.quantity <= 1 ? t("cart.remove") : t("order.decrease")}>
                  {line.quantity <= 1 ? <Trash2 /> : <Minus />}
                </Button>
                <span className="w-6 text-center text-sm font-semibold tabular-nums">{line.quantity}</span>
                <Button variant="ghost" size="icon" className="size-9 rounded-full px-0" disabled={line.quantity >= MAX_QUANTITY} onClick={() => ticket.setQuantity(line.key, line.quantity + 1)} aria-label={t("order.increase")}>
                  <Plus />
                </Button>
              </div>
              <Price amount={lineTotal} className="w-20 shrink-0 justify-end text-sm font-semibold" />
            </li>
          ))}
        </ul>
      )}
      {hasBlocking && <p className="text-sm text-destructive">{t("errors.ITEM_UNAVAILABLE")}</p>}

      {p.settings.deliveryEnabled && (
        <div className="space-y-1">
          <Segmented
            value={ticket.fulfillment}
            onChange={(v) => ticket.setFulfillment(v as "PICKUP" | "DELIVERY")}
            options={[
              { value: "PICKUP", label: t("enums.fulfillment.PICKUP"), icon: <Store className="size-4" /> },
              { value: "DELIVERY", label: t("enums.fulfillment.DELIVERY"), icon: <Bike className="size-4" />, disabled: !p.online },
            ]}
            testId="pos-fulfillment"
          />
          {!p.online && <p className="text-xs text-muted-foreground">{t("desk.sell.deliveryOffline")}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Input value={ticket.name} onChange={(e) => ticket.setField("name", e.target.value)} maxLength={60} className="h-11" placeholder={t("pos.name")} aria-label={t("pos.name")} data-testid="pos-name" />
          {err(p.errors.name) && <p className="text-xs font-medium text-destructive">{err(p.errors.name)}</p>}
        </div>
        <div className="space-y-1">
          <Input
            value={ticket.phone}
            onChange={(e) => ticket.setField("phone", e.target.value)}
            type="tel"
            inputMode="tel"
            dir="ltr"
            maxLength={20}
            className="h-11"
            placeholder={isDelivery || ticket.method === "MOMO" ? t("pos.phone") : t("pos.phoneOptional")}
            aria-label={t("pos.phone")}
            data-testid="pos-phone"
          />
          {err(p.errors.phone) && <p className="text-xs font-medium text-destructive">{err(p.errors.phone)}</p>}
        </div>
      </div>
      {isDelivery && (
        <div className="space-y-1">
          <Textarea value={ticket.address} onChange={(e) => ticket.setField("address", e.target.value)} rows={2} maxLength={200} placeholder={t("pos.address")} aria-label={t("pos.address")} data-testid="pos-address" />
          {err(p.errors.address) && <p className="text-xs font-medium text-destructive">{err(p.errors.address)}</p>}
        </div>
      )}
      <Input value={ticket.note} onChange={(e) => ticket.setField("note", e.target.value)} maxLength={280} className="h-11" placeholder={t("pos.note")} aria-label={t("pos.note")} />

      <dl className="space-y-1 border-t pt-3 text-sm">
        {isDelivery && p.settings.deliveryFee > 0 && (
          <div className="flex justify-between">
            <dt>{t("cart.deliveryFee")}</dt>
            <dd>
              <Price amount={p.settings.deliveryFee} />
            </dd>
          </div>
        )}
        <div className="flex justify-between text-xl font-extrabold">
          <dt>{t("cart.total")}</dt>
          <dd data-testid="pos-total">
            <Price amount={p.total} />
          </dd>
        </div>
      </dl>

      <div className="space-y-1">
        <Segmented
          value={ticket.method}
          onChange={(v) => ticket.setMethod(v as "CASH" | "MOMO")}
          options={[
            { value: "CASH", label: t("pos.cash"), icon: <Banknote className="size-4" /> },
            ...(p.settings.momoEnabled ? [{ value: "MOMO", label: t("pos.momo"), icon: <Smartphone className="size-4" />, disabled: momoDisabled }] : []),
          ]}
          testId="pos-method"
        />
        {!p.online && p.settings.momoEnabled && <p className="text-xs text-muted-foreground" data-testid="momo-offline-reason">{t("desk.sell.momoOffline")}</p>}
      </div>

      {p.cashNow && (
        <div className="space-y-2">
          <label className="flex items-center gap-3 rounded-xl border px-3">
            <span className="shrink-0 text-sm font-medium">{t("pos.received")}</span>
            <input
              value={ticket.cash}
              onChange={(e) => ticket.setCash(e.target.value.replace(/\D/g, "").slice(0, 8))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  if (p.canCharge) p.onCharge()
                }
              }}
              inputMode="numeric"
              dir="ltr"
              className="h-12 min-w-0 flex-1 bg-transparent text-end text-xl font-bold tabular-nums outline-none"
              placeholder="0"
              data-testid="pos-tendered"
            />
          </label>
          {err(p.errors.tendered) && <p className="text-xs font-medium text-destructive">{err(p.errors.tendered)}</p>}
          <div className="grid grid-cols-5 gap-1.5">
            <Button type="button" variant="outline" className="h-10 px-1 text-xs" onClick={() => ticket.setCash(String(p.total))} data-testid="pos-exact">
              {t("pos.exact")}
            </Button>
            {NOTES.map((n) => (
              <Button key={n} type="button" variant="outline" className="h-10 px-1 text-xs tabular-nums" onClick={() => ticket.setCash(String(n))}>
                <Price amount={n} />
              </Button>
            ))}
          </div>
          {ticket.cash !== "" && (
            <p className={cn("text-center text-lg font-bold", p.change >= 0 ? "text-emerald-700" : "text-destructive")} data-testid="pos-change">
              <Priced template={(p.change >= 0 ? t("pos.change") : t("pos.short")).replace("{amount}", "{price}")} amount={Math.abs(p.change)} />
            </p>
          )}
        </div>
      )}
      {!p.online && p.offlineBlocked === "TENDER" && p.resolved.length > 0 && tendered < p.total && <p className="text-xs text-muted-foreground">{t("desk.sell.offlineNeedsCash")}</p>}

      <Button type="button" size="lg" className="h-14 w-full rounded-2xl text-base" disabled={!p.canCharge} onClick={p.onCharge} data-testid="pos-charge">
        {p.pending ? <Loader2 className="animate-spin" /> : ticket.method === "MOMO" ? <Smartphone /> : <Banknote />}
        <Priced template={chargeLabel.replace("{total}", "{price}")} amount={p.total} />
      </Button>
    </div>
  )
}
