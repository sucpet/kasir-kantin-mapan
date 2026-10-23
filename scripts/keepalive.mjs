/**
 * Supabase keepalive — satu penulisan kecil (RPC keepalive) agar DB tidak di-pause.
 * Jalankan manual: npm run keepalive
 * Otomatis: GitHub Actions (.github/workflows/keepalive.yml) setiap 3 hari.
 */
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

if (!url || !key) {
  console.error('ERROR: NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY harus di-set.')
  console.error('Lokal: npm run keepalive  (membaca .env.local otomatis)')
  process.exit(1)
}

const supabase = createClient(url, key)

// Sejak 007 (RLS), anon tidak boleh insert langsung; pakai RPC keepalive() (migration 012) yang menulis 1 baris settings.
const { error } = await supabase.rpc('keepalive')

if (error) {
  console.error('Keepalive GAGAL:', error.message)
  process.exit(1)
}

console.log(`✅ Keepalive berhasil — ${new Date().toISOString()}`)
