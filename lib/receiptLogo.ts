// URL logo struk (settings.receipt_logo_url), di-cache per sesi
import { supabase } from './supabase'

let _url: string | null | undefined

export async function getLogoUrl(): Promise<string | null> {
  if (_url !== undefined) return _url
  const { data } = await supabase.from('settings').select('value').eq('key', 'receipt_logo_url').maybeSingle()
  const url: string | null = data?.value || null
  _url = url
  return url
}

export async function setLogoUrl(url: string | null): Promise<boolean> {
  const { error } = await supabase.from('settings').upsert({ key: 'receipt_logo_url', value: url })
  if (error) return false
  _url = url
  return true
}
