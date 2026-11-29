"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

import { isLocale } from "@/lib/locale"
import { settingGetRaw } from "@/components/store/actions"

// The root has no content of its own: open in the language the cashier last chose (English the first time).
export default function RootPage() {
  const router = useRouter()
  useEffect(() => {
    void settingGetRaw("locale").then((saved) => router.replace(`/${isLocale(saved) ? saved : "en"}/`))
  }, [router])
  return null
}
