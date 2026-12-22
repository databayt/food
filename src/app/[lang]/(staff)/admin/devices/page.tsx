import { notFound } from "next/navigation"

import { DevicesContent } from "@/components/admin/devices/content"
import { listDevices } from "@/components/admin/devices/queries"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function DevicesPage({ params }: PageProps<"/[lang]/admin/devices">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("devices.manage"))
  return <DevicesContent lang={lang} devices={await listDevices()} />
}
