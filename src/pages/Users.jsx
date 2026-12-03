import { useEffect, useMemo, useState } from 'react'
import { USER_MGMT_CONFIG } from '../constants.js'
import { kasirApi } from '../services/api.js'

const EMPTY_USER = {
  role: 'sales',
  name: '',
  username: '',
  email: '',
  password: '',
  code: '',
  outlet_name: USER_MGMT_CONFIG.defaultOutletName,
}

const ROLE_LABEL = {
  admin: 'Admin',
  supervisor: 'Supervisor',
  cashier: 'Kasir',
  sales: 'Sales',
}

export default function Users() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [roleFilter, setRoleFilter] = useState('all') // all | sales | cashier | admin
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_USER)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [toast, setToast] = useState('')

  const showToast = (msg) => {
    setToast(msg)
    window.clearTimeout(showToast.t)
    showToast.t = window.setTimeout(() => setToast(''), 2800)
  }

  useEffect(() => {
    let active = true
    kasirApi.getUsers()
      .then((res) => {
        if (active && Array.isArray(res?.data)) setUsers(res.data)
      })
      .catch((error) => {
        if (active) setErr(error?.message || 'Gagal memuat daftar user.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const stats = useMemo(() => ({
    total: users.length,
    sales: users.filter((u) => u.role === 'sales').length,
    cashier: users.filter((u) => u.role === 'cashier' || u.role === 'supervisor').length,
  }), [users])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return users.filter((u) => {
      const matchRole = roleFilter === 'all' || u.role === roleFilter
      const hay = `${u.name} ${u.username || ''} ${u.email} ${u.code || ''}`.toLowerCase()
      return matchRole && (!term || hay.includes(term))
    })
  }, [users, q, roleFilter])

  const openCreate = () => {
    setEditing(null)
    setForm(EMPTY_USER)
    setErr('')
    setModalOpen(true)
  }

  const openEdit = (u) => {
    setEditing(u)
    setForm({
      role: u.role,
      name: u.name || '',
      username: u.username || '',
      email: u.email || '',
      password: '',
      code: u.code || '',
      outlet_name: u.outlet_name || USER_MGMT_CONFIG.defaultOutletName,
    })
    setErr('')
    setModalOpen(true)
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim() || !form.username.trim() || !form.email.trim()) {
      return setErr('Nama, username, dan email wajib diisi.')
    }
    if (!editing && form.password.length < USER_MGMT_CONFIG.minPasswordLength) {
      return setErr(`Password minimal ${USER_MGMT_CONFIG.minPasswordLength} karakter.`)
    }

    setSaving(true)
    setErr('')
    try {
      if (editing) {
        const payload = {
          name: form.name.trim(),
          username: form.username.trim(),
          email: form.email.trim(),
          role: form.role,
          code: form.code.trim(),
          outlet_name: form.outlet_name.trim(),
          ...(form.password ? { password: form.password } : {}),
        }
        const res = await kasirApi.updateUser(editing.id, payload)
        setUsers((prev) => prev.map((u) => (u.id === editing.id ? res.data : u)))
        showToast(`Akun "${res.data.name}" diperbarui`)
      } else {
        const res = await kasirApi.createUser({
          ...form,
          name: form.name.trim(),
          username: form.username.trim(),
          email: form.email.trim(),
          code: form.code.trim(),
          outlet_name: form.outlet_name.trim(),
          outlet_code: USER_MGMT_CONFIG.defaultOutletCode,
        })
        setUsers((prev) => [...prev, res.data])
        showToast(`User ${ROLE_LABEL[res.data.role]} "${res.data.name}" ditambahkan`)
      }
      setModalOpen(false)
    } catch (error) {
      setErr(error?.message || 'Gagal menyimpan data user.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (u) => {
    if (!window.confirm(`Hapus akun "${u.name}" (${u.email})?`)) return
    try {
      await kasirApi.deleteUser(u.id)
      setUsers((prev) => prev.filter((item) => item.id !== u.id))
      showToast(`Akun "${u.name}" dihapus`)
    } catch (error) {
      showToast(error?.message || 'Gagal menghapus akun.')
    }
  }

  const inputCls = 'w-full bg-surface-container-low rounded-xl px-3.5 py-2.5 text-sm outline-none border border-outline-variant/20 focus:border-accent focus:ring-1 focus:ring-accent transition-all'
  const labelCls = 'flex flex-col gap-1 text-xs font-semibold text-on-surface'

  return (
    <div className="px-3 sm:px-6 py-5 flex flex-col gap-4 max-w-[1720px] mx-auto">
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <StatCard label="Total Akun" value={stats.total} />
        <StatCard label="Akun Sales" value={stats.sales} accent />
        <StatCard label="Akun Kasir" value={stats.cashier} />
      </div>

      <div className="bg-surface-container-lowest p-3.5 sm:p-4 rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
        <div className="flex items-center bg-surface-container-low rounded-xl px-3.5 py-2.5 flex-1 max-w-xl border border-outline-variant/20 focus-within:border-accent/60 transition-all">
          <span className="material-symbols-outlined text-[20px] text-on-surface-variant mr-2">search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama, username, email, atau kode..."
            className="w-full bg-transparent outline-none text-sm placeholder:text-on-surface-variant/60" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-surface-container-low p-1 rounded-xl border border-outline-variant/20">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'sales', label: 'Sales' },
              { id: 'cashier', label: 'Kasir' },
              { id: 'admin', label: 'Admin' },
            ].map((r) => (
              <button key={r.id} onClick={() => setRoleFilter(r.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${roleFilter === r.id ? 'bg-primary text-on-primary shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}>
                {r.label}
              </button>
            ))}
          </div>
          <button onClick={openCreate}
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary font-bold text-xs sm:text-sm flex items-center gap-1.5 shadow-sm transition-all">
            <span className="material-symbols-outlined text-[18px]">person_add</span>
            Tambah User Sales / Kasir
          </button>
        </div>
      </div>

      <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-ink text-on-ink text-xs uppercase tracking-wider">
              <tr>
                {['Nama', 'Username / Email', 'Role', 'Kode', 'Cabang / Desk', 'Aksi'].map((h) => (
                  <th key={h} className="p-3.5 font-semibold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/15 text-sm">
              {loading && (
                <tr><td colSpan="6" className="p-10 text-center text-on-surface-variant">Memuat data user...</td></tr>
              )}
              {!loading && filtered.length === 0 && (
                <tr><td colSpan="6" className="p-10 text-center text-on-surface-variant">Tidak ada user ditemukan.</td></tr>
              )}
              {!loading && filtered.map((u) => (
                <tr key={u.id} className="hover:bg-surface-container-low/50 transition-colors">
                  <td className="p-3.5 font-bold text-on-surface">{u.name}</td>
                  <td className="p-3.5">
                    <div className="font-mono text-xs text-on-surface">{u.username || '-'}</div>
                    <div className="text-xs text-on-surface-variant">{u.email}</div>
                  </td>
                  <td className="p-3.5">
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      u.role === 'admin' ? 'bg-accent/20 text-accent' :
                        u.role === 'sales' ? 'bg-success-container text-on-success-container' :
                          'bg-secondary-container text-on-secondary-container'
                    }`}>
                      {ROLE_LABEL[u.role] || u.role}
                    </span>
                  </td>
                  <td className="p-3.5 text-xs font-semibold">{u.code}</td>
                  <td className="p-3.5 text-xs text-on-surface-variant">{u.outlet_name}</td>
                  <td className="p-3.5">
                    <div className="flex items-center gap-2">
                      <button onClick={() => openEdit(u)} className="px-3 py-1.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-xs font-semibold border border-outline-variant/25">
                        Edit
                      </button>
                      {u.username !== 'admin' && (
                        <button onClick={() => handleDelete(u)} className="px-3 py-1.5 rounded-xl text-error hover:bg-error-container/60 text-xs font-semibold">
                          Hapus
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-inverse-surface/60 backdrop-blur-sm" onClick={() => setModalOpen(false)}>
          <form onSubmit={submit} onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-surface-container-lowest rounded-2xl shadow-2xl border border-outline-variant/30 flex flex-col max-h-[92dvh]">
            <div className="px-5 py-4 flex items-center justify-between border-b border-outline-variant/20">
              <div>
                <h2 className="text-base font-bold text-on-surface">{editing ? 'Edit Akun User' : 'Tambah User Sales / Kasir'}</h2>
                <p className="text-xs text-on-surface-variant">Khusus administrator untuk mengelola akses portal</p>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="w-8 h-8 rounded-lg hover:bg-surface-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid sm:grid-cols-2 gap-3.5">
              {(!editing || editing.username !== 'admin') && (
                <label className={`${labelCls} sm:col-span-2`}>Role Akun *
                  <select className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                    <option value="sales">Sales (Portal Sales)</option>
                    <option value="cashier">Kasir (Terminal Kasir)</option>
                  </select>
                </label>
              )}

              <label className={`${labelCls} sm:col-span-2`}>Nama Lengkap *
                <input className={inputCls} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Contoh: Raka Pratama" />
              </label>

              <label className={labelCls}>Username *
                <input className={inputCls} required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="raka" />
              </label>

              <label className={labelCls}>Email *
                <input className={inputCls} required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="raka@quarza.id" />
              </label>

              <label className={labelCls}>Kata Sandi {editing ? '(Opsional)' : '*'}
                <input className={inputCls} type="password" required={!editing} value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder={editing ? 'Kosongkan jika tidak diubah' : 'Minimal 4 karakter'} />
              </label>

              <label className={labelCls}>Kode / Label
                <input className={inputCls} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder={form.role === 'cashier' ? 'Kasir 03' : 'Sales 05'} />
              </label>

              <label className={`${labelCls} sm:col-span-2`}>Cabang / Showroom Desk
                <input className={inputCls} value={form.outlet_name} onChange={(e) => setForm({ ...form, outlet_name: e.target.value })} />
              </label>

              {err && <p className="sm:col-span-2 text-error text-xs font-semibold">{err}</p>}
            </div>

            <div className="p-4 sm:p-5 flex gap-3 border-t border-outline-variant/20 bg-surface-container-low/40 rounded-b-2xl">
              <button type="button" onClick={() => setModalOpen(false)} className="flex-1 py-3 rounded-xl bg-surface-container hover:bg-surface-container-high font-semibold text-sm">Batal</button>
              <button type="submit" disabled={saving} className="flex-1 py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary font-bold text-sm shadow-sm disabled:opacity-60">
                {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Buat Akun'}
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

const StatCard = ({ label, value, accent }) => (
  <div className="bg-surface-container-lowest p-4 sm:p-5 rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col justify-between">
    <span className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">{label}</span>
    <div className={`text-[22px] sm:text-[26px] font-bold mt-1 ${accent ? 'text-accent' : 'text-on-surface'}`}>{value}</div>
  </div>
)
