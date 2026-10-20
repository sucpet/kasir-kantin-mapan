/**
 * Supabase keepalive — satu query baca agar DB tidak di-pause.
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

// Sejak 007 (RLS), anon hanya boleh membaca. Query baca sudah cukup dihitung aktivitas DB.
const { error } = await supabase.from('menu_items').select('id').limit(1)

if (error) {
  console.error('Keepalive GAGAL:', error.message)
  process.exit(1)
}

console.log(`✅ Keepalive berhasil — ${new Date().toISOString()}`)
