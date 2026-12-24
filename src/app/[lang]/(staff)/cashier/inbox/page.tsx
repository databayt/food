import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { InboxContent } from "@/components/cashier/inbox/content"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { can } from "@/lib/permissions"
import { listInbox } from "@/lib/whatsapp/inbox"
import { ROUTE_ROLES } from "@/routes"

export const dynamic = "force-dynamic"

export async function generateMetadata({ params }: PageProps<"/[lang]/cashier/inbox">): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return { title: (await getDictionary(lang)).cashier.inbox.title }
}

export default async function InboxPage({ params }: PageProps<"/[lang]/cashier/inbox">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const session = await requireRole(lang, ROUTE_ROLES.inbox)
  return <InboxContent lang={lang} initial={await listInbox()} canConnect={can(session.user.role, "settings.manage")} />
}
