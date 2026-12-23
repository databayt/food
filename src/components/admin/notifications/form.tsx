"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"

import { i18n, localeConfig } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import type { Topic } from "@/lib/notifications/topics"
import { formatLocalPhone } from "@/lib/order/phone"
import { cn } from "@/lib/utils"

import { CARD, SELECT } from "../stock/parts"
import { useAdminAction } from "../use-admin-action"
import { markSeen, saveAlerts, saveReportHour, testAlert } from "./actions"

/** Fired once the list is on the screen; the header bell listens. */
export const SEEN_EVENT = "notifications-seen"

export function Seen({ until }: { until: string }) {
  useEffect(() => {
    markSeen(until)
      .then((res) => res.success && window.dispatchEvent(new Event(SEEN_EVENT)))
      .catch(() => {
        // offline: they stay new
      })
  }, [until])
  return null
}

type Alerts = { phone: string; locale: string; topics: Topic[]; amounts: boolean }

export function AlertsForm({ topics, initial, available, last }: { topics: Topic[]; initial: Alerts; available: boolean; last: string | null }) {
  const dict = useDictionary()
  const t = dict?.notifications?.alerts
  const { run, pending, errorText } = useAdminAction()
  const start = { ...initial, phone: initial.phone ? formatLocalPhone(initial.phone) : "" }
  const [v, setV] = useState(start)
  const [error, setError] = useState<string | null>(null)
  const saved = initial.phone !== "" && formatLocalPhone(initial.phone) === v.phone

  return (
    <form
      className={CARD}
      data-testid="alerts"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        run(async () => {
          const res = await saveAlerts(v)
          if (!res.success) setError(res.errors?.phone ?? null)
          return res
        })
      }}
    >
      <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.title}</h2>
      <p className="text-sm">{available ? t?.hint : t?.unavailable}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="alerts-phone">{t?.phone}</Label>
          <Input id="alerts-phone" type="tel" dir="ltr" value={v.phone} aria-invalid={!!error} onChange={(e) => setV({ ...v, phone: e.target.value })} />
          {error && <p className="text-sm text-destructive">{errorText(error)}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="alerts-locale">{t?.language}</Label>
          <select id="alerts-locale" className={SELECT} value={v.locale} onChange={(e) => setV({ ...v, locale: e.target.value })}>
            {i18n.locales.map((l) => (
              <option key={l} value={l}>
                {localeConfig[l].nativeName}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">{t?.about}</legend>
        {topics.map((topic) => (
          <label key={topic} className="flex items-center gap-2 text-sm">
            <Switch checked={v.topics.includes(topic)} data-testid={`topic-${topic}`} onCheckedChange={(on) => setV({ ...v, topics: on ? [...v.topics, topic] : v.topics.filter((x) => x !== topic) })} />
            {dict?.notifications?.topics?.[topic]}
          </label>
        ))}
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <Switch checked={v.amounts} data-testid="alerts-amounts" onCheckedChange={(amounts) => setV({ ...v, amounts })} />
        <span>
          <span className="block font-medium text-foreground">{t?.amounts}</span>
          {t?.amountsHint}
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="rounded-full" disabled={pending} data-testid="alerts-save">
          {pending && <Loader2 className="animate-spin" />}
          {dict?.common?.save}
        </Button>
        {available && saved && (
          <Button type="button" variant="outline" className="rounded-full" disabled={pending} onClick={() => run(testAlert, { success: t?.testSent })}>
            {t?.test}
          </Button>
        )}
        {last && <span className={cn("text-xs text-muted-foreground")}>{last}</span>}
      </div>
    </form>
  )
}

export function ReportHour({ initial }: { initial: number }) {
  const t = useDictionary()?.notifications?.reportHour
  const { run, pending } = useAdminAction()
  return (
    <section className={CARD}>
      <Label htmlFor="report-hour" className="text-base font-semibold">
        {t?.title}
      </Label>
      <p className="text-sm">{t?.hint}</p>
      <select id="report-hour" dir="ltr" className={cn(SELECT, "sm:w-40")} disabled={pending} defaultValue={initial} onChange={(e) => run(() => saveReportHour(Number(e.target.value)))}>
        {Array.from({ length: 24 }, (_, h) => (
          <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00`}</option>
        ))}
      </select>
    </section>
  )
}
