import { cn } from "@/lib/utils"

export type SegmentOption = { value: string; label: string; icon: React.ReactNode; disabled?: boolean }

/** A radio group drawn as a segmented control (the web POS's own). */
export function Segmented({ value, onChange, options, testId }: { value: string; onChange: (v: string) => void; options: SegmentOption[]; testId: string }) {
  return (
    <div role="radiogroup" className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-muted p-1" data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40",
            value === o.value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
          )}
          data-testid={`${testId}-${o.value}`}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  )
}
