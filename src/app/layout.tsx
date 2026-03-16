import type { Metadata } from "next"
import { Geist_Mono, Space_Grotesk, Work_Sans } from "next/font/google"

import "./globals.css"

const bodyFont = Work_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
})

const displayFont = Space_Grotesk({
  variable: "--font-display",
  subsets: ["latin"],
})

const monoFont = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: "Schema Builder",
  description: "Nested drag-and-drop schema builder built with Next.js 16 and shadcn/ui.",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${bodyFont.variable} ${displayFont.variable} ${monoFont.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  )
}
