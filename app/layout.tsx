import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Kantin Mapan',
  description: 'Aplikasi Kantin Mapan',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className="h-full" suppressHydrationWarning>
      <head>
      </head>
      <body className="h-full bg-[var(--color-bg)]">{children}</body>
    </html>
  )
}
