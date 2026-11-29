"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Bell, Loader2, Printer, RefreshCw, Wallet } from "lucide-react"
import { toast } from "sonner"

import { i18n, localeConfig, type Locale } from "@/lib/locale"
import { cn } from "@/lib/utils"

import { alertTest } from "../alert/actions"
import { useI18n } from "../internationalization/provider"
import { kioskGet, kioskSetAutostart, kioskSetFullscreen, type KioskState } from "../kiosk/actions"
import { pairForget } from "../pair/actions"
import { openDrawer, printersList, printTest } from "../printer/actions"
import { outboxListDead, outboxRetry, settingGetRaw, settingSetRaw, type OutboxRow } from "../store/actions"
import { useSync } from "../sync/provider"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import { Switch } from "../ui/switch"
import { UpdateSection } from "../update/content"
import { targetOf, usePrefs, type PrintMode } from "./prefs"

const MODES: PrintMode[] = ["browser", "lan", "system", "off"]

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border bg-background p-5">
      <h2 className="text-base font-bold">{title}</h2>
      {children}
    </section>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

/** Device, language, printer, alerts, kiosk, sync and updates. */
export function SettingsContent() {
  const { t, locale } = useI18n()
  const router = useRouter()
  const { pair, status, refreshPair } = useSync()
  const { prefs, update } = usePrefs()
  const [printers, setPrinters] = useState<string[]>([])
  const [kiosk, setKiosk] = useState<KioskState | null>(null)
  const [dead, setDead] = useState<OutboxRow[]>([])
  const [deviceSeq, setDeviceSeq] = useState("1")
  const [busy, setBusy] = useState<string | null>(null)

  const loadPrinters = useCallback(() => void printersList().then(setPrinters).catch(() => setPrinters([])), [])
  useEffect(() => {
    loadPrinters()
    void kioskGet().then(setKiosk).catch(() => {})
    void settingGetRaw("device_seq").then((v) => v && setDeviceSeq(v))
  }, [loadPrinters])
  useEffect(() => {
    void outboxListDead().then(setDead).catch(() => {})
  }, [status?.dead])

  const target = targetOf(prefs)
  const guard = async (key: string, run: () => Promise<unknown>, ok?: string) => {
    setBusy(key)
    try {
      await run()
      if (ok) toast.success(ok)
    } catch (e) {
      toast.error(typeof e === "string" ? e : e instanceof Error ? e.message : t("errors.GENERIC"))
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <Section title={t("desk.settings.device")}>
        <Row label={pair?.deviceName ?? "—"} hint={`${pair?.restaurant ?? ""} · ${pair?.server ?? ""}`}>
          <Button
            variant="outline"
            className="rounded-xl text-destructive"
            onClick={() => {
              if (!window.confirm(t("desk.settings.unpairConfirm"))) return
              void guard("unpair", async () => {
                await pairForget()
                await refreshPair()
                router.replace(`/${locale}/pair/`)
              })
            }}
            data-testid="unpair"
          >
            {t("desk.settings.unpair")}
          </Button>
        </Row>
        <Row label={t("desk.settings.deviceNumber")} hint={t("desk.settings.deviceNumberHint")}>
          <Input
            value={deviceSeq}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, 3)
              setDeviceSeq(v)
              if (Number(v) > 0) void settingSetRaw("device_seq", String(Number(v))).catch(() => {})
            }}
            inputMode="numeric"
            dir="ltr"
            className="h-10 w-20 text-center"
            aria-label={t("desk.settings.deviceNumber")}
          />
        </Row>
      </Section>

      <Section title={t("desk.settings.language")}>
        <div className="flex gap-2" role="radiogroup">
          {i18n.locales.map((l: Locale) => (
            <Button key={l} variant={l === locale ? "default" : "outline"} className="h-11 rounded-xl" role="radio" aria-checked={l === locale} onClick={() => router.replace(`/${l}/settings/`)} data-testid={`lang-${l}`}>
              {localeConfig[l].nativeName}
            </Button>
          ))}
        </div>
      </Section>

      <Section title={t("desk.settings.printer")}>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1" role="radiogroup" data-testid="print-mode">
          {MODES.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={prefs.printMode === m} onClick={() => update({ printMode: m })} className={cn("h-10 rounded-lg text-sm font-semibold", prefs.printMode === m ? "bg-background shadow-xs" : "text-muted-foreground")} data-testid={`print-mode-${m}`}>
              {t(`desk.settings.mode.${m}`)}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t(`desk.settings.modeHint.${prefs.printMode}`)}</p>

        {prefs.printMode === "lan" && (
          <div className="grid grid-cols-[1fr_96px] gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="host">{t("desk.settings.host")}</Label>
              <Input id="host" dir="ltr" value={prefs.host} onChange={(e) => update({ host: e.target.value.trim() })} placeholder="192.168.1.50" className="h-10" autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="port">{t("desk.settings.port")}</Label>
              <Input id="port" dir="ltr" inputMode="numeric" value={prefs.port} onChange={(e) => update({ port: Number(e.target.value.replace(/\D/g, "").slice(0, 5)) || 9100 })} className="h-10" />
            </div>
          </div>
        )}
        {prefs.printMode === "system" && (
          <div className="space-y-1.5">
            <Label htmlFor="printer">{t("desk.settings.systemPrinter")}</Label>
            <div className="flex gap-2">
              <select id="printer" value={prefs.printer} onChange={(e) => update({ printer: e.target.value })} className="h-10 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm" data-testid="printer-select">
                <option value="">{t("desk.settings.choosePrinter")}</option>
                {printers.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <Button variant="outline" size="icon" className="size-10" onClick={loadPrinters} aria-label={t("desk.settings.refresh")}>
                <RefreshCw />
              </Button>
            </div>
          </div>
        )}
        {(prefs.printMode === "lan" || prefs.printMode === "system") && (
          <Row label={t("desk.settings.columns")} hint={t("desk.settings.columnsHint")}>
            <Input value={prefs.columns} onChange={(e) => update({ columns: Math.min(Math.max(Number(e.target.value.replace(/\D/g, "").slice(0, 2)) || 48, 24), 64) })} inputMode="numeric" dir="ltr" className="h-10 w-20 text-center" aria-label={t("desk.settings.columns")} />
          </Row>
        )}
        <Row label={t("desk.settings.autoPrint")} hint={t("desk.settings.autoPrintHint")}>
          <Switch checked={prefs.autoPrint} onCheckedChange={(autoPrint) => update({ autoPrint })} aria-label={t("desk.settings.autoPrint")} data-testid="auto-print" />
        </Row>
        <Row label={t("desk.settings.drawer")} hint={t("desk.settings.drawerHint")}>
          <Switch checked={prefs.drawer} onCheckedChange={(drawer) => update({ drawer })} disabled={!target} aria-label={t("desk.settings.drawer")} data-testid="drawer-toggle" />
        </Row>
        <div className="flex gap-2">
          <Button variant="outline" className="h-10 rounded-xl" disabled={!target || busy !== null} onClick={() => target && void guard("test", () => printTest(target), t("desk.settings.testSent"))} data-testid="print-test">
            {busy === "test" ? <Loader2 className="animate-spin" /> : <Printer />}
            {t("desk.settings.printTest")}
          </Button>
          <Button variant="outline" className="h-10 rounded-xl" disabled={!target || busy !== null} onClick={() => target && void guard("drawer", () => openDrawer(target))} data-testid="drawer-test">
            <Wallet />
            {t("desk.sell.openDrawer")}
          </Button>
        </div>
      </Section>

      <Section title={t("desk.settings.alerts")}>
        <Row label={t("desk.settings.mute")} hint={t("desk.settings.muteHint")}>
          <Switch checked={prefs.muted} onCheckedChange={(muted) => update({ muted })} aria-label={t("desk.settings.mute")} data-testid="mute-toggle" />
        </Row>
        <Button variant="outline" className="h-10 rounded-xl" onClick={() => void guard("chime", alertTest)} data-testid="alert-test">
          <Bell />
          {t("desk.settings.testAlert")}
        </Button>
      </Section>

      <Section title={t("desk.settings.kiosk")}>
        <Row label={t("desk.settings.fullscreen")} hint={t("desk.settings.fullscreenHint")}>
          <Switch checked={kiosk?.fullscreen ?? false} onCheckedChange={(on) => void kioskSetFullscreen(on).then(setKiosk).catch(() => {})} disabled={!kiosk} aria-label={t("desk.settings.fullscreen")} data-testid="fullscreen-toggle" />
        </Row>
        <Row label={t("desk.settings.autostart")} hint={t("desk.settings.autostartHint")}>
          <Switch checked={kiosk?.autostart ?? false} onCheckedChange={(on) => void guard("autostart", () => kioskSetAutostart(on).then(setKiosk))} disabled={!kiosk} aria-label={t("desk.settings.autostart")} data-testid="autostart-toggle" />
        </Row>
      </Section>

      <Section title={t("desk.settings.sync")}>
        <Row label={t("desk.settings.waiting", { count: status?.pending ?? 0 })} hint={status?.online ? t("desk.settings.online") : t("desk.settings.offline")}>
          <span className={cn("size-3 rounded-full", status?.online ? "bg-emerald-500" : "bg-destructive")} />
        </Row>
        {dead.length > 0 && (
          <div className="space-y-2" data-testid="dead-tickets">
            <p className="text-sm font-semibold text-destructive">{t("desk.settings.deadTitle", { count: dead.length })}</p>
            <ul className="divide-y rounded-xl border">
              {dead.map((r) => (
                <li key={r.idempotencyKey} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span>
                    <span className="font-semibold" dir="ltr">
                      {r.offlineTicket ?? r.idempotencyKey.slice(0, 8)}
                    </span>{" "}
                    <span className="text-muted-foreground" dir="ltr">
                      {r.lastError}
                    </span>
                  </span>
                  <Button size="sm" variant="outline" onClick={() => void outboxRetry(r.idempotencyKey).then(() => outboxListDead().then(setDead))}>
                    {t("desk.settings.retry")}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section title={t("desk.settings.updates")}>
        <UpdateSection />
      </Section>
    </main>
  )
}
