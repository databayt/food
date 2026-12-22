"use client"

import { useSyncExternalStore } from "react"
import { create } from "zustand"
import { persist } from "zustand/middleware"

export const POS_VIEWS = ["COMPACT", "LARGE", "DETAILED"] as const
export type PosView = (typeof POS_VIEWS)[number]

/** How this till shows the menu. Kept per browser, apart from the ticket, so switching never touches an order. */
const usePosViewStore = create<{ view: PosView; setView: (view: PosView) => void }>()(
  persist((set) => ({ view: "LARGE", setView: (view) => set({ view }) }), { name: "cb:pos-view", version: 1 })
)

const subscribe = (cb: () => void) => usePosViewStore.persist.onFinishHydration(cb)

/** LARGE until the saved choice is read, so the server and the first client render agree. */
export function usePosView() {
  const hydrated = useSyncExternalStore(subscribe, () => usePosViewStore.persist.hasHydrated(), () => false)
  const { view, setView } = usePosViewStore()
  return { view: hydrated ? view : "LARGE", setView }
}
