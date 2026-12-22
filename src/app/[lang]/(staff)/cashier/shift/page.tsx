import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ShiftContent } from "@/components/cashier/shift/content"
import { getMyShift } from "@/components/cashier/shift/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { ROUTE_ROLES } from "@/routes"

export async function generateMetadata({ params }: PageProps<"/[lang]/cashier/shift">): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return { title: (await getDictionary(lang)).shift.title }
}

export default async function ShiftPage({ params }: PageProps<"/[lang]/cashier/shift">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const session = await requireRole(lang, ROUTE_ROLES.shift)
  return <ShiftContent lang={lang} {...await getMyShift(session.user.id)} />
}
