import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { NotificationsContent } from "@/components/admin/notifications/content"
import { getNotifications } from "@/components/admin/notifications/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { topicsFor } from "@/lib/notifications/topics"
import { can } from "@/lib/permissions"
import { ROUTE_ROLES } from "@/routes"

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/notifications">): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return { title: (await getDictionary(lang)).notifications.title }
}

export default async function NotificationsRoute({ params, searchParams }: PageProps<"/[lang]/admin/notifications">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const { user } = await requireRole(lang, ROUTE_ROLES.admin)
  const sp = await searchParams
  const topic = topicsFor(user.role).find((t) => t === sp.topic) ?? ""
  const page = Math.min(1000, Math.max(1, Math.floor(Number(sp.page)) || 1))
  const [dict, data] = await Promise.all([getDictionary(lang), getNotifications(user, topic, page)])
  return <NotificationsContent lang={lang} dict={dict} data={data} topic={topic} page={page} canSetHour={can(user.role, "settings.manage")} />
}
