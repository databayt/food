"use client"

import { useState, useTransition } from "react"
import { Check, Clock, Loader2 } from "lucide-react"

import { useDictionary } from "@/components/internationalization/use-dictionary"
import type { TrackedOrder } from "@/components/track/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

import { claimPayment } from "./actions"

/**
 * Paid to the merchant code: nothing tells us, so the guest does. Staff look
 * for the money and answer; this shows that they were told, and what they found.
 */
export function PaymentClaim({ token, claim, onChanged }: { token: string; claim: NonNullable<TrackedOrder["payment"]>["claim"]; onChanged: () => void }) {
  const dict = useDictionary()
  const t = dict?.track?.claim
  const [reference, setReference] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (claim && !claim.denied) {
    return (
      <p className="mt-4 flex items-start gap-2 rounded-xl bg-background p-3 text-sm font-medium text-foreground" role="status" data-testid="claim-waiting">
        <Clock className="mt-0.5 size-4 shrink-0" />
        {t?.waiting ?? "Thank you. The restaurant is checking your payment."}
      </p>
    )
  }

  const send = () =>
    start(async () => {
      setError(null)
      try {
        const res = await claimPayment({ token, reference: reference.trim() || undefined })
        if (!res.success) setError(res.error)
      } catch {
        setError("NETWORK")
      }
      onChanged()
    })

  return (
    <div className="mt-4 space-y-2 border-t border-amber-300 pt-4">
      {claim?.denied && (
        <p className="text-sm font-medium text-destructive" role="alert" data-testid="claim-denied">
          {t?.denied ?? "The restaurant could not find this payment. Check the transaction ID and send it again, or call them."}
        </p>
      )}
      <Input
        value={reference}
        onChange={(e) => setReference(e.target.value)}
        maxLength={60}
        dir="ltr"
        autoComplete="off"
        className="h-12 bg-background text-base"
        placeholder={t?.reference ?? "MoMo transaction ID (optional)"}
        aria-label={t?.reference ?? "MoMo transaction ID (optional)"}
        data-testid="claim-reference"
      />
      <Button type="button" className="h-12 w-full rounded-full text-base" onClick={send} disabled={pending} data-testid="claim-paid">
        {pending ? <Loader2 className="animate-spin" /> : <Check />}
        {t?.paid ?? "I have paid"}
      </Button>
      <p className="text-sm text-amber-900">{t?.hint ?? "The ID is in the SMS from MTN. It helps us find your payment."}</p>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {(dict?.errors as Record<string, string> | undefined)?.[error] ?? error}
        </p>
      )}
    </div>
  )
}
