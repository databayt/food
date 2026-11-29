"use client"

import { useEffect } from "react"
import { Toaster } from "sonner"

import { I18nProvider } from "../internationalization/provider"
import { BrowserReceipt } from "../printer/browser-receipt"
import { TicketProvider } from "../sell/ticket"
import { PrefsProvider } from "../settings/prefs"
import { SyncProvider } from "../sync/provider"
import { Fullscreen } from "../kiosk/content"
import { Shell } from "./shell"
import { isRTL, type Locale } from "@/lib/locale"

/** Everything the screens share, in the order they depend on each other. */
export function AppProviders({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  // Radix portals render under <body>: language and direction belong on <html>.
  useEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = isRTL(locale) ? "rtl" : "ltr"
  }, [locale])

  return (
    <I18nProvider locale={locale}>
      <PrefsProvider>
        <SyncProvider>
          <TicketProvider>
            <Shell>{children}</Shell>
            <BrowserReceipt />
            <Fullscreen />
            <Toaster position="top-center" richColors dir={isRTL(locale) ? "rtl" : "ltr"} />
          </TicketProvider>
        </SyncProvider>
      </PrefsProvider>
    </I18nProvider>
  )
}
