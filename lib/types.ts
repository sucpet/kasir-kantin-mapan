export interface MenuOption {
  name: string
  choices: string[]
  prices?: Record<string, number>  // harga tambahan per pilihan
  multi?: boolean                  // boleh pilih lebih dari satu
  optional?: boolean               // tidak wajib; kosong = ikut multi (data lama: multi = tambahan opsional)
}

export interface MenuItem {
  id: string
  name: string
  price: number
  category: string
  available: boolean
  options: MenuOption[]
  image_url: string | null
  created_at: string
  stock: number | null
  stock_threshold: number
}

export interface OrderItem {
  id: string
  order_id: string
  menu_item_id: string | null
  name: string
  price: number
  qty: number
  note: string | null
}

export interface Order {
  id: string
  customer_name: string
  status: 'open' | 'paid' | 'done'
  total: number
  paid_amount: number | null
  note: string | null
  created_at: string
  paid_at: string | null
  payment_method: string | null
  source: 'kasir' | 'customer'
  customer_phone: string | null
  dining_type: string | null
  pending_redeem: number
  points_to_earn: number
  served_at: string | null
  queue_no: number | null
  payment_issue_at: string | null
  customer_paid_at?: string | null   // /order: pelanggan menekan "Sudah Bayar" (migrasi 016)
  order_items?: OrderItem[]
}

export interface CartItem {
  menuId: string
  cartKey: string
  name: string
  price: number
  qty: number
  note: string
}
