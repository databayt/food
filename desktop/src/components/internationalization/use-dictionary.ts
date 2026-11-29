// Same entry point the web app's shadcn primitives import (sheet, dialog read the "Close" label).
"use client"

import { useI18n } from "./provider"

export function useDictionary() {
  const { t } = useI18n()
  return { common: { a11y: { close: t("common.a11y.close") } } }
}
