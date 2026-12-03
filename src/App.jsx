import { useCallback, useEffect, useRef, useState } from 'react'
import { initialOrders } from './data.js'
import { catalog as fallbackCatalog } from './catalog.js'
import { store as fallbackStore } from './storeInfo.js'
import { calcOrder } from './lib.js'
import Header from './components/Header.jsx'
import Login from './pages/Login.jsx'
import Queue from './pages/Queue.jsx'
import Payment from './pages/Payment.jsx'
import History from './pages/History.jsx'
import NewOrder from './pages/NewOrder.jsx'
import Stock from './pages/Stock.jsx'
import Users from './pages/Users.jsx'
import { mergeInto } from './mergeOrders.js'
import {
  getKasirToken,
  KASIR_API_CONFIG,
  kasirApi,
  setKasirToken,
  setKasirUnauthorizedHandler,
} from './services/api.js'

// Simpan sesi login & cache lokal di browser agar tetap aman saat offline/refresh
const read = (k, fallback) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback } catch { return fallback } }
const write = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)) } catch { /* abaikan */ } }

const normalizeHistoryEntry = (entry) => ({
  ...entry,
  time: entry?.time instanceof Date ? entry.time : new Date(entry?.time || Date.now()),
})

export default function App() {
  const [cashier, setCashier] = useState(() => read('pos.cashier', null))      // { name, code }
  const [page, setPage] = useState(() => read('pos.page', 'queue'))         // queue | newOrder | payment | history
  const [products, setProducts] = useState(() => read('pos.products', fallbackCatalog))
  const [storeInfo, setStoreInfo] = useState(() => read('pos.storeInfo', fallbackStore))
  const [orders, setOrders] = useState(() => {
    const saved = read('pos.orders', null)
    return Array.isArray(saved) ? saved
      : initialOrders.map((o) => ({ ...o, delivery: o.delivery === 'Kirim Ekspedisi Toko' ? 'Cargo' : o.delivery }))
  })
  const [history, setHistory] = useState(() => {
    const saved = read('pos.history', [])
    return Array.isArray(saved) ? saved.map(normalizeHistoryEntry) : []
  })
  const [activeId, setActiveId] = useState(null)

  const saveTimersRef = useRef(new Map())
  const pendingPayloadsRef = useRef(new Map())

  useEffect(() => { write('pos.page', page === 'payment' || page === 'newOrder' ? 'queue' : page) }, [page])
  useEffect(() => { write('pos.orders', orders) }, [orders])
  useEffect(() => { write('pos.history', history) }, [history])
  useEffect(() => { write('pos.products', products) }, [products])
  useEffect(() => { write('pos.storeInfo', storeInfo) }, [storeInfo])

  useEffect(() => () => {
    saveTimersRef.current.forEach((timer) => window.clearTimeout(timer))
    saveTimersRef.current.clear()
  }, [])

  const currentPage = (page === 'payment' && !activeId) || (page === 'users' && cashier?.role !== 'admin') ? 'queue' : page

  const logout = useCallback(() => {
    if (getKasirToken()) {
      kasirApi.logout()
    }
    setKasirToken('')
    write('pos.cashier', null)
    setCashier(null)
    setActiveId(null)
    setPage('queue')
  }, [])

  useEffect(() => {
    setKasirUnauthorizedHandler(() => {
      write('pos.cashier', null)
      setCashier(null)
      setActiveId(null)
      setPage('queue')
    })
    return () => setKasirUnauthorizedHandler(null)
  }, [])

  const syncFromBackend = useCallback(async () => {
    if (!cashier || !getKasirToken()) return

    try {
      const [ordersRes, trxRes, productsRes, storeRes] = await Promise.all([
        kasirApi.getPendingOrders(),
        kasirApi.getTransactions(),
        kasirApi.getProducts(),
        kasirApi.getStoreInfo().catch(() => null),
      ])

      if (Array.isArray(ordersRes?.data)) {
        // Pertahankan perubahan lokal yang sedang dalam antrean debounce agar input kasir tidak tertimpa saat mengetik
        setOrders((currentOrders) =>
          ordersRes.data.map((remoteOrder) => {
            if (pendingPayloadsRef.current.has(remoteOrder.id)) {
              const localDraft = currentOrders.find((o) => o.id === remoteOrder.id)
              if (localDraft) return localDraft
            }
            return remoteOrder
          })
        )
      }

      if (Array.isArray(trxRes?.data)) {
        setHistory(trxRes.data.map(normalizeHistoryEntry))
      }

      if (Array.isArray(productsRes?.data)) {
        setProducts(productsRes.data)
      }

      if (storeRes?.store) {
        setStoreInfo(storeRes.store)
      }
    } catch {
      // Tetap gunakan cache lokal jika koneksi sedang terganggu
    }
  }, [cashier])

  useEffect(() => {
    if (!cashier || !getKasirToken()) return

    syncFromBackend()

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncFromBackend()
      }
    }, KASIR_API_CONFIG.syncIntervalMs)

    const onVisible = () => {
      if (document.visibilityState === 'visible') syncFromBackend()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [cashier, syncFromBackend])

  const login = (c) => { write('pos.cashier', c); setCashier(c) }

  if (!cashier) return <Login onLogin={login} />

  const active = orders.find((o) => o.id === activeId)

  const startPayment = (id) => { setActiveId(id); setPage('payment') }

  const buildOrderUpdatePayload = (order) => ({
    customer: order.customer ?? '',
    phone: order.phone ?? '',
    sales: order.sales ?? '-',
    delivery: order.delivery ?? 'Ambil Mandiri di Toko',
    address: order.delivery === 'Ambil Mandiri di Toko' ? '-' : (order.address || '-'),
    shipping: order.delivery === 'Ambil Mandiri di Toko' ? 0 : (order.shipping || 0),
    discount: order.discount || 0,
    items: (order.items || []).map((i) => ({
      productId: i.productId || i.sku,
      sku: i.sku,
      name: i.name,
      price: i.price,
      qty: i.qty,
    })),
  })

  const flushOrderUpdate = async (orderId) => {
    const existingTimer = saveTimersRef.current.get(orderId)
    if (existingTimer) {
      window.clearTimeout(existingTimer)
      saveTimersRef.current.delete(orderId)
    }
    const payload = pendingPayloadsRef.current.get(orderId)
    pendingPayloadsRef.current.delete(orderId)

    if (payload && getKasirToken()) {
      await kasirApi.updateOrder(orderId, payload)
    }
  }

  // Simpan perubahan detail pesanan secara instan di UI + debounced sync ke backend
  const updateOrder = (updated) => {
    setOrders((os) => os.map((o) => (o.id === updated.id ? updated : o)))

    if (!getKasirToken()) return

    pendingPayloadsRef.current.set(updated.id, buildOrderUpdatePayload(updated))
    const prevTimer = saveTimersRef.current.get(updated.id)
    if (prevTimer) window.clearTimeout(prevTimer)

    const timer = window.setTimeout(async () => {
      saveTimersRef.current.delete(updated.id)
      const payload = pendingPayloadsRef.current.get(updated.id)
      pendingPayloadsRef.current.delete(updated.id)
      if (!payload) return
      try {
        await kasirApi.updateOrder(updated.id, payload)
      } catch {
        // Abaikan error network sementara; saat bayar akan di-flush ulang
      }
    }, KASIR_API_CONFIG.debounceSaveMs)

    saveTimersRef.current.set(updated.id, timer)
  }

  // Gabungkan pesanan `sourceId` ke pesanan `baseId` (pelanggan sama) menjadi 1 pesanan/struk
  const mergeOrdersById = async (baseId, sourceId) => {
    const base = orders.find((o) => o.id === baseId)
    const src = orders.find((o) => o.id === sourceId)
    if (!base || !src) return

    if (getKasirToken()) {
      try {
        await flushOrderUpdate(baseId).catch(() => null)
        await flushOrderUpdate(sourceId).catch(() => null)
        const res = await kasirApi.mergeOrders(baseId, sourceId)
        if (res?.data) {
          setOrders((os) => os.filter((o) => o.id !== sourceId).map((o) => (o.id === baseId ? res.data : o)))
          setActiveId(baseId)
          return
        }
      } catch {
        // Lanjut fallback lokal jika offline
      }
    }

    const merged = mergeInto(base, src)
    setOrders((os) => os.filter((o) => o.id !== sourceId).map((o) => (o.id === baseId ? merged : o)))
    setActiveId(baseId)
  }

  // Catat transaksi ke riwayat (backend + state lokal). Pesanan dihapus dari state antrean saat struk ditutup.
  const completePayment = async (order, method, received) => {
    if (getKasirToken()) {
      try {
        // Pastikan perubahan terakhir (customer/alamat/item) tersimpan ke backend sebelum pay
        if (!pendingPayloadsRef.current.has(order.id)) {
          pendingPayloadsRef.current.set(order.id, buildOrderUpdatePayload(order))
        }
        await flushOrderUpdate(order.id)
        const res = await kasirApi.payOrder(order.id, method, received)
        const trx = normalizeHistoryEntry(res.data)
        setHistory((h) => [trx, ...h.filter((item) => item.trx !== trx.trx)])
        kasirApi.getProducts().then((pRes) => {
          if (Array.isArray(pRes?.data)) setProducts(pRes.data)
        }).catch(() => null)
        return trx
      } catch (err) {
        if (!err?.isNetworkError || !KASIR_API_CONFIG.allowOfflineFallback) {
          throw err
        }
      }
    }

    const trx = {
      trx: `TRX-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(90 + history.length).padStart(3, '0')}`,
      status: 'paid', time: new Date(), method, received, cashier, order, ...calcOrder(order),
    }
    setHistory((h) => [trx, ...h])
    return trx
  }

  // Buat antrean baru dari kasir (muncul paling atas dan langsung ke halaman pembayaran)
  const createOrder = async (items) => {
    if (getKasirToken()) {
      try {
        const res = await kasirApi.createOrder({
          customer: '',
          phone: '',
          sales: '-',
          counter: 'Dibuat di kasir',
          requested: 'Tunai (Cash)',
          delivery: 'Ambil Mandiri di Toko',
          address: '-',
          shipping: 0,
          discount: 0,
          source: 'cashier',
          items: items.map((i) => ({
            productId: i.sku,
            sku: i.sku,
            name: i.name,
            price: i.price,
            qty: i.qty,
          })),
        })
        const created = res.data
        setOrders((os) => [created, ...os])
        setActiveId(created.id)
        setPage('payment')
        return
      } catch (err) {
        if (!err?.isNetworkError || !KASIR_API_CONFIG.allowOfflineFallback) {
          return
        }
      }
    }

    const nums = [...orders, ...history.map((h) => h.order)].map((o) => parseInt((o?.id || '').replace(/\D/g, '')) || 0)
    const n = Math.max(21102800, ...nums) + 1
    const order = {
      id: `SLS-${n}`, spk: `OGN-${n}`, ago: 'Baru saja', customer: '', phone: '', sales: '-', counter: 'Dibuat di kasir',
      requested: 'Tunai (Cash)', delivery: 'Ambil Mandiri di Toko', address: '-', shipping: 0, discount: 0, items,
    }
    setOrders((os) => [order, ...os])
    setActiveId(order.id)
    setPage('payment')
  }

  // Batalkan pesanan: hapus dari antrean, catat ke riwayat beserta alasan
  const cancelOrder = async (order, reason) => {
    const existingTimer = saveTimersRef.current.get(order.id)
    if (existingTimer) {
      window.clearTimeout(existingTimer)
      saveTimersRef.current.delete(order.id)
    }
    pendingPayloadsRef.current.delete(order.id)

    if (getKasirToken()) {
      try {
        const res = await kasirApi.cancelOrder(order.id, reason)
        const entry = normalizeHistoryEntry(res.data)
        setHistory((h) => [entry, ...h.filter((item) => item.trx !== entry.trx)])
        setOrders((os) => os.filter((o) => o.id !== order.id))
        setActiveId(null)
        return
      } catch (err) {
        if (!err?.isNetworkError || !KASIR_API_CONFIG.allowOfflineFallback) {
          return
        }
      }
    }

    const entry = {
      trx: `BTL-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(90 + history.length).padStart(3, '0')}`,
      status: 'cancelled', reason, time: new Date(), cashier, order, ...calcOrder(order),
    }
    setHistory((h) => [entry, ...h])
    setOrders((os) => os.filter((o) => o.id !== order.id))
    setActiveId(null)
  }

  // Dipanggil saat struk ditutup: hapus dari antrean lalu kembali ke antrean
  const finishPayment = (id) => {
    setOrders((os) => os.filter((o) => o.id !== id))
    setActiveId(null)
    setPage('queue')
  }

  return (
    <>
      <Header page={currentPage} setPage={setPage} cashier={cashier} queueCount={orders.length}
        onLogout={logout} />
      <main className="pt-16 sm:pt-20 min-h-screen">
        {currentPage === 'queue' && <Queue orders={orders} onPay={startPayment} onNew={() => setPage('newOrder')} onCancel={cancelOrder} />}
        {currentPage === 'newOrder' && <NewOrder products={products} onBack={() => setPage('queue')} onCreate={createOrder} />}
        {currentPage === 'payment' && active && (
          <Payment order={active} orders={orders} products={products} storeInfo={storeInfo}
            onBack={() => setPage('queue')} onUpdate={updateOrder} onMerge={mergeOrdersById}
            onCancel={async (o, reason) => { await cancelOrder(o, reason); setPage('queue') }}
            onComplete={completePayment} onDone={() => finishPayment(active.id)} />
        )}
        {currentPage === 'history' && <History history={history} storeInfo={storeInfo} />}
        {currentPage === 'stock' && <Stock products={products} setProducts={setProducts} />}
        {currentPage === 'users' && cashier?.role === 'admin' && <Users />}
      </main>
    </>
  )
}
