import { useMemo, useState } from 'react'
import { STOCK_KASIR_CONFIG } from '../constants.js'
import { parseRp, rp } from '../lib.js'
import { getKasirToken, kasirApi, KASIR_API_CONFIG } from '../services/api.js'

const EMPTY_FORM = {
  name: '',
  code: '',
  group_id: '',
  category: 'Meja',
  brand: '',
  cost_price: '',
  price: '',
  stock: '1',
}

export default function Stock({ products = [], setProducts }) {
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('Semua')
  const [statusFilter, setStatusFilter] = useState('Semua') // Semua | Tersedia | Menipis | Habis
  const [addOpen, setAddOpen] = useState(false)
  const [editTarget, setEditTarget] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [toast, setToast] = useState('')

  const showToast = (msg) => {
    setToast(msg)
    window.clearTimeout(showToast.t)
    showToast.t = window.setTimeout(() => setToast(''), 2800)
  }

  const categories = useMemo(
    () => ['Semua', ...new Set([...STOCK_KASIR_CONFIG.defaultCategories, ...products.map((p) => p.category).filter(Boolean)])],
    [products]
  )

  const stats = useMemo(() => {
    let totalUnits = 0
    let lowCount = 0
    let outCount = 0
    products.forEach((p) => {
      const s = Number(p.stock) || 0
      totalUnits += s
      if (s === 0) outCount += 1
      else if (s <= STOCK_KASIR_CONFIG.lowStockThreshold) lowCount += 1
    })
    return { totalSku: products.length, totalUnits, lowCount, outCount }
  }, [products])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return products.filter((p) => {
      const matchCat = cat === 'Semua' || p.category === cat
      const hay = `${p.name || ''} ${p.code || ''} ${p.sku || ''} ${p.barcode || ''} ${p.group_id || ''} ${p.brand || ''}`.toLowerCase()
      const matchQ = !term || hay.includes(term)
      const s = Number(p.stock) || 0
      const matchStatus =
        statusFilter === 'Semua' ||
        (statusFilter === 'Habis' && s === 0) ||
        (statusFilter === 'Menipis' && s > 0 && s <= STOCK_KASIR_CONFIG.lowStockThreshold) ||
        (statusFilter === 'Tersedia' && s > STOCK_KASIR_CONFIG.lowStockThreshold)
      return matchCat && matchQ && matchStatus
    })
  }, [products, q, cat, statusFilter])

  const openAdd = () => {
    setForm(EMPTY_FORM)
    setErr('')
    setAddOpen(true)
  }

  const openEdit = (p) => {
    setEditTarget(p)
    setForm({
      name: p.name || '',
      code: p.code || p.sku || '',
      group_id: p.group_id || '',
      category: p.category || 'Meja',
      brand: p.brand || '',
      cost_price: p.cost_price ? Number(p.cost_price).toLocaleString('id-ID') : '',
      price: p.price ? Number(p.price).toLocaleString('id-ID') : '',
      stock: String(p.stock ?? 0),
    })
    setErr('')
  }

  const handleQuickAdjust = async (p, delta) => {
    const id = p.code || p.sku
    const nextStock = Math.max(0, (Number(p.stock) || 0) + delta)
    setProducts((prev) => prev.map((item) => ((item.code || item.sku) === id ? { ...item, stock: nextStock } : item)))

    if (!getKasirToken()) return
    try {
      const res = await kasirApi.adjustStock(id, delta)
      if (res?.data) {
        setProducts((prev) => prev.map((item) => ((item.code || item.sku) === id ? res.data : item)))
      }
    } catch {
      // Abaikan jika offline
    }
  }

  const submitAdd = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return setErr('Nama barang wajib diisi.')
    if (!form.code.trim()) return setErr('ID barang (barcode) wajib diisi.')
    if (!form.category.trim()) return setErr('Kategori wajib diisi.')
    const sellPrice = parseRp(form.price)
    if (sellPrice <= 0) return setErr('Harga jual harus lebih dari 0.')
    const qty = Math.max(0, parseInt(form.stock, 10) || 0)

    const payload = {
      name: form.name.trim(),
      code: form.code.trim(),
      sku: form.code.trim(),
      group_id: form.group_id.trim(),
      category: form.category.trim(),
      brand: form.brand.trim(),
      cost_price: parseRp(form.cost_price),
      price: sellPrice,
      stock: qty,
    }

    setSaving(true)
    setErr('')
    try {
      if (getKasirToken()) {
        const res = await kasirApi.createProduct(payload)
        setProducts((prev) => [res.data, ...prev])
      } else if (KASIR_API_CONFIG.allowOfflineFallback) {
        setProducts((prev) => [{ ...payload, id: payload.code, barcode: payload.code, size: '-', color: 'sand' }, ...prev])
      }
      setAddOpen(false)
      showToast(`Barang "${payload.name}" berhasil ditambahkan`)
    } catch (error) {
      if (error?.isNetworkError && KASIR_API_CONFIG.allowOfflineFallback) {
        setProducts((prev) => [{ ...payload, id: payload.code, barcode: payload.code, size: '-', color: 'sand' }, ...prev])
        setAddOpen(false)
        showToast(`Barang "${payload.name}" disimpan secara lokal`)
      } else {
        setErr(error?.message || 'Gagal menambah barang baru.')
      }
    } finally {
      setSaving(false)
    }
  }

  const submitEdit = async (e) => {
    e.preventDefault()
    if (!editTarget) return
    const id = editTarget.code || editTarget.sku
    const sellPrice = parseRp(form.price)
    if (sellPrice <= 0) return setErr('Harga jual harus lebih dari 0.')
    const qty = Math.max(0, parseInt(form.stock, 10) || 0)

    const payload = {
      name: form.name.trim() || editTarget.name,
      group_id: form.group_id.trim(),
      category: form.category.trim() || editTarget.category,
      brand: form.brand.trim(),
      cost_price: parseRp(form.cost_price),
      price: sellPrice,
      stock: qty,
    }

    setSaving(true)
    setErr('')
    try {
      if (getKasirToken()) {
        const res = await kasirApi.updateProduct(id, payload)
        setProducts((prev) => prev.map((item) => ((item.code || item.sku) === id ? res.data : item)))
      } else if (KASIR_API_CONFIG.allowOfflineFallback) {
        setProducts((prev) => prev.map((item) => ((item.code || item.sku) === id ? { ...item, ...payload } : item)))
      }
      setEditTarget(null)
      showToast(`Stok & harga "${payload.name}" diperbarui`)
    } catch (error) {
      if (error?.isNetworkError && KASIR_API_CONFIG.allowOfflineFallback) {
        setProducts((prev) => prev.map((item) => ((item.code || item.sku) === id ? { ...item, ...payload } : item)))
        setEditTarget(null)
        showToast(`Perubahan disimpan lokal`)
      } else {
        setErr(error?.message || 'Gagal memperbarui barang.')
      }
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'w-full bg-surface-container-low rounded-xl px-3.5 py-2.5 text-sm outline-none border border-outline-variant/20 focus:border-accent focus:ring-1 focus:ring-accent transition-all'
  const labelCls = 'flex flex-col gap-1 text-xs font-semibold text-on-surface'

  return (
    <div className="px-3 sm:px-6 py-5 flex flex-col gap-4 max-w-[1720px] mx-auto">
      {/* Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Total Barang (SKU)" value={stats.totalSku} />
        <StatCard label="Total Unit Fisik" value={`${stats.totalUnits} unit`} accent />
        <StatCard label="Stok Menipis" value={stats.lowCount} />
        <StatCard label="Stok Habis" value={stats.outCount} danger={stats.outCount > 0} />
      </div>

      {/* Toolbar */}
      <div className="bg-surface-container-lowest p-3.5 sm:p-4 rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
          <div className="flex items-center bg-surface-container-low rounded-xl px-3.5 py-2.5 flex-1 max-w-xl border border-outline-variant/20 focus-within:border-accent/60 transition-all">
            <span className="material-symbols-outlined text-[20px] text-on-surface-variant mr-2">search</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari nama barang, ID barang / barcode, merk, atau kelompok..."
              className="w-full bg-transparent outline-none text-sm placeholder:text-on-surface-variant/60"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-surface-container-low p-1 rounded-xl border border-outline-variant/20 overflow-x-auto">
              {['Semua', 'Tersedia', 'Menipis', 'Habis'].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${statusFilter === st ? 'bg-primary text-on-primary shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              onClick={openAdd}
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary font-bold text-xs sm:text-sm flex items-center gap-1.5 shadow-sm transition-all whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px]">add_box</span>
              Tambah Barang Baru
            </button>
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-0.5">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${cat === c ? 'bg-accent text-white shadow-sm' : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'}`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden flex flex-col gap-3">
        {filtered.length === 0 && (
          <div className="text-center text-on-surface-variant py-12 bg-surface-container-lowest rounded-2xl border border-outline-variant/30 text-sm">
            Barang tidak ditemukan.
          </div>
        )}
        {filtered.map((p) => {
          const s = Number(p.stock) || 0
          const key = p.code || p.sku
          return (
            <div key={key} className="bg-surface-container-lowest p-4 rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col gap-2.5">
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-on-surface">{p.name}</div>
                  <div className="text-[11px] text-on-surface-variant font-mono mt-0.5">
                    ID/Barcode: {p.barcode || key} {p.group_id ? `· Kel: ${p.group_id}` : ''}
                  </div>
                </div>
                <StockBadge stock={s} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-on-surface-variant">
                <span>Kategori: <strong className="text-on-surface">{p.category}</strong></span>
                {p.brand && <span>Merk: <strong className="text-on-surface">{p.brand}</strong></span>}
              </div>
              <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-surface-container-low/60 text-xs">
                <div><span className="text-on-surface-variant block text-[10px]">Harga Pokok</span><strong>{rp(p.cost_price || 0)}</strong></div>
                <div><span className="text-on-surface-variant block text-[10px]">Harga Jual</span><strong className="text-accent">{rp(p.price)}</strong></div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-outline-variant/20">
                <div className="flex items-center gap-1.5">
                  {STOCK_KASIR_CONFIG.allowQuickAdjust && (
                    <>
                      <button onClick={() => handleQuickAdjust(p, -1)} disabled={s <= 0} className="w-8 h-8 rounded-lg bg-surface-container-low hover:bg-surface-container flex items-center justify-center disabled:opacity-40">
                        <span className="material-symbols-outlined text-[16px]">remove</span>
                      </button>
                      <span className="w-8 text-center font-bold text-sm">{s}</span>
                      <button onClick={() => handleQuickAdjust(p, 1)} className="w-8 h-8 rounded-lg bg-surface-container-low hover:bg-surface-container flex items-center justify-center">
                        <span className="material-symbols-outlined text-[16px]">add</span>
                      </button>
                    </>
                  )}
                </div>
                <button onClick={() => openEdit(p)} className="px-3.5 py-2 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-bold">
                  Ubah Stok &amp; Harga
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-ink text-on-ink text-xs uppercase tracking-wider">
              <tr>
                {['Barang', 'ID / Barcode', 'Kelompok & Merk', 'Kategori', 'Harga Pokok', 'Harga Jual', 'Stok', 'Aksi'].map((h) => (
                  <th key={h} className="p-3.5 font-semibold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/15 text-sm">
              {filtered.length === 0 && (
                <tr><td colSpan="8" className="p-12 text-center text-on-surface-variant">Tidak ada data barang yang sesuai.</td></tr>
              )}
              {filtered.map((p) => {
                const s = Number(p.stock) || 0
                const key = p.code || p.sku
                return (
                  <tr key={key} className="hover:bg-surface-container-low/50 transition-colors">
                    <td className="p-3.5">
                      <div className="font-bold text-on-surface">{p.name}</div>
                      {p.size && p.size !== '-' && <div className="text-[11px] text-on-surface-variant">{p.size}</div>}
                    </td>
                    <td className="p-3.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-surface-container-low font-mono text-xs font-bold text-on-surface">
                        <span className="material-symbols-outlined text-[14px] text-accent">barcode</span>
                        {p.barcode || key}
                      </span>
                      {p.sku && p.sku !== (p.barcode || key) && <div className="text-[10px] text-on-surface-variant font-mono mt-0.5">SKU: {p.sku}</div>}
                    </td>
                    <td className="p-3.5 text-xs">
                      <div className="font-semibold text-on-surface">{p.brand || '-'}</div>
                      <div className="text-on-surface-variant font-mono">{p.group_id || 'Tanpa kelompok'}</div>
                    </td>
                    <td className="p-3.5 text-xs font-medium">{p.category}</td>
                    <td className="p-3.5 text-xs text-on-surface-variant whitespace-nowrap">{rp(p.cost_price || 0)}</td>
                    <td className="p-3.5 font-bold text-on-surface whitespace-nowrap">{rp(p.price)}</td>
                    <td className="p-3.5">
                      <div className="flex items-center gap-2">
                        {STOCK_KASIR_CONFIG.allowQuickAdjust && (
                          <div className="flex items-center bg-surface-container-low rounded-lg border border-outline-variant/25 p-0.5">
                            <button onClick={() => handleQuickAdjust(p, -1)} disabled={s <= 0} aria-label="Kurangi stok"
                              className="w-7 h-7 rounded-md hover:bg-surface-container flex items-center justify-center disabled:opacity-35">
                              <span className="material-symbols-outlined text-[16px]">remove</span>
                            </button>
                            <span className="w-9 text-center font-bold text-xs">{s}</span>
                            <button onClick={() => handleQuickAdjust(p, 1)} aria-label="Tambah stok"
                              className="w-7 h-7 rounded-md hover:bg-surface-container flex items-center justify-center">
                              <span className="material-symbols-outlined text-[16px]">add</span>
                            </button>
                          </div>
                        )}
                        <StockBadge stock={s} />
                      </div>
                    </td>
                    <td className="p-3.5">
                      <button onClick={() => openEdit(p)} className="px-3 py-1.5 rounded-xl bg-surface-container-low hover:bg-primary hover:text-on-primary text-xs font-semibold border border-outline-variant/25 transition-all whitespace-nowrap">
                        Kelola
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah Barang Baru */}
      {addOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-inverse-surface/60 backdrop-blur-sm" onClick={() => setAddOpen(false)}>
          <form onSubmit={submitAdd} onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-surface-container-lowest rounded-2xl shadow-2xl border border-outline-variant/30 flex flex-col max-h-[92dvh]">
            <div className="px-5 py-4 flex items-center justify-between border-b border-outline-variant/20">
              <div>
                <h2 className="text-base font-bold text-on-surface">Tambah Barang Baru</h2>
                <p className="text-xs text-on-surface-variant">Barcode barang otomatis diambil dari ID Barang</p>
              </div>
              <button type="button" onClick={() => setAddOpen(false)} className="w-8 h-8 rounded-lg hover:bg-surface-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid sm:grid-cols-2 gap-3.5">
              <label className={`${labelCls} sm:col-span-2`}>Nama Barang *
                <input className={inputCls} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Contoh: Meja Konsol Marmer" />
              </label>

              <label className={labelCls}>ID Barang (Sekaligus Barcode) *
                <input className={inputCls} required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Contoh: BRG-0015" />
                {form.code.trim() && (
                  <span className="text-[11px] text-accent font-mono flex items-center gap-1 mt-0.5">
                    <span className="material-symbols-outlined text-[14px]">barcode</span> Barcode: {form.code.trim()}
                  </span>
                )}
              </label>

              <label className={labelCls}>ID Kelompok
                <input className={inputCls} value={form.group_id} onChange={(e) => setForm({ ...form, group_id: e.target.value })} placeholder="Contoh: KLP-MJ-01" />
              </label>

              <label className={labelCls}>Kategori *
                <input list="quarza-categories" className={inputCls} required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Meja / Kursi / Sofa..." />
                <datalist id="quarza-categories">
                  {STOCK_KASIR_CONFIG.defaultCategories.map((c) => <option key={c} value={c} />)}
                </datalist>
              </label>

              <label className={labelCls}>Merk
                <input className={inputCls} value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Contoh: QUARZA Signature" />
              </label>

              <label className={labelCls}>Harga Pokok (Rp)
                <input className={inputCls} inputMode="numeric" value={form.cost_price}
                  onChange={(e) => { const n = parseRp(e.target.value); setForm({ ...form, cost_price: n ? n.toLocaleString('id-ID') : '' }) }}
                  placeholder="0" />
              </label>

              <label className={labelCls}>Harga Jual (Rp) *
                <input className={inputCls} required inputMode="numeric" value={form.price}
                  onChange={(e) => { const n = parseRp(e.target.value); setForm({ ...form, price: n ? n.toLocaleString('id-ID') : '' }) }}
                  placeholder="0" />
              </label>

              <label className={`${labelCls} sm:col-span-2`}>Jumlah / Kuantitas Awal *
                <input className={inputCls} type="number" min="0" required value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
              </label>

              {err && <p className="sm:col-span-2 text-error text-xs font-semibold">{err}</p>}
            </div>

            <div className="p-4 sm:p-5 flex gap-3 border-t border-outline-variant/20 bg-surface-container-low/40 rounded-b-2xl">
              <button type="button" onClick={() => setAddOpen(false)} className="flex-1 py-3 rounded-xl bg-surface-container hover:bg-surface-container-high font-semibold text-sm">Batal</button>
              <button type="submit" disabled={saving} className="flex-1 py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary font-bold text-sm shadow-sm disabled:opacity-60">
                {saving ? 'Menyimpan...' : 'Simpan Barang'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Kelola Stok & Ubah Harga */}
      {editTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-inverse-surface/60 backdrop-blur-sm" onClick={() => setEditTarget(null)}>
          <form onSubmit={submitEdit} onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-surface-container-lowest rounded-2xl shadow-2xl border border-outline-variant/30 flex flex-col max-h-[92dvh]">
            <div className="px-5 py-4 flex items-center justify-between border-b border-outline-variant/20">
              <div>
                <h2 className="text-base font-bold text-on-surface">Kelola Stok &amp; Harga</h2>
                <p className="text-xs text-on-surface-variant font-mono">ID / Barcode: {editTarget.barcode || editTarget.code || editTarget.sku}</p>
              </div>
              <button type="button" onClick={() => setEditTarget(null)} className="w-8 h-8 rounded-lg hover:bg-surface-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid sm:grid-cols-2 gap-3.5">
              <label className={`${labelCls} sm:col-span-2`}>Nama Barang
                <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>

              <label className={labelCls}>Jumlah Stok (Unit)
                <input className={inputCls} type="number" min="0" required value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
              </label>

              <label className={labelCls}>ID Kelompok
                <input className={inputCls} value={form.group_id} onChange={(e) => setForm({ ...form, group_id: e.target.value })} />
              </label>

              <label className={labelCls}>Kategori
                <input className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
              </label>

              <label className={labelCls}>Merk
                <input className={inputCls} value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
              </label>

              {STOCK_KASIR_CONFIG.allowPriceEdit && (
                <>
                  <label className={labelCls}>Harga Pokok (Rp)
                    <input className={inputCls} inputMode="numeric" value={form.cost_price}
                      onChange={(e) => { const n = parseRp(e.target.value); setForm({ ...form, cost_price: n ? n.toLocaleString('id-ID') : '' }) }} />
                  </label>
                  <label className={labelCls}>Harga Jual (Rp)
                    <input className={inputCls} required inputMode="numeric" value={form.price}
                      onChange={(e) => { const n = parseRp(e.target.value); setForm({ ...form, price: n ? n.toLocaleString('id-ID') : '' }) }} />
                  </label>
                </>
              )}

              {err && <p className="sm:col-span-2 text-error text-xs font-semibold">{err}</p>}
            </div>

            <div className="p-4 sm:p-5 flex gap-3 border-t border-outline-variant/20 bg-surface-container-low/40 rounded-b-2xl">
              <button type="button" onClick={() => setEditTarget(null)} className="flex-1 py-3 rounded-xl bg-surface-container hover:bg-surface-container-high font-semibold text-sm">Batal</button>
              <button type="submit" disabled={saving} className="flex-1 py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary font-bold text-sm shadow-sm disabled:opacity-60">
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-[120] px-4 py-3 rounded-xl bg-ink text-on-ink text-xs font-semibold shadow-xl border border-accent/40 flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px] text-success">check_circle</span>
          {toast}
        </div>
      )}
    </div>
  )
}

const StatCard = ({ label, value, accent, danger }) => (
  <div className="bg-surface-container-lowest p-4 sm:p-5 rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col justify-between">
    <span className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">{label}</span>
    <div className={`text-[22px] sm:text-[26px] font-bold mt-1 ${accent ? 'text-accent' : danger ? 'text-error' : 'text-on-surface'}`}>{value}</div>
  </div>
)

const StockBadge = ({ stock }) => {
  if (stock === 0) return <span className="px-2 py-0.5 rounded-full bg-error-container text-on-error-container text-[10px] font-bold">HABIS</span>
  if (stock <= STOCK_KASIR_CONFIG.lowStockThreshold) return <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-[10px] font-bold">MENIPIS</span>
  return <span className="px-2 py-0.5 rounded-full bg-success-container text-on-success-container text-[10px] font-bold">AMAN</span>
}
