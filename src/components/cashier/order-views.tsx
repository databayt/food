"use client"

import Link from "next/link"

import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import type { UserRole } from "@/generated/prisma/client"
import { can, type Permission } from "@/lib/permissions"
import { cn } from "@/lib/utils"

const VIEWS = [
  { key: "active", href: "/cashier", permission: "queue.view" },
  { key: "dispatch", href: "/cashier/dispatch", permission: "order.dispatch" },
  { key: "past", href: "/admin/orders", permission: "orders.history" },
] as const satisfies readonly { key: string; href: string; permission: Permission }[]

/** Active, dispatch and past orders. Someone who may open only one sees no tabs. */
export function OrderViews({ lang, role, active }: { lang: Locale; role: UserRole; active: (typeof VIEWS)[number]["key"] }) {
  const dict = useDictionary()
  const views = VIEWS.filter((v) => can(role, v.permission))
  if (views.length < 2) return null
  return (
    <nav aria-label={dict?.cashier?.views?.label ?? "Order views"} className="mb-4 flex gap-1 rounded-xl bg-muted p-1 sm:w-fit">
      {views.map((v) => (
        <Link
          key={v.key}
          href={`/${lang}${v.href}`}
          aria-current={v.key === active ? "page" : undefined}
          className={cn(
            "flex min-h-10 min-w-0 flex-1 items-center justify-center rounded-lg px-2 text-center text-sm font-semibold leading-tight sm:whitespace-nowrap sm:px-4",
            v.key === active ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
          )}
          data-testid={`orders-view-${v.key}`}
        >
          {dict?.cashier?.views?.[v.key] ?? v.key}
        </Link>
      ))}
    </nav>
  )
}
