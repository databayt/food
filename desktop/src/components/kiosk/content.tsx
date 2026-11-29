"use client"

import { useEffect } from "react"

import { inTauri } from "@/lib/tauri"

import { kioskGet, kioskSetFullscreen } from "./actions"

/** F11 toggles fullscreen (and Rust remembers it for the next start). Renders nothing. */
export function Fullscreen() {
  useEffect(() => {
    if (!inTauri()) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F11") return
      e.preventDefault()
      void kioskGet().then((s) => s && kioskSetFullscreen(!s.fullscreen))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return null
}
