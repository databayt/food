import "./globals.css"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Charles POS",
  description: "The Charles Burgers cashier.",
}

// `lang` and `dir` are set per locale by the [lang] layout (the export is static); English is the default.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <body className="overscroll-none antialiased">{children}</body>
    </html>
  )
}
