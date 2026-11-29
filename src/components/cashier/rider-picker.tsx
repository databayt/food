"use client"

import { useState } from "react"
import { Bike, Loader2, Send } from "lucide-react"
import { toast as sonner } from "sonner"

import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import type { ActionResponse } from "@/lib/action-response"

import { dispatchToRider } from "./actions"
import type { RiderOption } from "./types"

/**
 * "Send to rider": pick one of our riders, one tap sends the job on WhatsApp.
 * If Evolution can't send, the wa.me chat opens with the message prefilled —
 * the same thing the cashier did by hand before.
 */
export function RiderPicker({
  orderId,
  number,
  status,
  riders,
  lang,
  trigger,
  onDone,
}: {
  orderId: string
  number: number
  status: string
  riders: RiderOption[]
  lang: string
  trigger: React.ReactNode
  onDone: () => void
}) {
  const dict = useDictionary()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const errorText = (code: string) => (dict?.errors as Record<string, string> | undefined)?.[code] ?? code

  const pick = async (riderId: string) => {
    setBusy(riderId)
    try {
      const res = (await dispatchToRider(orderId, riderId, status, lang)) as ActionResponse<{ riderName: string; sent: boolean; fallbackUrl: string | null }>
      if (res.success) {
        const { riderName, sent, fallbackUrl } = res.data
        if (sent) toast(interpolate(dict?.cashier?.sentToRider ?? "Sent to {rider}", { rider: riderName }), true)
        else if (fallbackUrl) {
          toast(interpolate(dict?.cashier?.openChat ?? "WhatsApp isn't linked: send the message to {rider} yourself.", { rider: riderName }), true)
          window.open(fallbackUrl, "_blank", "noopener,noreferrer")
        }
        setOpen(false)
      } else {
        toast(errorText(res.error), false)
      }
    } catch {
      toast(errorText("NETWORK"), false)
    } finally {
      setBusy(null)
      onDone()
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{interpolate(dict?.cashier?.pickRider ?? "Who takes order #{number}?", { number })}</DialogTitle>
          <DialogDescription>{dict?.cashier?.pickRiderHint}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {riders.map((r) => (
            <Button
              key={r.id}
              variant="outline"
              className="h-12 justify-start gap-3 rounded-xl text-base"
              disabled={busy !== null}
              onClick={() => pick(r.id)}
              data-testid="rider-option"
            >
              {busy === r.id ? <Loader2 className="animate-spin" /> : <Bike />}
              {r.name}
              <Send className="ms-auto size-4 opacity-60" />
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function toast(message: string, success: boolean) {
  if (success) sonner.success(message)
  else sonner.error(message)
}
