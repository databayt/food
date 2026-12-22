"use client"

import { useState } from "react"

import { adjustShift, approveShift } from "@/components/cashier/shift/actions"
import { Result } from "@/components/cashier/shift/content"
import { Money, Movements } from "@/components/cashier/shift/movements"
import type { ShiftView } from "@/components/cashier/shift/queries"
import { localeConfig, type Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { TIME_ZONE } from "@/lib/site"

import { useAdminAction } from "../use-admin-action"

export function ShiftsContent({ lang, shifts, canApproveOwn, userId }: { lang: Locale; shifts: ShiftView[]; canApproveOwn: boolean; userId: string }) {
  const t = useDictionary()?.shift
  return (
    <main id="main-content" className="space-y-4">
      <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t?.adminTitle}</h1>
      <p className="text-sm text-muted-foreground">{t?.adminHint}</p>
      {shifts.length === 0 && <p className="rounded-2xl border border-dashed bg-background/60 px-4 py-10 text-center text-sm">{t?.empty}</p>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {shifts.map((s) => (
          <ShiftCard key={s.id} lang={lang} shift={s} mayDecide={canApproveOwn || s.userId !== userId} />
        ))}
      </ul>
    </main>
  )
}

function ShiftCard({ lang, shift: s, mayDecide }: { lang: Locale; shift: ShiftView; mayDecide: boolean }) {
  const dict = useDictionary()
  const t = dict?.shift
  const { run, pending } = useAdminAction()
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const fmt = new Intl.DateTimeFormat(localeConfig[lang].intl, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE })
  const counted = s.status !== "OPEN"
  const lines: [string | undefined, number][] = [
    [t?.openingCash, s.openingCash],
    [t?.cashSales, s.totals.sales],
    [t?.cashRefunds, -s.totals.refunds],
    [dict?.enums?.cashMovementKind?.CASH_IN, s.totals.cashIn],
    [dict?.enums?.cashMovementKind?.CASH_OUT, -s.totals.cashOut],
    [t?.expenses, -s.totals.expenses],
  ]

  return (
    <li className="space-y-3 rounded-2xl border bg-background p-4" data-testid="shift" data-status={s.status} data-user={s.userName}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold sm:text-base lg:text-base">
          <bdi>{s.userName}</bdi>
        </h2>
        <span className="text-sm font-medium text-foreground">{dict?.enums?.shiftStatus?.[s.status]}</span>
      </div>
      <p className="text-sm text-muted-foreground">
        {fmt.format(s.openedAt)}
        {s.closedAt && ` – ${fmt.format(s.closedAt)}`}
      </p>
      <dl className="space-y-1 text-sm">
        {lines
          .filter(([, value], i) => i < 2 || value !== 0)
          .map(([label, value]) => (
            <div key={label} className="flex justify-between">
              <dt>{label}</dt>
              <dd>
                <Money amount={value} />
              </dd>
            </div>
          ))}
      </dl>
      {/* A corrected shift compares the count with expected + adjustments. */}
      {counted && <Result expected={(s.expectedCash ?? 0) + s.totals.adjustments} counted={s.countedCash ?? 0} />}
      <Movements rows={s.movements} />
      {s.closeNote && <p className="text-sm">{s.closeNote}</p>}
      {s.approvedByName && (
        <p className="text-sm">
          {dict?.enums?.shiftStatus?.APPROVED}: <bdi>{s.approvedByName}</bdi>
        </p>
      )}
      {counted && mayDecide && (
        <div className="space-y-2 border-t pt-3">
          {s.status === "CLOSED" && (
            <Button className="h-11 w-full rounded-full" disabled={pending} onClick={() => run(() => approveShift({ shiftId: s.id }))} data-testid="approve-shift">
              {t?.approve}
            </Button>
          )}
          <details>
            <summary className="min-h-10 cursor-pointer py-2 text-sm font-medium">{t?.adjust}</summary>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault()
                run(() => adjustShift({ shiftId: s.id, amount, reason }), {
                  onSuccess: () => {
                    setAmount("")
                    setReason("")
                  },
                })
              }}
            >
              <p className="text-sm">{t?.adjustHint}</p>
              <Input dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, "").slice(0, 10))} aria-label={t?.amount} placeholder={t?.amount} data-testid="adjust-amount" />
              <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} aria-label={t?.what} placeholder={t?.what} data-testid="adjust-reason" />
              <Button type="submit" variant="outline" className="h-11 w-full rounded-full" disabled={pending || !amount || reason.trim().length < 3} data-testid="adjust-shift">
                {t?.record}
              </Button>
            </form>
          </details>
        </div>
      )}
      {counted && !mayDecide && s.status === "CLOSED" && <p className="text-sm">{t?.ownShift}</p>}
    </li>
  )
}
