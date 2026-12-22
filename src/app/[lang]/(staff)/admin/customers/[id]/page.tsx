import { notFound } from "next/navigation"

import { CustomerDetail } from "@/components/admin/customers/detail"
import { getCustomerProfile } from "@/components/customers/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function CustomerPage({ params }: PageProps<"/[lang]/admin/customers/[id]">) {
  const { lang, id } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("customers.view"))
  const [dict, customer] = await Promise.all([getDictionary(lang), getCustomerProfile(id, lang)])
  if (!customer) notFound()
  return <CustomerDetail lang={lang} dict={dict} customer={customer} />
}
