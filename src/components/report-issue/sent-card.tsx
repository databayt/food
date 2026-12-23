"use client"

import { useEffect } from "react"
import { Check } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

/** "Report sent", as in hogwarts and bizra: no button, gone after a moment, on a tap or on Escape. */
export function SentCard({ open, onOpenChange, title, body }: { open: boolean; onOpenChange: (open: boolean) => void; title?: string; body?: string }) {
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => onOpenChange(false), 2_500)
    return () => window.clearTimeout(timer)
  }, [open, onOpenChange])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50" />
        <DialogPrimitive.Content
          // The link can sit in the footer: giving focus back would scroll the page.
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 m-auto flex h-fit w-64 max-w-[calc(100%-2rem)] flex-col items-center rounded-3xl border bg-background px-6 py-10 text-center shadow-lg outline-none duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
          data-testid="report-sent"
        >
          <span className="grid size-14 place-items-center rounded-full bg-foreground text-background">
            <Check className="size-7" aria-hidden />
          </span>
          <DialogPrimitive.Title className="mt-6 text-xl font-bold">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-2 text-base">{body}</DialogPrimitive.Description>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
