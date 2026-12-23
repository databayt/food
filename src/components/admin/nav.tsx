"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import type { UserRole } from "@/generated/prisma/client"
import { can, type Permission } from "@/lib/permissions"
import { cn } from "@/lib/utils"

const ITEMS: { key: string; permission: Permission }[] = [
  { key: "notifications", permission: "admin.view" },
  { key: "reports", permission: "reports.view" },
  { key: "orders", permission: "orders.history" },
  { key: "customers", permission: "customers.view" },
  { key: "approvals", permission: "order.cancel.approve" },
  { key: "shifts", permission: "shift.approve" },
  { key: "stock", permission: "inventory.manage" },
  { key: "menu", permission: "menu.manage" },
  { key: "categories", permission: "menu.manage" },
  { key: "modifiers", permission: "menu.manage" },
  { key: "settings", permission: "settings.manage" },
  { key: "staff", permission: "staff.manage" },
  { key: "tables", permission: "tables.manage" },
  { key: "riders", permission: "riders.manage" },
  { key: "devices", permission: "devices.manage" },
  { key: "qr", permission: "tables.manage" },
  { key: "audit", permission: "audit.view" },
]

/** Admin sub-navigation: start-side list on desktop, scrolling chips on phones. */
export function AdminNav({ lang, role, stockWarnings }: { lang: Locale; role: UserRole; stockWarnings: number }) {
  const dict = useDictionary()
  const pathname = usePathname() ?? ""
  return (
    <nav aria-label={dict?.admin?.title ?? "Admin"} className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
      <ul className="flex gap-2 md:flex-col md:gap-1">
        {ITEMS.filter((i) => can(role, i.permission)).map(({ key }) => {
          const href = `/${lang}/admin/${key}`
          const active = pathname.startsWith(href)
          return (
            <li key={key} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "block rounded-full px-4 py-2 text-sm font-medium md:rounded-lg",
                  active ? "bg-foreground text-background" : "bg-background hover:bg-muted md:bg-transparent"
                )}
              >
                {(dict?.admin?.nav as Record<string, string> | undefined)?.[key] ?? key}
                {key === "stock" && stockWarnings > 0 && (
                  <span className="ms-2 rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white" data-testid="stock-warnings">
                    {stockWarnings}
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
