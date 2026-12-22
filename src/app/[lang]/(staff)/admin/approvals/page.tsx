import { notFound } from "next/navigation"

import { ApprovalsContent } from "@/components/admin/approvals/content"
import { getApprovals } from "@/components/admin/approvals/queries"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function ApprovalsPage({ params }: PageProps<"/[lang]/admin/approvals">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("order.cancel.approve"))
  return <ApprovalsContent lang={lang} {...await getApprovals()} />
}
