/* ========================================================
   PARAMETER KONFIGURASI API KASIR TERMINAL (Dapat disesuaikan)
   ======================================================== */
const normalizeApiBase = (raw) => {
  const clean = String(raw || '').trim().replace(/\/+$/, '')
  return clean.endsWith('/api') ? clean : `${clean}/api`
}

export const KASIR_API_CONFIG = {
  // URL backend Laravel. Di Vercel, set environment variable VITE_API_BASE_URL
  baseUrl: normalizeApiBase(import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api'),
  // Batas waktu request (ms)
  timeoutMs: 10000,
  // Interval sinkronisasi antrean kasir otomatis saat tab aktif (ms)
  syncIntervalMs: 10000,
  // Jeda debounce saat kasir mengetik perubahan nama/alamat/ongkir (ms)
  debounceSaveMs: 450,
  // Mode fallback lokal jika backend tidak terjangkau (hanya network error)
  allowOfflineFallback: import.meta.env.VITE_ALLOW_OFFLINE_FALLBACK !== 'false',
}

const TOKEN_KEY = 'pos.token'

export function getKasirToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function setKasirToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // abaikan
  }
}

export class KasirApiError extends Error {
  constructor(message, status = 0, isNetworkError = false) {
    super(message)
    this.name = 'KasirApiError'
    this.status = status
    this.isNetworkError = isNetworkError
  }
}

let unauthorizedHandler = null
export function setKasirUnauthorizedHandler(fn) {
  unauthorizedHandler = fn
}

async function request(path, options = {}) {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), KASIR_API_CONFIG.timeoutMs)

  const token = getKasirToken()
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  }

  try {
    const response = await fetch(`${KASIR_API_CONFIG.baseUrl}${path}`, {
      ...options,
      headers,
      signal: options.signal || controller.signal,
    })

    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      if (response.status === 401 && !options.skipAuthReset) {
        setKasirToken('')
        unauthorizedHandler?.()
      }
      throw new KasirApiError(data?.message || `Permintaan gagal (${response.status})`, response.status, false)
    }

    return data
  } catch (err) {
    if (err instanceof KasirApiError) throw err
    const msg = err?.name === 'AbortError'
      ? 'Koneksi ke server habis waktu (timeout).'
      : 'Tidak dapat terhubung ke server backend.'
    throw new KasirApiError(msg, 0, true)
  } finally {
    window.clearTimeout(timer)
  }
}

export const kasirApi = {
  login: (email, password) =>
    request('/auth/login', {
      method: 'POST',
      skipAuthReset: true,
      body: JSON.stringify({ email, username: email, password, portal: 'cashier' }),
    }),

  logout: () => request('/auth/logout', { method: 'POST' }).catch(() => null),

  getStoreInfo: () => request('/store-info'),

  getProducts: () => request('/products'),

  createProduct: (payload) =>
    request('/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProduct: (identifier, payload) =>
    request(`/products/${encodeURIComponent(identifier)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adjustStock: (identifier, delta) =>
    request(`/products/${encodeURIComponent(identifier)}/stock`, {
      method: 'PATCH',
      body: JSON.stringify({ delta }),
    }),

  getUsers: (params = {}) => {
    const query = new URLSearchParams(params).toString()
    return request(`/users${query ? `?${query}` : ''}`)
  },

  createUser: (payload) =>
    request('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (id, payload) =>
    request(`/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteUser: (id) =>
    request(`/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getPendingOrders: () => request('/orders?status=pending'),

  createOrder: (payload) =>
    request('/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateOrder: (orderId, payload) =>
    request(`/orders/${encodeURIComponent(orderId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  mergeOrders: (baseId, sourceId) =>
    request(`/orders/${encodeURIComponent(baseId)}/merge`, {
      method: 'POST',
      body: JSON.stringify({ source_order_id: sourceId }),
    }),

  payOrder: (orderId, method, received) =>
    request(`/orders/${encodeURIComponent(orderId)}/pay`, {
      method: 'POST',
      body: JSON.stringify({ method, received }),
    }),

  cancelOrder: (orderId, reason) =>
    request(`/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getTransactions: () => request('/transactions'),
}
