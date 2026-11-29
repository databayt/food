"use client"

import { useEffect } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { CloudOff, MessageCircle, Settings, ShoppingBag, UtensilsCrossed, WifiOff } from "lucide-react"

import { cn } from "@/lib/utils"

import { useI18n } from "../internationalization/provider"
import { useSync } from "../sync/provider"
import { bannerFor } from "../sync/pure"

const TABS = [
  { href: "sell", key: "desk.nav.sell", icon: ShoppingBag },
  { href: "queue", key: "desk.nav.queue", icon: UtensilsCrossed },
  { href: "inbox", key: "desk.nav.inbox", icon: MessageCircle },
  { href: "settings", key: "desk.nav.settings", icon: Settings },
] as const

/** Top bar, the persistent offline banner, and the pairing guard around every screen. */
export function Shell({ children }: { children: React.ReactNode }) {
  const { t, locale } = useI18n()
  const { pair, status, queue } = useSync()
  const pathname = usePathname()
  const router = useRouter()
  const onPair = pathname.includes("/pair")
  const banner = bannerFor(status)
  const newCount = queue?.filter((o) => o.status === "NEW").length ?? 0

  // A device that is not paired (or whose token was revoked in Admin → Devices) can only pair.
  useEffect(() => {
    if (onPair || pair === undefined) return
    if (pair === null || status?.unauthorized) router.replace(`/${locale}/pair/`)
  }, [pair, status?.unauthorized, onPair, locale, router])

  if (onPair) return <>{children}</>

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3">
        <span className="me-3 text-lg font-extrabold tracking-tight text-primary">Charles POS</span>
        <nav className="flex gap-1" aria-label="Main">
          {TABS.map(({ href, key, icon: Icon }) => {
            const active = pathname.includes(`/${href}`)
            return (
              <Link
                key={href}
                href={`/${locale}/${href}/`}
                className={cn("relative flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold", active ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted")}
                data-testid={`nav-${href}`}
              >
                <Icon className="size-4" />
                {t(key)}
                {href === "queue" && newCount > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-primary px-1 text-xs text-primary-foreground tabular-nums">{newCount}</span>}
              </Link>
            )
          })}
        </nav>
        <span className="ms-auto flex items-center gap-2 text-xs text-muted-foreground">
          <span className={cn("size-2 rounded-full", banner.kind === "offline" ? "bg-destructive" : "bg-emerald-500")} />
          {pair?.deviceName}
        </span>
      </header>

      <OfflineBanner />

      <div className="min-h-0 flex-1 overflow-y-auto bg-muted/30">{children}</div>
    </div>
  )
}

/** "Offline — cash only, N tickets waiting to sync": there as long as the server does not answer. */
function OfflineBanner() {
  const { t, locale } = useI18n()
  const { status } = useSync()
  const banner = bannerFor(status)
  const dead = status?.dead ?? 0

  return (
    <>
      {banner.kind === "offline" && (
        <div role="status" className="flex shrink-0 items-center gap-2 bg-amber-500 px-4 py-2 text-sm font-bold text-amber-950" data-testid="offline-banner">
          <WifiOff className="size-4" />
          {banner.pending > 0 ? t("desk.banner.offlinePending", { count: banner.pending }) : t("desk.banner.offline")}
        </div>
      )}
      {banner.kind === "syncing" && (
        <div role="status" className="flex shrink-0 items-center gap-2 bg-sky-100 px-4 py-1.5 text-sm font-semibold text-sky-900" data-testid="syncing-banner">
          <CloudOff className="size-4" />
          {t("desk.banner.syncing", { count: banner.pending })}
        </div>
      )}
      {dead > 0 && (
        <Link href={`/${locale}/settings/`} className="flex shrink-0 items-center gap-2 bg-destructive px-4 py-1.5 text-sm font-bold text-white" data-testid="dead-banner">
          {t("desk.banner.dead", { count: dead })}
        </Link>
      )}
    </>
  )
}
