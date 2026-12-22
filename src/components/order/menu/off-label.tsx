"use client"

import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"

import type { MenuItemView } from "./types"

/** "Sold out", or when it is sold if that is the only reason. */
export function OffLabel({ item }: { item: MenuItemView }) {
  const dict = useDictionary()
  if (item.soldAt) return <>{interpolate(dict?.order?.soldAt ?? "Sold {hours}", { hours: `\u2066${item.soldAt}\u2069` })}</>
  if (item.soldAt === "") return <>{dict?.order?.notToday ?? "Not today"}</>
  return <>{dict?.order?.soldOut ?? "Sold out"}</>
}
