import { useEffect, useState } from "react"

type Frame = { top: number; height: number }

/** The part of the screen above the phone keyboard, or null when closed or not supported. */
export function useVisibleFrame(active: boolean): Frame | null {
  const [frame, setFrame] = useState<Frame | null>(null)
  useEffect(() => {
    const view = window.visualViewport
    if (!active || !view) return
    const update = () => setFrame({ top: Math.round(view.offsetTop), height: Math.round(view.height) })
    update()
    view.addEventListener("resize", update)
    view.addEventListener("scroll", update)
    return () => {
      view.removeEventListener("resize", update)
      view.removeEventListener("scroll", update)
      setFrame(null)
    }
  }, [active])
  return active ? frame : null
}
