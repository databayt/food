"use client"

import { useState } from "react"
import { Loader2, Plus, Trash2 } from "lucide-react"

import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { formatLocalPhone } from "@/lib/order/phone"

import { useAdminAction } from "../use-admin-action"
import { deleteRider, saveRider } from "./actions"

export type RiderRow = { id: string | null; name: string; phone: string; active: boolean }

export function RidersContent({ riders }: { riders: RiderRow[] }) {
  const dict = useDictionary()
  const t = dict?.admin?.riders
  const [adding, setAdding] = useState(false)

  return (
    <main id="main-content" className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t?.title}</h1>
          <p className="text-sm">{t?.hint}</p>
        </div>
        {!adding && (
          <Button variant="black" className="rounded-full" onClick={() => setAdding(true)}>
            <Plus />
            {t?.add}
          </Button>
        )}
      </div>
      {adding && <RiderCard row={{ id: null, name: "", phone: "", active: true }} onSaved={() => setAdding(false)} />}
      {riders.length === 0 && !adding && <p className="rounded-2xl border border-dashed p-6 text-center text-sm">{t?.empty}</p>}
      {riders.map((r) => (
        <RiderCard key={r.id} row={r} />
      ))}
    </main>
  )
}

function RiderCard({ row, onSaved }: { row: RiderRow; onSaved?: () => void }) {
  const dict = useDictionary()
  const t = dict?.admin?.riders
  const { run, pending, errorText } = useAdminAction()
  const [v, setV] = useState({ name: row.name, phone: row.id ? formatLocalPhone(row.phone) : row.phone, active: row.active })
  const [error, setError] = useState<string | null>(null)

  const save = () => {
    setError(null)
    run(
      async () => {
        const res = await saveRider(row.id, v)
        if (!res.success) setError(res.error)
        return res
      },
      { onSuccess: onSaved }
    )
  }

  return (
    <section className="space-y-3 rounded-2xl border bg-background p-4" data-testid="rider-card">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`rider-name-${row.id}`}>{t?.name}</Label>
          <Input id={`rider-name-${row.id}`} className="w-56" maxLength={60} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`rider-phone-${row.id}`}>{t?.phone}</Label>
          <Input
            id={`rider-phone-${row.id}`}
            dir="ltr"
            inputMode="tel"
            className="w-48"
            placeholder="078 123 4567"
            value={v.phone}
            onChange={(e) => setV({ ...v, phone: e.target.value })}
          />
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <Switch checked={v.active} onCheckedChange={(active) => setV({ ...v, active })} />
          {t?.active}
        </label>
        <div className="ms-auto flex items-center gap-2">
          {row.id && (
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full text-destructive"
              disabled={pending}
              aria-label={t?.remove}
              onClick={() => run(() => deleteRider(row.id!))}
            >
              <Trash2 />
            </Button>
          )}
          <Button className="rounded-full" onClick={save} disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {dict?.common?.save}
          </Button>
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{errorText(error)}</p>}
    </section>
  )
}
