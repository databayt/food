"use client"

import { useState } from "react"
import Link from "next/link"
import { Loader2, Plus, QrCode, RefreshCw } from "lucide-react"

import type { Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"

import { useAdminAction } from "../use-admin-action"
import { regenerateTableCode, saveTable } from "./actions"

export type TableRow = {
  id: string | null
  label: string
  code: string | null
  sortOrder: number
  active: boolean
}

export function TablesContent({ lang, tables }: { lang: Locale; tables: TableRow[] }) {
  const dict = useDictionary()
  const t = dict?.admin?.tables
  const [adding, setAdding] = useState(false)

  return (
    <main id="main-content" className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t?.title}</h1>
        <div className="flex flex-wrap justify-end gap-2">
          {tables.some((row) => row.active) && (
            <Button asChild variant="outline" className="rounded-full">
              <Link href={`/${lang}/admin/qr?kind=tables`} data-testid="tables-print-qr">
                <QrCode />
                {t?.printQr}
              </Link>
            </Button>
          )}
          {!adding && (
            <Button variant="black" className="rounded-full" onClick={() => setAdding(true)}>
              <Plus />
              {t?.add}
            </Button>
          )}
        </div>
      </div>
      <p>{t?.hint}</p>
      {adding && <TableCard row={{ id: null, label: "", code: null, sortOrder: (tables.length + 1) * 10, active: true }} onSaved={() => setAdding(false)} />}
      {tables.length === 0 && !adding && <p className="rounded-2xl border bg-background p-4 text-center">{t?.empty}</p>}
      {tables.map((row) => (
        <TableCard key={row.id} row={row} />
      ))}
    </main>
  )
}

function TableCard({ row, onSaved }: { row: TableRow; onSaved?: () => void }) {
  const dict = useDictionary()
  const t = dict?.admin?.tables
  const { run, pending, errorText } = useAdminAction()
  const [v, setV] = useState({ label: row.label, sortOrder: String(row.sortOrder), active: row.active })
  const [error, setError] = useState<string | null>(null)

  const save = () => {
    setError(null)
    run(
      async () => {
        const res = await saveTable(row.id, v)
        if (!res.success) setError(res.error)
        return res
      },
      { onSuccess: onSaved }
    )
  }

  const regenerate = () => {
    if (!row.id) return
    const id = row.id
    run(() => regenerateTableCode(id), { success: t?.regenerated })
  }

  return (
    <section className="space-y-3 rounded-2xl border bg-background p-4" data-testid="table-card">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`table-label-${row.id ?? "new"}`}>{t?.label}</Label>
          <Input
            id={`table-label-${row.id ?? "new"}`}
            name="label"
            className="w-44"
            maxLength={30}
            placeholder={t?.labelPlaceholder}
            value={v.label}
            onChange={(e) => setV({ ...v, label: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`table-sort-${row.id ?? "new"}`}>{t?.sortOrder}</Label>
          <Input
            id={`table-sort-${row.id ?? "new"}`}
            dir="ltr"
            inputMode="numeric"
            className="w-24"
            value={v.sortOrder}
            onChange={(e) => setV({ ...v, sortOrder: e.target.value })}
          />
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <Switch checked={v.active} onCheckedChange={(active) => setV({ ...v, active })} />
          {t?.active}
        </label>
        {row.code && (
          <span className="h-9 content-center text-sm">
            {t?.code}: <bdi dir="ltr" className="font-mono text-foreground" data-testid="table-code">{row.code}</bdi>
          </span>
        )}
        <div className="ms-auto flex flex-wrap gap-2">
          {row.id && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="rounded-full" disabled={pending} data-testid="table-regenerate">
                  <RefreshCw />
                  {t?.regenerate}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t?.regenerateTitle}</AlertDialogTitle>
                  <AlertDialogDescription>{interpolate(t?.regenerateBody ?? "", { label: row.label })}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{dict?.common?.cancel}</AlertDialogCancel>
                  <AlertDialogAction onClick={regenerate}>{t?.regenerateConfirm}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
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
