'use client'
import { useEffect, useState } from 'react'
import { ReceiptLine, receiptHtml } from '@/lib/receipt'
import { getLogoUrl } from '@/lib/receiptLogo'

// Pratinjau struk persis seperti hasil cetak (HTML & CSS yang sama dengan #print-root)
export default function ReceiptPreview({ lines }: { lines: ReceiptLine[] }) {
  const [logo, setLogo] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    getLogoUrl().then(u => { if (live) setLogo(u) })
    return () => { live = false }
  }, [])
  return <div className="receipt receipt-preview" dangerouslySetInnerHTML={{ __html: receiptHtml(lines, logo) }} />
}
