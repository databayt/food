import type { Locale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { InstallSheet } from "@/components/pwa/install-sheet"
import { ReportIssue } from "@/components/report-issue/report-issue"
import { getRestaurant } from "@/components/restaurant/queries"
import { SiteHeader } from "@/components/template/site-header"

import { WhatsAppFallback } from "../whatsapp-fallback"
import { MenuBanner } from "./banner"
import { CartBar } from "./cart-bar"
import { MenuBoard } from "./menu-board"
import { getMenu } from "./queries"
import { RecentOrders } from "./recent-orders"
import { TableChip, TableSync } from "./table-chip"

/** /[lang]/order — the QR landing: SCAN → CHOOSE → ORDER. */
export async function OrderMenuContent({
  lang,
  table = null,
  tableInvalid = false,
}: {
  lang: Locale
  /** The active table the QR (`?t=`) resolved to, if any. */
  table?: { code: string; label: string } | null
  /** `?t=` was given but names no active table. */
  tableInvalid?: boolean
}) {
  const [dict, restaurant, menu] = await Promise.all([getDictionary(lang), getRestaurant(), getMenu(lang)])
  const canOrder = restaurant.isOpen

  return (
    <div className="min-h-dvh bg-muted">
      <SiteHeader lang={lang} logoUrl={restaurant.logoUrl} />
      <main id="main-content" className="pb-32">
        <TableSync table={table} invalid={tableInvalid} />
        <div className="mx-auto flex max-w-5xl justify-center px-4 pt-3 empty:hidden">
          <TableChip />
        </div>
        <MenuBanner dict={dict} isOpen={restaurant.isOpen} whatsappNumber={restaurant.whatsappNumber} />
        <RecentOrders lang={lang} menu={menu} canOrder={canOrder} />
        <MenuBoard menu={menu} canOrder={canOrder} />
        <footer className="mx-auto max-w-5xl border-t px-4 py-8">
          <WhatsAppFallback
            whatsappNumber={restaurant.whatsappNumber}
            phone={restaurant.phone}
            label={dict.common.orderOnWhatsApp}
            hint={dict.common.whatsAppFallback}
            callLabel={dict.common.call}
          />
          <p className="mt-6 text-center text-xs">{dict.common.tagline}</p>
          <p className="mt-2 text-center">
            <ReportIssue />
          </p>
        </footer>
      </main>
      <CartBar lang={lang} menu={menu} />
      <InstallSheet />
    </div>
  )
}
