"use client"

import Image from "next/image"
import { SlidersHorizontal } from "lucide-react"

import { Price } from "@/components/atom/price"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { OffLabel } from "@/components/order/menu/off-label"
import type { MenuItemView } from "@/components/order/menu/types"
import { cn } from "@/lib/utils"

import type { MenuGroup } from "./search"
import type { PosView } from "./use-pos-view"

/** As many columns as the screen has room for. */
const GRID: Record<PosView, string> = {
  COMPACT: "grid-cols-2 gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]",
  LARGE: "grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))]",
  DETAILED: "grid-cols-1 gap-2.5 md:grid-cols-[repeat(auto-fill,minmax(21rem,1fr))]",
}

/** One menu, three densities. Tapping works the same in each: add, or ask for a required choice. */
export function MenuGrid({
  groups,
  view,
  onTap,
  onOptions,
}: {
  groups: MenuGroup[]
  view: PosView
  onTap: (item: MenuItemView) => void
  onOptions: (item: MenuItemView) => void
}) {
  const dict = useDictionary()
  const t = dict?.pos
  const compact = view === "COMPACT"
  const detailed = view === "DETAILED"
  if (groups.length === 0) return <p className="rounded-2xl border border-dashed px-3 py-10 text-center text-sm">{t?.noMatch ?? "Nothing matches."}</p>

  return (
    <div className="space-y-5" data-testid="pos-grid" data-view={view}>
      {groups.map((group) => (
        <section key={group.id} aria-label={group.name} data-testid="pos-group">
          {groups.length > 1 && <h2 className="mb-2 text-base font-bold sm:text-base lg:text-base">{group.name}</h2>}
          <ul className={cn("grid", GRID[view])}>
            {group.items.map((item) => {
              const hasOptions = item.isAvailable && item.modifierGroups.length > 0
              return (
                <li key={item.id} className="relative">
                  <button
                    type="button"
                    onClick={() => onTap(item)}
                    disabled={!item.isAvailable}
                    className={cn(
                      "flex h-full w-full overflow-hidden border bg-card text-start shadow-xs transition-transform active:scale-[0.98] disabled:opacity-50",
                      compact ? "min-h-14 items-center rounded-xl" : "rounded-2xl",
                      view === "LARGE" && "flex-col"
                    )}
                    data-pos-item={item.slug}
                  >
                    <span
                      className={cn("relative block shrink-0 bg-muted/60", compact ? "size-10 self-center" : detailed ? "w-28 self-stretch" : "aspect-[4/3] w-full")}
                    >
                      {item.imageUrl && (
                        <Image
                          src={item.imageUrl}
                          alt=""
                          fill
                          sizes={compact ? "40px" : detailed ? "112px" : "(min-width: 1024px) 240px, 45vw"}
                          className={cn("object-contain", compact ? "p-0.5" : "p-2")}
                        />
                      )}
                    </span>
                    <span className={cn("flex min-w-0 flex-1 flex-col gap-0.5", compact ? "px-2 py-1" : "p-2.5", compact && hasOptions && "pe-9", detailed && hasOptions && "pe-12")}>
                      <span className={cn("line-clamp-2 font-semibold text-foreground", compact ? "text-xs" : view === "LARGE" ? "text-base" : "text-sm")}>{item.name}</span>
                      {detailed && item.description && <span className="line-clamp-3 text-xs">{item.description}</span>}
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <Price amount={item.price} className={cn(compact ? "text-xs" : view === "LARGE" ? "text-base" : "text-sm font-semibold")} />
                        {!item.isAvailable && <span className="text-xs font-medium text-destructive"><OffLabel item={item} /></span>}
                        {detailed && item.isAvailable && <span className="text-xs font-medium text-emerald-700">{t?.available ?? "Available"}</span>}
                      </span>
                      {detailed &&
                        item.modifierGroups.map((g) => (
                          <span key={g.id} className="text-xs">
                            <span className="font-medium text-foreground">{g.name}:</span>{" "}
                            {g.options.map((o, i) => (
                              <span key={o.id} className={cn(!o.isAvailable && "line-through")}>
                                {i > 0 && ", "}
                                <bdi>{o.name}</bdi>
                                {o.price > 0 && (
                                  <span className="whitespace-nowrap">
                                    {" +"}
                                    <Price amount={o.price} />
                                  </span>
                                )}
                              </span>
                            ))}
                          </span>
                        ))}
                    </span>
                  </button>
                  {hasOptions && (
                    <button
                      type="button"
                      onClick={() => onOptions(item)}
                      className={cn("absolute end-1.5 grid place-items-center rounded-full border bg-background/90 shadow-xs", compact ? "inset-y-0 my-auto size-8" : "top-1.5 size-9")}
                      aria-label={`${t?.options ?? "Options"} · ${item.name}`}
                      data-testid="pos-item-options"
                    >
                      <SlidersHorizontal className="size-4" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
