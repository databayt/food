import { notFound } from "next/navigation"

import { ReportsContent } from "@/components/admin/reports/content"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"
import { parsePeriod } from "@/lib/sales/period"
import { getReport, parseReportFilters } from "@/lib/sales/queries"

export default async function ReportsPage({ params, searchParams }: PageProps<"/[lang]/admin/reports">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("reports.view"))
  const sp = await searchParams
  const period = parsePeriod(sp)
  const filters = parseReportFilters(sp)
  const [dict, report] = await Promise.all([getDictionary(lang), getReport(period, filters, lang)])
  return <ReportsContent lang={lang} dict={dict} period={period} filters={filters} report={report} />
}
