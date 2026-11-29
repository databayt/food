"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

import { useI18n } from "../internationalization/provider"
import { useSync } from "../sync/provider"

/** The first screen: paired → the till, not paired → pairing. */
export function Boot() {
  const { pair } = useSync()
  const { locale, t } = useI18n()
  const router = useRouter()
  useEffect(() => {
    if (pair === undefined) return
    router.replace(`/${locale}/${pair ? "sell" : "pair"}/`)
  }, [pair, locale, router])
  return <p className="grid h-dvh place-items-center text-muted-foreground">{t("common.loading")}</p>
}
