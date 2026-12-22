"use client"

import { useState } from "react"

import { Price } from "@/components/atom/price"
import { useAdminAction } from "@/components/admin/use-admin-action"
import { localeConfig, type Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"

import { addMovement, closeShift, openShift, receiveCash } from "./actions"
import { Money, Movements } from "./movements"
import type { MyShift } from "./queries"

const KINDS = ["EXPENSE", "CASH_IN", "CASH_OUT"] as const
const digits = (v: string) => v.replace(/\D/g, "").slice(0, 9)

export function ShiftContent({ lang, open, last, waiting }: { lang: Locale } & MyShift) {
  const dict = useDictionary()
  const t = dict?.shift
  const { run, pending } = useAdminAction()
  const [opening, setOpening] = useState("")
  const [counted, setCounted] = useState("")
  const [note, setNote] = useState("")
  const [kind, setKind] = useState<(typeof KINDS)[number]>("EXPENSE")
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const [sure, setSure] = useState(false)
  const fmt = new Intl.DateTimeFormat(localeConfig[lang].intl, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE })
  const card = "space-y-3 rounded-2xl border bg-background p-4"

  return (
    <main id="main-content" className="mx-auto max-w-2xl space-y-4 px-4 py-4">
      <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t?.title}</h1>

      {!open && last?.closedAt && (
        <section className={card} data-testid="last-shift">
          <h2 className="text-base font-semibold sm:text-base lg:text-base">{interpolate(t?.lastClosed ?? "{time}", { time: fmt.format(last.closedAt) })}</h2>
          <Result expected={last.expectedCash ?? 0} counted={last.countedCash ?? 0} />
          <p className="text-sm">{dict?.enums?.shiftStatus?.[last.status]}</p>
        </section>
      )}

      {!open && (
        <form
          className={card}
          onSubmit={(e) => {
            e.preventDefault()
            run(() => openShift({ openingCash: opening }), { success: t?.opened, onSuccess: () => setOpening("") })
          }}
        >
          <p>{t?.openHint}</p>
          <Label htmlFor="opening-cash">{t?.openingCash}</Label>
          <Input id="opening-cash" inputMode="numeric" value={opening} onChange={(e) => setOpening(digits(e.target.value))} data-testid="opening-cash" />
          <Button type="submit" className="h-11 w-full rounded-full" disabled={pending || opening === ""} data-testid="open-shift">
            {t?.open}
          </Button>
        </form>
      )}

      {open && (
        <>
          <section className={card} data-testid="open-shift-card">
            <p>{interpolate(t?.openSince ?? "{time}", { time: fmt.format(open.openedAt) })}</p>
            <p className="flex justify-between font-medium text-foreground">
              {t?.openingCash}
              <Price amount={open.openingCash} />
            </p>
            <Movements rows={open.movements} />
          </section>

          <form
            className={card}
            onSubmit={(e) => {
              e.preventDefault()
              run(() => addMovement({ kind, amount, note: reason }), {
                onSuccess: () => {
                  setAmount("")
                  setReason("")
                },
              })
            }}
          >
            <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.movement}</h2>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t?.movement}>
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={cn("h-10 rounded-full border px-4 text-sm font-medium", kind === k ? "border-foreground bg-foreground text-background" : "bg-background")}
                >
                  {dict?.enums?.cashMovementKind?.[k]}
                </button>
              ))}
            </div>
            <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} aria-label={t?.amount} placeholder={t?.amount} data-testid="movement-amount" />
            <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} aria-label={t?.what} placeholder={t?.what} data-testid="movement-note" />
            <Button type="submit" variant="outline" className="h-11 w-full rounded-full" disabled={pending || !amount || reason.trim().length < 3} data-testid="add-movement">
              {t?.record}
            </Button>
          </form>
        </>
      )}

      {waiting.length > 0 && (
        <section className={card} data-testid="waiting-cash">
          <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.waiting}</h2>
          <p className="text-sm">{open ? t?.waitingHint : t?.waitingClosed}</p>
          <ul className="divide-y">
            {waiting.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm" data-number={p.number}>
                <span>
                  #{p.number}
                  {p.from && (
                    <>
                      {" · "}
                      <bdi>{p.from}</bdi>
                    </>
                  )}{" "}
                  · <Price amount={p.amount} />
                </span>
                {open && (
                  <Button size="sm" variant="outline" className="h-10 rounded-full px-5" disabled={pending} onClick={() => run(() => receiveCash({ paymentId: p.id }))} data-testid="receive-cash">
                    {t?.receive}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {open && (
        <form
          className={card}
          onSubmit={(e) => {
            e.preventDefault()
            if (!sure) return setSure(true)
            run(() => closeShift({ countedCash: counted, note }), {
              success: t?.closed,
              onSuccess: () => {
                setCounted("")
                setNote("")
                setSure(false)
              },
            })
          }}
        >
          <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.close}</h2>
          <p className="text-sm">{t?.closeHint}</p>
          <Label htmlFor="counted-cash">{t?.countedCash}</Label>
          <Input
            id="counted-cash"
            inputMode="numeric"
            value={counted}
            onChange={(e) => {
              setCounted(digits(e.target.value))
              setSure(false)
            }}
            data-testid="counted-cash"
          />
          <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} aria-label={t?.comment} placeholder={t?.comment} />
          <Button type="submit" variant={sure ? "destructive" : "black"} className="h-11 w-full rounded-full" disabled={pending || counted === ""} data-testid="close-shift">
            {sure ? t?.closeSure : t?.close}
          </Button>
        </form>
      )}
    </main>
  )
}

export function Result({ expected, counted }: { expected: number; counted: number }) {
  const t = useDictionary()?.shift
  const diff = counted - expected
  return (
    <dl className="space-y-1 text-sm">
      {[
        [t?.expected, expected],
        [t?.countedCash, counted],
      ].map(([label, value]) => (
        <div key={String(label)} className="flex justify-between">
          <dt>{label}</dt>
          <dd>
            <Money amount={Number(value)} />
          </dd>
        </div>
      ))}
      <div className={cn("flex justify-between font-semibold", diff === 0 ? "text-foreground" : "text-destructive")} data-testid="difference" data-value={diff}>
        <dt>{diff === 0 ? t?.exact : diff < 0 ? t?.short : t?.over}</dt>
        <dd>
          <Money amount={diff} />
        </dd>
      </div>
    </dl>
  )
}
