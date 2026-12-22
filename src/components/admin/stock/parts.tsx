"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import type { Alert } from "@/lib/stock/rules"
import { cn } from "@/lib/utils"

export const SELECT = "h-9 w-full min-w-0 rounded-md border bg-background px-3 text-sm"
export const CARD = "space-y-3 rounded-2xl border bg-background p-4"

export function StockHeader({ lang, title, hint, children }: { lang: Locale; title?: string; hint?: string; children?: React.ReactNode }) {
  const dict = useDictionary()
  const t = dict?.admin?.stock
  const pathname = usePathname() ?? ""
  const base = `/${lang}/admin/stock`
  const tabs = [
    { href: base, label: t?.tabs?.items },
    { href: `${base}/receive`, label: t?.tabs?.receive },
    { href: `${base}/history`, label: t?.tabs?.history },
    { href: `${base}/suppliers`, label: t?.tabs?.suppliers },
  ]
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{title ?? t?.title}</h1>
          {hint && <p className="text-sm">{hint}</p>}
        </div>
        {children}
      </div>
      <nav aria-label={t?.title} className="flex flex-wrap gap-2">
        {tabs.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? "page" : undefined}
            className={cn("rounded-full border px-4 py-2 text-sm font-medium", pathname === href ? "bg-foreground text-background" : "bg-background")}
          >
            {label}
          </Link>
        ))}
      </nav>
    </>
  )
}

const URGENT: Alert[] = ["OUT", "EXPIRED"]
export function Alerts({ alerts }: { alerts: Alert[] }) {
  const dict = useDictionary()
  return alerts.map((a) => (
    <span key={a} data-alert={a} className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium", URGENT.includes(a) ? "bg-destructive/10 text-destructive" : "bg-amber-100 text-amber-900")}>
      {dict?.enums?.stockAlert?.[a] ?? a}
    </span>
  ))
}
