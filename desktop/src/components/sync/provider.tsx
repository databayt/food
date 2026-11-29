"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"

import type { MenuData, QueueOrder } from "@/lib/contract"
import { inTauri, on } from "@/lib/tauri"

import { useI18n } from "../internationalization/provider"
import { pairStatus, type PairInfo } from "../pair/actions"
import { menuGet, outboxSyncedTickets, settingSetRaw } from "../store/actions"
import { syncKick, syncStatus, type SyncStatus } from "./actions"

type Ctx = {
  /** `undefined` while the keychain is being read. */
  pair: PairInfo | null | undefined
  status: SyncStatus | null
  /** The last request to the server got an answer. Never `navigator.onLine`. */
  online: boolean
  /** The cached menu for the screen language (kept across restarts); null before the first download. */
  menu: MenuData | null
  menuLoaded: boolean
  queue: QueueOrder[] | null
  /** server order id → the offline ticket it was rung up as ("D1-0007"). */
  offlineTickets: Map<string, string>
  refreshPair: () => Promise<PairInfo | null>
  kick: () => void
}

const SyncContext = createContext<Ctx | null>(null)

/** Keeps the till in step with Rust's sync loop: connection state, queue, cached menu. */
export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { locale } = useI18n()
  const [pair, setPair] = useState<PairInfo | null | undefined>(undefined)
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [menu, setMenu] = useState<MenuData | null>(null)
  const [menuLoaded, setMenuLoaded] = useState(false)
  const [queue, setQueue] = useState<QueueOrder[] | null>(null)
  const [offlineTickets, setOfflineTickets] = useState<Map<string, string>>(new Map())
  const localeRef = useRef(locale)
  localeRef.current = locale

  const loadMenu = useCallback(async () => {
    try {
      const row = await menuGet(localeRef.current)
      setMenu(row ? (JSON.parse(row.json) as MenuData) : null)
    } catch {
      setMenu(null)
    } finally {
      setMenuLoaded(true)
    }
  }, [])

  const loadTickets = useCallback(async () => {
    try {
      const rows = await outboxSyncedTickets()
      setOfflineTickets(new Map(rows.map((r) => [r.orderId, r.offlineTicket])))
    } catch {
      /* not in the app */
    }
  }, [])

  const refreshPair = useCallback(async () => {
    const p = await pairStatus().catch(() => null)
    setPair(p)
    if (p) void syncKick().catch(() => {})
    return p
  }, [])

  // Boot: who am I, how is the connection, what menu do I have.
  useEffect(() => {
    void refreshPair()
    void syncStatus().then(setStatus).catch(() => {})
    void loadTickets()
    const offs: Promise<() => void>[] = [
      on<SyncStatus>("sync://state", (s) => {
        setStatus(s)
        void loadTickets()
      }),
      on<QueueOrder[]>("sync://queue", (q) => setQueue(Array.isArray(q) ? q : [])),
      on<{ locale: string }>("sync://menu", (m) => {
        if (m.locale === localeRef.current) void loadMenu()
      }),
    ]
    return () => {
      offs.forEach((p) => void p.then((off) => off()))
    }
  }, [refreshPair, loadMenu, loadTickets])

  // The screen language drives the menu language: tell Rust (it polls the menu in that language), then read the cache.
  useEffect(() => {
    if (!inTauri()) {
      setMenuLoaded(true)
      return
    }
    setMenuLoaded(false)
    void settingSetRaw("locale", locale)
      .then(() => syncKick())
      .catch(() => {})
      .finally(() => void loadMenu())
  }, [locale, loadMenu])

  const kick = useCallback(() => void syncKick().catch(() => {}), [])
  const value = useMemo<Ctx>(
    () => ({ pair, status, online: status?.online ?? false, menu, menuLoaded, queue, offlineTickets, refreshPair, kick }),
    [pair, status, menu, menuLoaded, queue, offlineTickets, refreshPair, kick]
  )
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}

export function useSync(): Ctx {
  const ctx = useContext(SyncContext)
  if (!ctx) throw new Error("useSync outside <SyncProvider>")
  return ctx
}
