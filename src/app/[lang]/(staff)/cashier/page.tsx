import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { CashierContent } from "@/components/cashier/content"
import { getCashierQueue } from "@/components/cashier/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { can } from "@/lib/permissions"
import { listActiveRiders } from "@/lib/riders/dispatch"
import { ROUTE_ROLES } from "@/routes"

export async function generateMetadata({ params }: PageProps<"/[lang]/cashier">): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return { title: (await getDictionary(lang)).cashier.title }
}

export default async function CashierPage({ params }: PageProps<"/[lang]/cashier">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const session = await requireRole(lang, ROUTE_ROLES.queue)
  const [orders, riders] = await Promise.all([getCashierQueue(lang, { awaiting: can(session.user.role, "payment.record") }), listActiveRiders()])
  return <CashierContent lang={lang} initial={orders} riders={riders} role={session.user.role} />
}
