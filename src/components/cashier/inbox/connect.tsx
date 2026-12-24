"use client"

import { useEffect, useState } from "react"
import { Loader2, QrCode } from "lucide-react"

import { whatsappQr } from "@/components/admin/settings/actions"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

/** WhatsApp retires a QR in under a minute; ask again before it does. */
const REFRESH_MS = 20_000

/** Link the restaurant's WhatsApp by QR. The inbox poll sees the link and takes this away. */
export function ConnectWhatsApp() {
  const t = useDictionary()?.cashier?.inbox?.connect
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="shrink-0 rounded-full px-4" data-testid="whatsapp-connect">
          <QrCode />
          {t?.button}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t?.title}</DialogTitle>
          <DialogDescription>{t?.note}</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-1 ps-5 text-sm">
          <li>{t?.step1}</li>
          <li>{t?.step2}</li>
          <li>{t?.step3}</li>
        </ol>
        {open && <Qr />}
      </DialogContent>
    </Dialog>
  )
}

function Qr() {
  const dict = useDictionary()
  const t = dict?.cashier?.inbox?.connect
  const [qr, setQr] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let gone = false
    const load = async () => {
      const res = await whatsappQr().catch(() => null)
      if (gone) return
      // An old code can't be scanned, so never leave one up.
      setQr(res?.success ? res.data.qr : null)
      setError(!res ? "NETWORK" : res.success ? null : res.error)
    }
    void load()
    const id = window.setInterval(load, REFRESH_MS)
    return () => {
      gone = true
      window.clearInterval(id)
    }
  }, [])

  return (
    <div className="grid min-h-64 place-items-center">
      {qr ? (
        // White even in dark mode: phones need the contrast.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={qr} alt={t?.title ?? ""} width={256} height={256} className="rounded-xl bg-white p-2" data-testid="whatsapp-qr" />
      ) : error ? (
        <p className="text-center text-sm text-destructive" role="alert">
          {(dict?.errors as Record<string, string> | undefined)?.[error] ?? error}
        </p>
      ) : (
        <Loader2 className="size-6 animate-spin" />
      )}
    </div>
  )
}
