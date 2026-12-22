"use client"

import { useState } from "react"
import { Loader2, Plus } from "lucide-react"

import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"

import { useAdminAction } from "../use-admin-action"
import { saveSupplier } from "./actions"
import { CARD, StockHeader } from "./parts"

type Row = { id: string | null; name: string; phone: string | null; note: string | null; isActive: boolean }

export function SuppliersContent({ lang, suppliers }: { lang: Locale; suppliers: Row[] }) {
  const t = useDictionary()?.admin?.stock
  const [adding, setAdding] = useState(false)
  return (
    <main id="main-content" className="space-y-4">
      <StockHeader lang={lang}>
        {!adding && (
          <Button variant="black" className="rounded-full" onClick={() => setAdding(true)}>
            <Plus />
            {t?.addSupplier}
          </Button>
        )}
      </StockHeader>
      {adding && <SupplierCard row={{ id: null, name: "", phone: "", note: "", isActive: true }} onSaved={() => setAdding(false)} />}
      {suppliers.length === 0 && !adding && <p className="rounded-2xl border border-dashed p-6 text-center text-sm">{t?.noSuppliers}</p>}
      {suppliers.map((s) => (
        <SupplierCard key={s.id} row={s} />
      ))}
    </main>
  )
}

function SupplierCard({ row, onSaved }: { row: Row; onSaved?: () => void }) {
  const dict = useDictionary()
  const t = dict?.admin?.stock
  const { run, pending, errorText } = useAdminAction()
  const [v, setV] = useState({ name: row.name, phone: row.phone ?? "", note: row.note ?? "", isActive: row.isActive })
  const [error, setError] = useState<string | null>(null)
  const save = () => {
    setError(null)
    run(
      async () => {
        const res = await saveSupplier(row.id, v)
        if (!res.success) setError(Object.values(res.errors ?? {})[0] ?? res.error)
        return res
      },
      { onSuccess: onSaved }
    )
  }
  const field = (key: "name" | "phone" | "note", label: string | undefined, max: number, className: string) => (
    <div className={`space-y-1.5 ${className}`}>
      <Label htmlFor={`sup-${key}-${row.id}`}>{label}</Label>
      <Input id={`sup-${key}-${row.id}`} maxLength={max} dir={key === "phone" ? "ltr" : undefined} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
    </div>
  )
  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-end gap-3">
        {field("name", t?.name, 80, "w-56")}
        {field("phone", t?.phone, 20, "w-44")}
        {field("note", t?.note, 200, "min-w-48 flex-1")}
        <label className="flex h-9 items-center gap-2 text-sm">
          <Switch checked={v.isActive} onCheckedChange={(isActive) => setV({ ...v, isActive })} />
          {dict?.admin?.riders?.active}
        </label>
        <Button className="rounded-full" disabled={pending} onClick={save}>
          {pending && <Loader2 className="animate-spin" />}
          {dict?.common?.save}
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{errorText(error)}</p>}
    </section>
  )
}
