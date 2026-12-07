import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Monitor, Plus, Edit2, Trash2, Wifi, WifiOff, Eye, ToggleLeft, ToggleRight, X, MapPin } from 'lucide-react';
import { getDisplayPlayerUrl } from '../utils/api';

function Toast({ msg, type, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [onClose]);
  return <div className={`toast toast-${type}`}><span style={{ flex: 1 }}>{msg}</span><button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0 }}><X size={16} /></button></div>;
}

function DisplayModal({ display, onClose, onSave }) {
  const [form, setForm] = useState({
    display_id: display?.display_id || '',
    name: display?.name || '',
    location: display?.location || '',
    description: display?.description || '',
    is_active: display?.is_active !== undefined ? display.is_active : true
  });
  const [loading, setLoading] = useState(false);
  const isEdit = !!display;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (isEdit) {
        await axios.put(`/api/displays/${display.id}`, form);
      } else {
        await axios.post('/api/displays', form);
      }
      onSave();
      onClose();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save display');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <h3 className="modal-title" style={{ margin: 0 }}>{isEdit ? 'Edit Display' : 'Add New Display'}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div style={{ display: 'grid', gap: 16 }}>
            {!isEdit && (
              <div>
                <label>Display ID *</label>
                <input className="input" placeholder="e.g. LED12" value={form.display_id}
                  onChange={e => setForm(f => ({ ...f, display_id: e.target.value.toUpperCase() }))} required />
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Unique identifier (e.g. LED12). Used in display URL.</p>
              </div>
            )}
            <div>
              <label>Display Name *</label>
              <input className="input" placeholder="e.g. Main Lobby Display" value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required />
            </div>
            <div>
              <label>Location</label>
              <input className="input" placeholder="e.g. Building A, Floor 2" value={form.location}
                onChange={e => setForm(f => ({ ...f, location: e.target.value }))} />
            </div>
            <div>
              <label>Description</label>
              <textarea className="input" placeholder="Optional description..." value={form.description}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                rows={3} style={{ resize: 'vertical' }} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <label style={{ margin: 0 }}>Active Status</label>
              <button type="button" onClick={() => setForm(f => ({ ...f, is_active: !f.is_active }))}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: form.is_active ? '#10b981' : '#64748b' }}>
                {form.is_active ? <ToggleRight size={28} /> : <ToggleLeft size={28} />}
              </button>
              <span style={{ fontSize: 13, color: form.is_active ? '#10b981' : 'var(--text-muted)' }}>
                {form.is_active ? 'Active' : 'Inactive'}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12, marginTop: 28, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : (isEdit ? 'Save Changes' : 'Add Display')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ViewModal({ display, onClose }) {
  if (!display) return null;
  const rows = [
    ['Display ID', display.display_id], ['Name', display.name],
    ['Location', display.location || '—'], ['Description', display.description || '—'],
    ['Status', display.status], ['Active', display.is_active ? 'Yes' : 'No'],
    ['Current Content', display.current_content_name || 'None'],
    ['Last Active', display.last_active ? new Date(display.last_active).toLocaleString() : 'Never'],
    ['Player URL', getDisplayPlayerUrl(display.display_id)],
  ];
  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(59,130,246,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Monitor size={20} color="#3b82f6" />
            </div>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 600 }}>{display.name}</h3>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{display.display_id}</p>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          {rows.map(([key, val]) => (
            <div key={key} style={{ display: 'flex', borderBottom: '1px solid var(--border)', paddingBottom: 12 }}>
              <span style={{ fontSize: 13, color: 'var(--text-muted)', width: 140, flexShrink: 0 }}>{key}</span>
              <span style={{ fontSize: 13, color: 'var(--text-primary)', wordBreak: 'break-all' }}>{String(val)}</span>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 24, padding: 16, background: 'rgba(59,130,246,0.08)', borderRadius: 10, border: '1px solid rgba(59,130,246,0.2)' }}>
          <p style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Player URL — open in browser to view display content:</p>
          <code style={{ fontSize: 13, color: '#3b82f6' }}>{getDisplayPlayerUrl(display.display_id)}</code>
        </div>
        <button className="btn btn-secondary" style={{ marginTop: 20 }} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

export default function Displays() {
  const [displays, setDisplays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | 'add' | 'edit' | 'view'
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState(null);
  const [search, setSearch] = useState('');

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const fetchDisplays = async () => {
    try {
      const res = await axios.get('/api/displays');
      if (res.data.success) setDisplays(res.data.data);
    } catch (err) { showToast('Failed to load displays', 'error'); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchDisplays(); }, []);

  const handleDelete = async (d) => {
    if (!window.confirm(`Delete "${d.name}"? This cannot be undone.`)) return;
    try {
      await axios.delete(`/api/displays/${d.id}`);
      showToast(`${d.name} deleted`);
      fetchDisplays();
    } catch { showToast('Failed to delete display', 'error'); }
  };

  const handleToggleActive = async (d) => {
    try {
      await axios.put(`/api/displays/${d.id}`, { ...d, is_active: !d.is_active });
      showToast(`${d.name} ${!d.is_active ? 'activated' : 'deactivated'}`);
      fetchDisplays();
    } catch { showToast('Failed to update display', 'error'); }
  };

  const filtered = displays.filter(d =>
    d.name.toLowerCase().includes(search.toLowerCase()) ||
    d.display_id.toLowerCase().includes(search.toLowerCase()) ||
    (d.location || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      {modal === 'add' && <DisplayModal onClose={() => setModal(null)} onSave={() => { fetchDisplays(); showToast('Display added successfully'); }} />}
      {modal === 'edit' && selected && <DisplayModal display={selected} onClose={() => { setModal(null); setSelected(null); }} onSave={() => { fetchDisplays(); showToast('Display updated'); }} />}
      {modal === 'view' && selected && <ViewModal display={selected} onClose={() => { setModal(null); setSelected(null); }} />}

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 28, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 className="page-title">Display Management</h1>
          <p className="page-subtitle">Manage and monitor all LED display units</p>
        </div>
        <button className="btn btn-primary" onClick={() => setModal('add')}>
          <Plus size={16} /> Add Display
        </button>
      </div>

      {/* Stats row */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 24, flexWrap: 'wrap' }}>
        {[
          { label: 'Total', value: displays.length, color: '#3b82f6' },
          { label: 'Online', value: displays.filter(d => d.status === 'online').length, color: '#10b981' },
          { label: 'Offline', value: displays.filter(d => d.status === 'offline').length, color: '#64748b' },
          { label: 'Active', value: displays.filter(d => d.is_active).length, color: '#8b5cf6' },
        ].map(s => (
          <div key={s.label} style={{
            padding: '12px 20px', borderRadius: 10, background: 'var(--bg-card)',
            border: `1px solid ${s.color}22`, display: 'flex', gap: 10, alignItems: 'center'
          }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: s.color }} />
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{s.label}:</span>
            <span style={{ fontSize: 16, fontWeight: 700, color: s.color }}>{s.value}</span>
          </div>
        ))}
      </div>

      {/* Search */}
      <div style={{ marginBottom: 20 }}>
        <input
          className="input"
          style={{ maxWidth: 360 }}
          placeholder="🔍  Search by name, ID, or location..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      {/* Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Display</th>
                <th>ID</th>
                <th>Location</th>
                <th>Status</th>
                <th>Content</th>
                <th>Last Active</th>
                <th>Active</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Loading displays...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                  <Monitor size={40} style={{ opacity: 0.2, marginBottom: 12 }} /><br />No displays found
                </td></tr>
              ) : filtered.map(d => (
                <tr key={d.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(59,130,246,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <Monitor size={18} color="#3b82f6" />
                      </div>
                      <div>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 14 }}>{d.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>ID: {d.display_id}</div>
                      </div>
                    </div>
                  </td>
                  <td><code style={{ fontSize: 12, color: '#3b82f6', background: 'rgba(59,130,246,0.1)', padding: '2px 8px', borderRadius: 4 }}>{d.display_id}</code></td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                      <MapPin size={12} color="var(--text-muted)" />
                      {d.location || '—'}
                    </div>
                  </td>
                  <td>
                    <span className={`badge badge-${d.status}`}>
                      {d.status === 'online' ? <Wifi size={10} /> : <WifiOff size={10} />}
                      {d.status}
                    </span>
                  </td>
                  <td style={{ fontSize: 13, color: d.current_content_name ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                    {d.current_content_name || '— None —'}
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {d.last_active ? new Date(d.last_active).toLocaleString() : 'Never'}
                  </td>
                  <td>
                    <button onClick={() => handleToggleActive(d)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: d.is_active ? '#10b981' : '#64748b' }}>
                      {d.is_active ? <ToggleRight size={22} /> : <ToggleLeft size={22} />}
                    </button>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button className="btn btn-secondary btn-sm" title="View Details"
                        onClick={() => { setSelected(d); setModal('view'); }}>
                        <Eye size={14} />
                      </button>
                      <button className="btn btn-secondary btn-sm" title="Edit"
                        onClick={() => { setSelected(d); setModal('edit'); }}>
                        <Edit2 size={14} />
                      </button>
                      <button className="btn btn-danger btn-sm" title="Delete"
                        onClick={() => handleDelete(d)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ marginTop: 20, padding: 16, background: 'rgba(59,130,246,0.06)', border: '1px solid rgba(59,130,246,0.15)', borderRadius: 10 }}>
        <p style={{ fontSize: 13, color: '#94a3b8' }}>
          💡 <strong>Display Player URLs:</strong> Open <code style={{ color: '#3b82f6' }}>{getDisplayPlayerUrl('[DISPLAY_ID]')}</code> in a browser to simulate an LED display player (e.g. <code style={{ color: '#3b82f6' }}>/display/LED01</code>).
        </p>
      </div>
    </div>
  );
}
