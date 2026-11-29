"use client"

import { useEffect, useState } from "react"
import { Download, Loader2, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import { inTauri } from "@/lib/tauri"

import { useI18n } from "../internationalization/provider"
import { Button } from "../ui/button"
import { updateCheck, updateInstall, type UpdateInfo } from "./actions"

const EVERY_MS = 24 * 60 * 60 * 1000

/** Checks for a newer version at launch and daily; installs only when the cashier confirms (then the app restarts). */
export function UpdateSection() {
  const { t } = useI18n()
  const [version, setVersion] = useState("")
  const [found, setFound] = useState<UpdateInfo | null>(null)
  const [busy, setBusy] = useState<"check" | "install" | null>(null)

  const check = async (manual: boolean) => {
    if (!inTauri()) return
    setBusy("check")
    try {
      const u = await updateCheck()
      setFound(u)
      if (manual) toast(u ? t("desk.update.available", { version: u.version }) : t("desk.update.current"))
    } catch (e) {
      if (manual) toast.error(t("desk.update.failed", { error: typeof e === "string" ? e : "" }))
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    if (!inTauri()) return
    void import("@tauri-apps/api/app").then((m) => m.getVersion()).then(setVersion).catch(() => {})
    void check(false)
    const id = window.setInterval(() => void check(false), EVERY_MS)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground" dir="ltr">
        Charles POS {version}
      </p>
      {found && (
        <div className="rounded-xl border border-primary/40 bg-primary/5 p-3">
          <p className="font-semibold">{t("desk.update.available", { version: found.version })}</p>
          {found.notes && <p className="mt-1 text-sm text-muted-foreground">{found.notes}</p>}
          <Button
            className="mt-3 h-11 rounded-xl"
            disabled={busy !== null}
            onClick={async () => {
              setBusy("install")
              try {
                await updateInstall()
              } catch (e) {
                toast.error(t("desk.update.failed", { error: typeof e === "string" ? e : "" }))
                setBusy(null)
              }
            }}
            data-testid="update-install"
          >
            {busy === "install" ? <Loader2 className="animate-spin" /> : <Download />}
            {t("desk.update.install")}
          </Button>
        </div>
      )}
      <Button variant="outline" className="h-10 rounded-xl" disabled={busy !== null} onClick={() => void check(true)} data-testid="update-check">
        {busy === "check" ? <Loader2 className="animate-spin" /> : <RefreshCw />}
        {t("desk.update.check")}
      </Button>
    </div>
  )
}
