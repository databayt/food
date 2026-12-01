"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Link2 } from "lucide-react"

import { errorMessage } from "@/lib/tauri"

import { useI18n } from "../internationalization/provider"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import { useSync } from "../sync/provider"
import { pairDevice } from "./actions"

const DEFAULT_SERVER = "https://charles.food.databayt.org"

/** First run: the server, the 6-digit code from Admin → Devices, and a name for this till. */
export function PairContent() {
  const { t, has, locale } = useI18n()
  const { refreshPair, status, pair } = useSync()
  const router = useRouter()
  const [server, setServer] = useState(pair?.server ?? DEFAULT_SERVER)
  const [code, setCode] = useState("")
  const [name, setName] = useState(pair?.deviceName ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ready = code.length === 6 && name.trim().length > 0 && server.trim().length > 0 && !busy

  // The server answers with its own codes (PAIRING_CODE_INVALID, RATE_LIMITED…); the rest are Rust sentences.
  const explain = (raw: string) => {
    if (!/^[A-Z_]+$/.test(raw)) return raw
    if (has(`desk.pair.errors.${raw}`)) return t(`desk.pair.errors.${raw}`)
    return has(`errors.${raw}`) ? t(`errors.${raw}`) : raw
  }

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await pairDevice(server, code, name)
      await refreshPair()
      router.replace(`/${locale}/sell/`)
    } catch (e) {
      setError(explain(errorMessage(e)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6 py-10">
      <div className="space-y-1 text-center">
        <p className="text-3xl font-extrabold text-primary">Charles POS</p>
        <h1 className="text-xl font-bold">{t("desk.pair.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("desk.pair.hint")}</p>
      </div>

      {status?.unauthorized && (
        <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
          {t("desk.banner.unauthorized")}
        </p>
      )}

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) void submit()
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="server">{t("desk.pair.server")}</Label>
          <Input id="server" dir="ltr" value={server} onChange={(e) => setServer(e.target.value)} className="h-11" autoComplete="off" spellCheck={false} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="code">{t("desk.pair.code")}</Label>
          <Input
            id="code"
            dir="ltr"
            inputMode="numeric"
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className="h-14 text-center text-3xl font-bold tracking-[0.5em] tabular-nums"
            placeholder="000000"
            autoComplete="off"
            data-testid="pair-code"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="device">{t("desk.pair.name")}</Label>
          <Input id="device" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="h-11" placeholder={t("desk.pair.namePlaceholder")} />
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive" data-testid="pair-error">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="h-12 w-full rounded-xl text-base" disabled={!ready} data-testid="pair-submit">
          {busy ? <Loader2 className="animate-spin" /> : <Link2 />}
          {busy ? t("desk.pair.pairing") : t("desk.pair.submit")}
        </Button>
      </form>
    </main>
  )
}
