import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { DispatchContent } from "@/components/cashier/dispatch"
import { getCashierQueue } from "@/components/cashier/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { listActiveRiders } from "@/lib/riders/dispatch"
import { ROUTE_ROLES } from "@/routes"

export async function generateMetadata({ params }: PageProps<"/[lang]/cashier/dispatch">): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return { title: (await getDictionary(lang)).cashier.dispatchView.title }
}

export default async function DispatchPage({ params }: PageProps<"/[lang]/cashier/dispatch">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const session = await requireRole(lang, ROUTE_ROLES.dispatch)
  const [orders, riders] = await Promise.all([getCashierQueue(lang, { fulfillment: "DELIVERY" }), listActiveRiders()])
  return <DispatchContent lang={lang} initial={orders} riders={riders} role={session.user.role} />
}
