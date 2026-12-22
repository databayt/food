import { notFound } from "next/navigation"

import { AuditContent } from "@/components/admin/audit/content"
import { getAuditLog, parseAuditFilters } from "@/components/admin/audit/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function AuditPage({ params, searchParams }: PageProps<"/[lang]/admin/audit">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("audit.view"))
  const filters = parseAuditFilters(await searchParams)
  const [dict, log] = await Promise.all([getDictionary(lang), getAuditLog(filters)])
  return <AuditContent lang={lang} dict={dict} {...log} {...filters} />
}
