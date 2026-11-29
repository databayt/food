"use client"

import { useState, useTransition } from "react"
import { Check, Loader2, MapPin } from "lucide-react"

import { Price } from "@/components/atom/price"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import type { RiderJob } from "@/lib/riders/delivery"
import { mapsUrl } from "@/lib/order/location"

import { markDelivered } from "./actions"

/** Public, phone-first job card behind the rider's WhatsApp link. */
export function RiderContent({ token, job }: { token: string; job: RiderJob }) {
  const dict = useDictionary()
  const t = dict?.rider
  const [pending, startTransition] = useTransition()
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorText = (code: string) => (dict?.errors as Record<string, string> | undefined)?.[code] ?? dict?.errors?.GENERIC ?? code

  const deliver = () =>
    startTransition(async () => {
      setError(null)
      try {
        const res = await markDelivered(token)
        if (res.success) setDone(true)
        else setError(errorText(res.error))
      } catch {
        setError(errorText("NETWORK"))
      }
    })

  if (done) {
    return (
      <main id="main-content" className="mx-auto max-w-md px-4 py-16 text-center" data-testid="rider-done">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-600 text-white">
          <Check className="size-8" />
        </span>
        <h1 className="mt-4 text-2xl font-extrabold">{t?.done}</h1>
        <p className="mt-1">{t?.doneHint}</p>
      </main>
    )
  }

  const hasPin = job.lat != null && job.lng != null
  return (
    <main id="main-content" className="mx-auto max-w-md space-y-4 px-4 py-6">
      <header>
        <h1 className="text-3xl font-extrabold tabular-nums" data-testid="rider-order-number">
          {interpolate(t?.title ?? "Delivery #{number}", { number: job.number })}
        </h1>
        {job.firstName && <p className="text-lg font-semibold text-foreground">{job.firstName}</p>}
      </header>

      <section className="space-y-3 rounded-2xl border p-4">
        {job.address && (
          <p>
            <span className="font-medium text-foreground">{t?.address}:</span> {job.address}
          </p>
        )}
        {hasPin ? (
          <Button asChild variant="outline" className="h-12 w-full rounded-xl text-base">
            <a href={mapsUrl(job.lat!, job.lng!)} target="_blank" rel="noopener noreferrer" data-testid="rider-map">
              <MapPin />
              {t?.openMap}
            </a>
          </Button>
        ) : (
          <p className="text-sm text-amber-700">{t?.noPin}</p>
        )}
        {job.note && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{job.note}</p>}
      </section>

      <section className="rounded-2xl border p-4">
        <h2 className="text-sm font-semibold sm:text-sm lg:text-sm">{t?.items}</h2>
        <ul className="mt-2 space-y-1">
          {job.items.map((i) => (
            <li key={i.id}>
              <span className="font-semibold tabular-nums text-foreground">{i.quantity}×</span> {i.name}
              {i.modifiers.length > 0 && <span className="text-sm"> (+ {i.modifiers.join(", ")})</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl bg-muted p-4" data-testid="rider-collect">
        {job.collectCash ? (
          <>
            <p className="text-sm">{t?.collect}</p>
            <Price amount={job.total} className="text-3xl font-extrabold text-foreground" />
          </>
        ) : (
          <p className="font-semibold text-foreground">{t?.paid}</p>
        )}
      </section>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button size="lg" className="h-14 w-full rounded-xl text-lg" disabled={pending} onClick={deliver} data-testid="rider-delivered">
        {pending ? <Loader2 className="animate-spin" /> : <Check />}
        {job.collectCash ? t?.deliveredCash : t?.delivered}
      </Button>
    </main>
  )
}
