import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { History, Eye, Trash2, StopCircle, RefreshCw, X, Monitor } from 'lucide-react';

function Toast({ msg, type, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [onClose]);
  return <div className={`toast toast-${type}`}><span style={{ flex: 1 }}>{msg}</span><button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={16} /></button></div>;
}

function DetailModal({ broadcastId, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    axios.get(`/api/broadcasts/${broadcastId}`)
      .then(res => { if (res.data.success) setData(res.data.data); })
      .finally(() => setLoading(false));
  }, [broadcastId]);

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 640 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <h3 style={{ fontSize: 18, fontWeight: 600 }}>Broadcast Details</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={20} /></button>
        </div>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <div style={{ width: 36, height: 36, border: '3px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 12px' }} />
          </div>
        ) : !data ? (
          <p style={{ color: 'var(--text-muted)' }}>Failed to load details</p>
        ) : (
          <>
            <div style={{ display: 'grid', gap: 12, marginBottom: 24 }}>
              {[
                ['Broadcast ID', data.broadcast_id],
                ['Title', data.title],
                ['Type', data.broadcast_type],
                ['Status', data.status],
                ['Priority', data.priority],
                ['Display Count', data.display_count],
                ['Start Time', data.start_time ? new Date(data.start_time).toLocaleString() : '—'],
                ['End Time', data.end_time ? new Date(data.end_time).toLocaleString() : '—'],
                ['Created', new Date(data.created_at).toLocaleString()],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-muted)', width: 130, flexShrink: 0 }}>{k}</span>
                  <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500, textTransform: 'capitalize' }}>{String(v || '—')}</span>
                </div>
              ))}
            </div>

            {data.playlistItems && data.playlistItems.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 10, color: '#8b5cf6' }}>
                  Ordered Playlist ({data.playlistItems.length} items · {data.loop_playlist ? 'Looping Enabled' : 'Play Once'})
                </h4>
                <div style={{ display: 'grid', gap: 6 }}>
                  {data.playlistItems.map((item, idx) => (
                    <div key={item.id || idx} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: 8 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#8b5cf6', fontFamily: 'monospace', minWidth: 24 }}>#{idx + 1}</span>
                      <span style={{ fontSize: 13, color: 'var(--text-primary)', flex: 1 }}>{item.media_name}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'capitalize' }}>
                        {item.file_type}{item.file_type !== 'video' ? ` · ${item.duration_seconds || data.image_duration || 10}s` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.assignments && data.assignments.length > 0 && (
              <>
                <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: '#3b82f6' }}>
                  <Monitor size={14} style={{ display: 'inline', marginRight: 6 }} />
                  Display Assignments ({data.assignments.length})
                </h4>
                <div style={{ display: 'grid', gap: 8 }}>
                  {data.assignments.map(a => (
                    <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 14px', background: 'var(--bg-secondary)', borderRadius: 8 }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{a.display_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{a.display_id}</div>
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{a.media_name}</span>
                      <span className={`badge badge-${a.status}`} style={{ fontSize: 10 }}>{a.status}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        <button className="btn btn-secondary" style={{ marginTop: 20 }} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

export default function BroadcastHistory() {
  const [broadcasts, setBroadcasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [viewId, setViewId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const fetchBroadcasts = async () => {
    try {
      const res = await axios.get('/api/broadcasts');
      if (res.data.success) setBroadcasts(res.data.data);
    } catch { showToast('Failed to load broadcasts', 'error'); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchBroadcasts(); }, []);

  const handleStop = async (b) => {
    if (!window.confirm(`Stop broadcast "${b.title}"?`)) return;
    try {
      await axios.put(`/api/broadcasts/${b.id}/stop`);
      showToast('Broadcast stopped');
      fetchBroadcasts();
    } catch { showToast('Failed to stop broadcast', 'error'); }
  };

  const handleDelete = async (b) => {
    if (!window.confirm(`Delete broadcast record "${b.title}"?`)) return;
    try {
      await axios.delete(`/api/broadcasts/${b.id}`);
      showToast('Broadcast deleted');
      fetchBroadcasts();
    } catch { showToast('Failed to delete', 'error'); }
  };

  const filtered = statusFilter === 'all' ? broadcasts : broadcasts.filter(b => b.status === statusFilter);
  const statusColors = { active: '#3b82f6', scheduled: '#f59e0b', completed: '#10b981', failed: '#ef4444', stopped: '#64748b' };

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      {viewId && <DetailModal broadcastId={viewId} onClose={() => setViewId(null)} />}

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 28, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 className="page-title">Broadcast History</h1>
          <p className="page-subtitle">Complete log of all broadcast activities</p>
        </div>
        <button className="btn btn-secondary" onClick={fetchBroadcasts}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* Stats */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
        {['all', 'active', 'scheduled', 'completed', 'stopped', 'failed'].map(s => {
          const count = s === 'all' ? broadcasts.length : broadcasts.filter(b => b.status === s).length;
          return (
            <button key={s}
              className={`btn btn-sm ${statusFilter === s ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter(s)}
              style={{ textTransform: 'capitalize' }}>
              {s === 'all' ? 'All' : s} ({count})
            </button>
          );
        })}
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Broadcast ID</th>
                <th>Title</th>
                <th>Type</th>
                <th>Displays</th>
                <th>Content</th>
                <th>Start Time</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Loading...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 60, color: 'var(--text-muted)' }}>
                  <History size={40} style={{ opacity: 0.2, marginBottom: 12 }} /><br />No broadcasts found
                </td></tr>
              ) : filtered.map(b => (
                <tr key={b.id}>
                  <td>
                    <code style={{ fontSize: 12, color: '#3b82f6', background: 'rgba(59,130,246,0.1)', padding: '2px 8px', borderRadius: 4 }}>
                      {b.broadcast_id}
                    </code>
                  </td>
                  <td style={{ fontWeight: 600, color: 'var(--text-primary)', maxWidth: 200 }}>
                    <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.title}</div>
                  </td>
                  <td>
                    <span style={{ fontSize: 12, textTransform: 'capitalize', padding: '2px 8px', borderRadius: 4, background: b.broadcast_type === 'group' ? 'rgba(59,130,246,0.1)' : 'rgba(139,92,246,0.1)', color: b.broadcast_type === 'group' ? '#3b82f6' : '#8b5cf6' }}>
                      {b.broadcast_type}
                    </span>
                  </td>
                  <td>
                    <div style={{ fontSize: 13 }}>
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{b.display_count}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 11, display: 'block', maxWidth: 150, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {b.display_ids || '—'}
                      </span>
                    </div>
                  </td>
                  <td style={{ fontSize: 13, maxWidth: 160 }}>
                    <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-secondary)' }}>
                      {b.media_name || '—'}
                    </div>
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                    {b.start_time ? new Date(b.start_time).toLocaleString() : '—'}
                  </td>
                  <td><span className={`badge badge-${b.status}`}>{b.status}</span></td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button className="btn btn-secondary btn-sm" title="View Details" onClick={() => setViewId(b.id)}>
                        <Eye size={13} />
                      </button>
                      {b.status === 'active' && (
                        <button className="btn btn-danger btn-sm" title="Stop Broadcast" onClick={() => handleStop(b)}>
                          <StopCircle size={13} />
                        </button>
                      )}
                      <button className="btn btn-danger btn-sm" title="Delete Record" onClick={() => handleDelete(b)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
