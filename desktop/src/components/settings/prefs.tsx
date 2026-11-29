"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"

import { alertSetMuted } from "../alert/actions"
import type { PrintTarget } from "../printer/actions"
import { settingGet, settingSet } from "../store/actions"

/** How a receipt leaves the till: `off` nothing, `browser` window.print() with the 80 mm stylesheet, `lan` raw TCP, `system` the OS printer. */
export type PrintMode = "off" | "browser" | "lan" | "system"

export type Prefs = {
  printMode: PrintMode
  host: string
  port: number
  printer: string
  columns: number
  autoPrint: boolean
  drawer: boolean
  /** Silence the new-order chime and notifications. */
  muted: boolean
}

export const DEFAULT_PREFS: Prefs = { printMode: "browser", host: "", port: 9100, printer: "", columns: 48, autoPrint: false, drawer: false, muted: false }

/** The Rust-side print target for a mode that has one. */
export function targetOf(p: Prefs): PrintTarget | null {
  if (p.printMode === "lan") return { transport: "lan", host: p.host, port: p.port, printer: "", columns: p.columns }
  if (p.printMode === "system") return { transport: "system", host: "", port: p.port, printer: p.printer, columns: p.columns }
  return null
}

type Ctx = { prefs: Prefs; ready: boolean; update: (patch: Partial<Prefs>) => void }
const PrefsContext = createContext<Ctx>({ prefs: DEFAULT_PREFS, ready: false, update: () => {} })

export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let live = true
    settingGet<Partial<Prefs>>("prefs", {}).then((saved) => {
      if (!live) return
      const merged = { ...DEFAULT_PREFS, ...saved }
      setPrefs(merged)
      setReady(true)
      void alertSetMuted(merged.muted).catch(() => {})
    })
    return () => {
      live = false
    }
  }, [])

  const update = useCallback((patch: Partial<Prefs>) => {
    setPrefs((cur) => {
      const next = { ...cur, ...patch }
      void settingSet("prefs", next).catch(() => {})
      if (patch.muted !== undefined) void alertSetMuted(next.muted).catch(() => {})
      return next
    })
  }, [])

  const value = useMemo(() => ({ prefs, ready, update }), [prefs, ready, update])
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>
}

export const usePrefs = () => useContext(PrefsContext)
