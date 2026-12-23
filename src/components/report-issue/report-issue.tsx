"use client"

import { useState, useTransition } from "react"
import { usePathname } from "next/navigation"
import { Bug, Check, Loader2, X } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useLocale } from "@/components/internationalization/use-locale"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog"
import { useIsMobile } from "@/hooks/use-mobile"
import { meetsFloor, REPORT_LIMITS } from "@/lib/report-service/schema"
import { cn } from "@/lib/utils"

import { submitReport } from "./actions"
import { SentCard } from "./sent-card"
import { useVisibleFrame } from "./use-visible-frame"

/** Space above the phone sheet, so the page behind still shows. */
const SHEET_TOP_GAP = 40

/**
 * Report an issue, the hogwarts and bizra pattern: one text box, then a "sent" card. On a phone a
 * sheet between ✕ and ✓ that ends at the keyboard; from md a centred card. `icon` is for the staff
 * header, where there is no room for words.
 */
export function ReportIssue({ icon = false, className }: { icon?: boolean; className?: string }) {
  const dict = useDictionary()
  const t = dict?.report
  const { locale, isRTL } = useLocale()
  const pathname = usePathname() ?? "" // never the query string
  const isMobile = useIsMobile()
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(false)
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const frame = useVisibleFrame(open)
  // Said, not cut: a pasted text used to lose its end without a word.
  const length = text.trim().length
  const tooLong = length > REPORT_LIMITS.maxChars
  const message = (code: string) => (dict?.errors as Record<string, string> | undefined)?.[code] ?? dict?.errors?.GENERIC ?? code

  function send(website: string) {
    if (pending || tooLong) return
    if (!meetsFloor(text)) return setError("REPORT_TOO_SHORT")
    setError(null)
    start(async () => {
      const res = await submitReport({
        description: text,
        pageUrl: `${window.location.origin}${pathname}`,
        route: pathname,
        locale: locale as "en" | "rw" | "ar",
        dir: isRTL ? "rtl" : "ltr",
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        userAgent: navigator.userAgent,
        website,
      }).catch(() => ({ success: false as const, error: "NETWORK" }))
      // The words stay in the box when it fails.
      if (!res.success) return setError(res.error)
      setText("")
      setOpen(false)
      setSent(true)
    })
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={icon ? t?.title : undefined}
        title={icon ? t?.title : undefined}
        onClick={() => {
          setError(null)
          setOpen(true)
        }}
        className={cn(icon ? "grid size-9 place-items-center rounded-full hover:bg-muted" : "inline-flex min-h-11 items-center px-2 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground", className)}
        data-testid="report-issue"
      >
        {icon ? <Bug className="size-4" aria-hidden /> : t?.title}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPortal>
          <DialogOverlay />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            // Fitted to what is visible, so the phone keyboard does not cover it.
            style={!frame ? undefined : isMobile ? { top: frame.top + SHEET_TOP_GAP, bottom: "auto", height: frame.height - SHEET_TOP_GAP } : { top: frame.top, height: "fit-content", bottom: "auto", marginTop: Math.max(16, frame.height / 2 - 170) }}
            className={cn(
              "fixed z-50 border bg-background shadow-lg outline-none data-[state=closed]:animate-out data-[state=open]:animate-in",
              isMobile
                ? "inset-x-0 bottom-0 h-[calc(100dvh-2.5rem)] rounded-t-3xl border-x-0 border-b-0 duration-300 data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom"
                : "inset-x-0 mx-auto w-full max-w-md rounded-3xl p-6 duration-200 data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
            )}
            data-testid="report-dialog"
          >
            <form
              noValidate
              className={isMobile ? "flex h-full flex-col" : "grid gap-4"}
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                send(String(new FormData(e.currentTarget).get("website") ?? ""))
              }}
            >
              <div className={cn("flex shrink-0 items-center justify-between", isMobile && "h-16 px-3")}>
                {isMobile && (
                  <DialogClose className="grid size-11 place-items-center rounded-full hover:bg-muted" aria-label={dict?.common?.a11y?.close}>
                    <X className="size-5" aria-hidden />
                  </DialogClose>
                )}
                <DialogTitle className={isMobile ? "text-base sm:text-base" : undefined}>{t?.title}</DialogTitle>
                {isMobile ? (
                  <Button type="submit" variant="black" size="icon" className="size-11 rounded-full px-0" disabled={pending || tooLong || !meetsFloor(text)} aria-label={pending ? t?.sending : t?.send} data-testid="report-send">
                    {pending ? <Loader2 className="animate-spin" /> : <Check />}
                  </Button>
                ) : (
                  <DialogClose className="grid size-9 place-items-center rounded-full hover:bg-muted" aria-label={dict?.common?.a11y?.close}>
                    <X className="size-4" aria-hidden />
                  </DialogClose>
                )}
              </div>
              <textarea
                autoFocus
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  setError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return
                  // On a phone the key itself says Send.
                  if (isMobile ? e.shiftKey : !(e.metaKey || e.ctrlKey)) return
                  e.preventDefault()
                  e.currentTarget.form?.requestSubmit()
                }}
                placeholder={t?.placeholder}
                aria-label={t?.title}
                aria-invalid={error ? true : undefined}
                enterKeyHint={isMobile ? "send" : undefined}
                // 16px or more: iOS zooms the page into a smaller box.
                className={cn("w-full resize-none bg-transparent text-base outline-none placeholder:text-muted-foreground", isMobile ? "min-h-0 flex-1 px-5 pb-4 pt-1" : "h-36 rounded-xl border px-4 py-3 focus-visible:border-foreground")}
                data-testid="report-text"
              />
              <div aria-hidden className="absolute -start-[9999px] size-0 overflow-hidden">
                <input name="website" tabIndex={-1} autoComplete="off" />
              </div>
              {(tooLong || error) && (
                <p role="alert" className={cn("text-sm text-destructive", isMobile && "shrink-0 px-5 pb-[max(1rem,env(safe-area-inset-bottom))]")}>
                  {tooLong ? interpolate(t?.tooLong ?? "Too long: {count} of {max}", { count: length, max: REPORT_LIMITS.maxChars }) : message(error ?? "GENERIC")}
                </p>
              )}
              {!isMobile && (
                <Button type="submit" variant="black" className="h-11 rounded-full" disabled={pending || tooLong} data-testid="report-send">
                  {pending && <Loader2 className="animate-spin" />}
                  {pending ? t?.sending : t?.send}
                </Button>
              )}
            </form>
          </DialogPrimitive.Content>
        </DialogPortal>
      </Dialog>
      <SentCard open={sent} onOpenChange={setSent} title={t?.sentTitle} body={t?.sentBody} />
    </>
  )
}
