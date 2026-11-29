"use client"

import { useState } from "react"
import { Loader2, Plus } from "lucide-react"

import type { Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"

import { useAdminAction } from "../use-admin-action"
import { createDevice, revokeDevice } from "./actions"

export type DeviceStatus = "pending" | "expired" | "active" | "revoked"
export type DeviceRow = {
  id: string
  name: string
  status: DeviceStatus
  /** No app has claimed the pairing code yet. */
  unpaired: boolean
  lastSeenAt: string | null
  createdAt: string
}

const TONE: Record<DeviceStatus, string> = {
  pending: "bg-amber-100 text-amber-900",
  expired: "bg-muted text-muted-foreground",
  active: "bg-emerald-100 text-emerald-900",
  revoked: "bg-red-100 text-red-900",
}

export function DevicesContent({ lang, devices }: { lang: Locale; devices: DeviceRow[] }) {
  const dict = useDictionary()
  const t = dict?.admin?.devices
  const { run, pending } = useAdminAction()
  const [issued, setIssued] = useState<{ code: string; expiresAt: string } | null>(null)
  const time = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Kigali" }).format(new Date(iso))

  return (
    <main id="main-content" className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold lg:text-3xl">{t?.title}</h1>
        <Button variant="black" className="rounded-full" disabled={pending} onClick={() => run(createDevice, { onSuccess: setIssued })}>
          {pending ? <Loader2 className="animate-spin" /> : <Plus />}
          {t?.add}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t?.hint}</p>

      {issued && (
        <section className="space-y-2 rounded-2xl border bg-background p-6 text-center" aria-live="polite">
          <p className="text-sm font-medium">{t?.codeTitle}</p>
          <p className="font-mono text-5xl font-extrabold tracking-[0.3em] tabular-nums" dir="ltr">
            {issued.code}
          </p>
          <p className="text-sm text-muted-foreground">{t?.codeHint}</p>
          <p className="text-xs text-muted-foreground">{interpolate(t?.expiresAt ?? "", { time: time(issued.expiresAt) })}</p>
          <Button variant="ghost" className="rounded-full" onClick={() => setIssued(null)}>
            {t?.close}
          </Button>
        </section>
      )}

      {devices.length === 0 ? (
        <p className="rounded-2xl border bg-background p-6 text-center text-sm text-muted-foreground">{t?.empty}</p>
      ) : (
        <ul className="space-y-3">
          {devices.map((d) => (
            <DeviceCard key={d.id} row={d} time={time} />
          ))}
        </ul>
      )}
    </main>
  )
}

function DeviceCard({ row, time }: { row: DeviceRow; time: (iso: string) => string }) {
  const dict = useDictionary()
  const t = dict?.admin?.devices
  const { run, pending } = useAdminAction()
  const label = t?.[row.status === "pending" ? "pending" : row.status]
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-background p-4">
      <div className="space-y-1">
        <p className="font-semibold text-foreground">{row.unpaired ? t?.unpaired : row.name}</p>
        <p className="text-sm text-muted-foreground">
          {t?.lastSeen}: {row.lastSeenAt ? time(row.lastSeenAt) : t?.never}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${TONE[row.status]}`}>{label}</span>
        {row.status !== "revoked" && (
          <Button
            variant="outline"
            className="rounded-full"
            disabled={pending}
            onClick={() => {
              if (window.confirm(t?.revokeConfirm)) run(() => revokeDevice(row.id))
            }}
          >
            {pending && <Loader2 className="animate-spin" />}
            {t?.revoke}
          </Button>
        )}
      </div>
    </li>
  )
}
