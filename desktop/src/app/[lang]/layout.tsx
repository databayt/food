import { notFound } from "next/navigation"

import { AppProviders } from "@/components/shell/app"
import { i18n, isLocale } from "@/lib/locale"

export const dynamicParams = false

export function generateStaticParams() {
  return i18n.locales.map((lang) => ({ lang }))
}

export default async function LangLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  return <AppProviders locale={lang}>{children}</AppProviders>
}
