"use client"

import { useState } from "react"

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
import type { ActionResponse } from "@/lib/action-response"

import { decideCancel, requestCancel, transitionOrder } from "./actions"
import type { CashierOrder } from "./types"

type Run = (action: () => Promise<ActionResponse<unknown>>, success?: string) => void

/** Cancel now (an approver, order still open) or ask for it (everyone else, and any completed order). */
export function CancelDialog({ order, direct, pending, run }: { order: CashierOrder; direct: boolean; pending: boolean; run: Run }) {
  const dict = useDictionary()
  const t = dict?.cashier
  const [reason, setReason] = useState("")
  const label = direct ? (t?.cancel ?? "Cancel order") : (t?.requestCancel ?? "Request cancellation")

  const submit = () =>
    direct
      ? run(() => transitionOrder({ orderId: order.id, from: order.status, to: "CANCELLED", reason }))
      : run(() => requestCancel({ orderId: order.id, reason }), t?.cancelRequested)

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" className="ms-auto rounded-full text-destructive" disabled={pending} data-testid="cancel-order">
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{interpolate(t?.cancelTitle ?? "Cancel order #{number}?", { number: order.number })}</AlertDialogTitle>
          <AlertDialogDescription>{direct ? t?.cancelBody : t?.requestCancelBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          aria-label={t?.cancelReason ?? "Reason"}
          placeholder={t?.cancelReason ?? "Reason"}
          data-testid="cancel-reason"
        />
        <AlertDialogFooter>
          <AlertDialogCancel>{t?.keepOrder ?? "Keep order"}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            disabled={reason.trim().length < 3}
            onClick={submit}
            data-testid="confirm-cancel"
          >
            {label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The open request on an order: everyone sees it, an approver answers it. */
export function CancelRequestPanel({
  request,
  paid,
  canDecide,
  pending,
  run,
}: {
  request: { id: string; reason: string; by: string }
  paid: boolean
  canDecide: boolean
  pending: boolean
  run: Run
}) {
  const dict = useDictionary()
  const t = dict?.cashier
  const [refunded, setRefunded] = useState(false)
  const decide = (approve: boolean) =>
    run(() => decideCancel({ requestId: request.id, approve, refunded: approve && refunded }), approve ? t?.cancelApproved : t?.cancelRejected)

  return (
    <div className="mt-3 space-y-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="cancel-request">
      <p className="font-semibold">{t?.cancelWaiting ?? "Waiting for approval to cancel"}</p>
      <p>
        <bdi>{request.by}</bdi>: <bdi>{request.reason}</bdi>
      </p>
      {canDecide && (
        <>
          {paid && (
            <label className="flex min-h-9 items-center gap-2">
              <input type="checkbox" className="size-4" checked={refunded} onChange={(e) => setRefunded(e.target.checked)} data-testid="cancel-refunded" />
              {t?.moneyReturned ?? "The money was returned to the customer"}
            </label>
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" className="h-10 rounded-full px-5" disabled={pending} onClick={() => decide(true)} data-testid="approve-cancel">
              {t?.approveCancel ?? "Approve"}
            </Button>
            <Button size="sm" variant="outline" className="h-10 rounded-full px-5" disabled={pending} onClick={() => decide(false)} data-testid="reject-cancel">
              {t?.rejectCancel ?? "Reject"}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
