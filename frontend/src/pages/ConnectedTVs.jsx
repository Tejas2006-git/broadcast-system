import React, { useEffect, useState, useCallback } from 'react';
import axios from 'axios';
import { io } from 'socket.io-client';
import { useNavigate } from 'react-router-dom';
import {
  Tv, Wifi, WifiOff, Power, RotateCcw, Send, CheckSquare, Square,
  ExternalLink, RefreshCw, Plus, X, Image, Film, FileText
} from 'lucide-react';
import { SOCKET_URL as API } from '../utils/api';

function Toast({ msg, type, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [onClose]);
  return (
    <div className={`toast toast-${type}`}>
      <span style={{ flex: 1 }}>{msg}</span>
      <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
        <X size={16} />
      </button>
    </div>
  );
}

export default function ConnectedTVs() {
  const navigate = useNavigate();
  const [tvs, setTvs] = useState([]);
  const [mediaList, setMediaList] = useState([]);
  const [selectedTvIds, setSelectedTvIds] = useState([]);
  const [selectedMediaId, setSelectedMediaId] = useState('');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [sending, setSending] = useState(false);
  const [deliveryReport, setDeliveryReport] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const fetchData = useCallback(async () => {
    try {
      const [tvRes, mediaRes] = await Promise.all([
        axios.get('/api/tv/connected'),
        axios.get('/api/media')
      ]);
      if (tvRes.data?.success) setTvs(tvRes.data.data);
      if (mediaRes.data?.success) setMediaList(mediaRes.data.data);
    } catch {
      showToast('Failed to load connected TVs', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const socket = io(API, { transports: ['websocket', 'polling'] });
    socket.emit('join-admin');
    socket.on('tv-paired', (payload) => {
      showToast(`New TV paired: ${payload?.display?.name || 'Smart TV'}`);
      fetchData();
    });
    socket.on('display-status-change', () => fetchData());
    socket.on('stats-update-needed', () => fetchData());
    socket.on('broadcast-delivery-update', (ack) => {
      setDeliveryReport((prev) =>
        prev.map((item) =>
          item.displayId === ack.displayId
            ? { ...item, delivered: ack.status === 'playing', status: ack.status, error: ack.error || null }
            : item
        )
      );
      if (ack.status === 'failed') {
        showToast(`${ack.displayId} playback failed: ${ack.error || 'Error'}`, 'error');
      }
      fetchData();
    });
    return () => socket.disconnect();
  }, [fetchData]);

  const toggleTvSelection = (displayId) => {
    setSelectedTvIds((prev) =>
      prev.includes(displayId) ? prev.filter((id) => id !== displayId) : [...prev, displayId]
    );
  };

  const selectAllOnline = () => {
    const onlineIds = tvs.filter((t) => t.status === 'online').map((t) => t.display_id);
    if (onlineIds.length > 0) {
      setSelectedTvIds(onlineIds);
    } else {
      setSelectedTvIds(tvs.map((t) => t.display_id));
    }
  };

  const selectAllTvs = () => {
    if (selectedTvIds.length === tvs.length) {
      setSelectedTvIds([]);
    } else {
      setSelectedTvIds(tvs.map((t) => t.display_id));
    }
  };

  const handleDisconnect = async (tv) => {
    try {
      const res = await axios.post(`/api/tv/${tv.id}/disconnect`);
      if (res.data?.success) {
        showToast(res.data.message);
        fetchData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to disconnect TV', 'error');
    }
  };

  const handleReconnect = async (tv) => {
    try {
      const res = await axios.post(`/api/tv/${tv.id}/reconnect`);
      if (res.data?.success) {
        showToast(res.data.message);
        fetchData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to reconnect TV', 'error');
    }
  };

  const handleQuickBroadcast = async (e) => {
    e.preventDefault();
    if (selectedTvIds.length === 0) {
      showToast('Select at least one TV to broadcast to', 'error');
      return;
    }
    if (!selectedMediaId) {
      showToast('Select an image, video, or announcement to broadcast', 'error');
      return;
    }

    const mediaObj = mediaList.find((m) => String(m.id) === String(selectedMediaId));
    const title = broadcastTitle.trim() || `TV Broadcast: ${mediaObj?.original_name || 'Media'}`;

    setSending(true);
    try {
      const res = await axios.post('/api/broadcasts', {
        title,
        broadcast_type: 'group',
        mediaId: Number(selectedMediaId),
        displayIds: selectedTvIds
      });
      if (res.data?.success) {
        const results = res.data.data?.deliveryResults || [];
        setDeliveryReport(results);
        const liveCount = results.filter((r) => r.delivered).length;
        const queuedCount = results.length - liveCount;
        if (queuedCount > 0 && liveCount === 0) {
          showToast(`Broadcast queued for ${queuedCount} offline TV(s) — will play automatically on reconnect`);
        } else if (queuedCount > 0) {
          showToast(`Delivered live to ${liveCount} TV(s); ${queuedCount} offline TV(s) queued`);
        } else {
          showToast(`Broadcast delivered live to ${liveCount} selected TV(s)!`);
        }
        setBroadcastTitle('');
        fetchData();
      } else {
        showToast(res.data?.message || 'Broadcast failed', 'error');
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to send broadcast', 'error');
    } finally {
      setSending(false);
    }
  };

  const onlineCount = tvs.filter((t) => t.status === 'online').length;
  const offlineCount = tvs.length - onlineCount;

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Tv size={26} color="#3b82f6" />
            Connected TVs
          </h1>
          <p className="page-subtitle">
            Monitor paired LED TVs, manage connections, and send real-time broadcasts to selected screens
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn-secondary" onClick={fetchData}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button className="btn btn-primary" onClick={() => navigate('/connect-tv')}>
            <Plus size={16} /> Connect New TV
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-3" style={{ marginBottom: 24 }}>
        <div className="card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 42, height: 42, borderRadius: 10, background: 'rgba(59,130,246,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Tv size={20} color="#3b82f6" />
          </div>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{tvs.length}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Total Registered TVs</div>
          </div>
        </div>
        <div className="card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 42, height: 42, borderRadius: 10, background: 'rgba(16,185,129,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Wifi size={20} color="#10b981" />
          </div>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#10b981' }}>{onlineCount}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Online Now</div>
          </div>
        </div>
        <div className="card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 42, height: 42, borderRadius: 10, background: 'rgba(100,116,139,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <WifiOff size={20} color="#64748b" />
          </div>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#64748b' }}>{offlineCount}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Offline</div>
          </div>
        </div>
      </div>

      {/* Quick Broadcast to Selected Connected TVs */}
      <form onSubmit={handleQuickBroadcast} className="card" style={{
        marginBottom: 24,
        background: 'linear-gradient(135deg, rgba(59,130,246,0.08), rgba(139,92,246,0.06))',
        border: '1px solid rgba(59,130,246,0.25)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 700 }}>Broadcast to Selected TVs</h3>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {selectedTvIds.length === 0
                ? 'Check one or more TVs below, choose media, and click Send Broadcast'
                : `Sending only to ${selectedTvIds.length} selected TV(s): ${selectedTvIds.join(', ')}`}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={selectAllOnline}>
              Select Online TVs ({onlineCount})
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={selectAllTvs}>
              {selectedTvIds.length === tvs.length ? 'Clear Selection' : `Select All (${tvs.length})`}
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr auto', gap: 12, alignItems: 'end' }}>
          <div>
            <label style={{ fontSize: 12 }}>Select Media (Image, Video, PDF, Announcement)</label>
            <select
              className="input"
              value={selectedMediaId}
              onChange={(e) => setSelectedMediaId(e.target.value)}
              required
            >
              <option value="">-- Choose content from Media Library --</option>
              {mediaList.map((m) => (
                <option key={m.id} value={m.id}>
                  [{m.file_type.toUpperCase()}] {m.original_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ fontSize: 12 }}>Broadcast Title (Optional)</label>
            <input
              className="input"
              placeholder="e.g. Morning Campus Notice"
              value={broadcastTitle}
              onChange={(e) => setBroadcastTitle(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={sending || selectedTvIds.length === 0}>
            <Send size={15} /> {sending ? 'Sending...' : 'Send Broadcast'}
          </button>
        </div>

        {deliveryReport.length > 0 && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(59,130,246,0.2)', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {deliveryReport.map((r) => (
              <span
                key={r.displayId}
                style={{
                  fontSize: 12, padding: '4px 10px', borderRadius: 8,
                  background: r.status === 'failed' ? 'rgba(239,68,68,0.15)' : r.delivered ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.15)',
                  color: r.status === 'failed' ? '#f87171' : r.delivered ? '#34d399' : '#fbbf24',
                  border: `1px solid ${r.status === 'failed' ? 'rgba(239,68,68,0.3)' : r.delivered ? 'rgba(16,185,129,0.3)' : 'rgba(245,158,11,0.3)'}`
                }}
              >
                <strong>{r.displayId}</strong>: {r.status === 'failed' ? `Failed (${r.error || 'error'})` : r.delivered ? 'Playing Live' : 'Queued (Offline)'}
              </span>
            ))}
          </div>
        )}
      </form>

      {/* Connected TVs Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 42 }}>
                  <button
                    type="button"
                    onClick={selectAllTvs}
                    style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', display: 'flex' }}
                    title="Select / Deselect All"
                  >
                    {selectedTvIds.length === tvs.length && tvs.length > 0 ? <CheckSquare size={18} color="#3b82f6" /> : <Square size={18} />}
                  </button>
                </th>
                <th>TV Name</th>
                <th>Device ID</th>
                <th>Location</th>
                <th>Status</th>
                <th>Current Content</th>
                <th>Connection Time</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Loading connected TVs...</td></tr>
              ) : tvs.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No TVs connected yet. Click "Connect New TV" to pair a screen.</td></tr>
              ) : tvs.map((tv) => {
                const isSelected = selectedTvIds.includes(tv.display_id);
                const connTime = tv.connected_at || tv.last_active;
                return (
                  <tr key={tv.id} style={{ background: isSelected ? 'rgba(59,130,246,0.06)' : undefined }}>
                    <td>
                      <button
                        type="button"
                        onClick={() => toggleTvSelection(tv.display_id)}
                        style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', display: 'flex' }}
                      >
                        {isSelected ? <CheckSquare size={18} color="#3b82f6" /> : <Square size={18} />}
                      </button>
                    </td>
                    <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span className={`dot dot-${tv.status}`} />
                        {tv.name}
                      </div>
                    </td>
                    <td>
                      <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#3b82f6', background: 'rgba(59,130,246,0.1)', padding: '3px 8px', borderRadius: 6 }}>
                        {tv.display_id}
                      </span>
                    </td>
                    <td style={{ fontSize: 13 }}>{tv.location || '—'}</td>
                    <td>
                      <span className={`badge badge-${tv.status}`}>
                        {tv.status === 'online' ? <Wifi size={10} /> : <WifiOff size={10} />}
                        {tv.status}
                      </span>
                      {!tv.is_active && (
                        <span style={{ marginLeft: 6, fontSize: 11, color: '#ef4444' }}>(Disabled)</span>
                      )}
                    </td>
                    <td style={{ fontSize: 13, color: tv.current_content_name ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                      {tv.current_content_name ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {tv.current_content_type === 'video' ? <Film size={13} color="#8b5cf6" /> : tv.current_content_type === 'image' ? <Image size={13} color="#3b82f6" /> : <FileText size={13} color="#10b981" />}
                          {tv.current_content_name}
                        </span>
                      ) : '— Waiting —'}
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {connTime ? new Date(connTime).toLocaleString() : 'Never'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        <a
                          href={`/tv/${tv.display_id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                          title="Open TV Receiver Screen"
                          style={{ textDecoration: 'none' }}
                        >
                          <ExternalLink size={13} />
                        </a>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDisconnect(tv)}
                          title="Disconnect TV"
                        >
                          <Power size={13} /> Disconnect
                        </button>
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() => handleReconnect(tv)}
                          title="Reconnect TV"
                        >
                          <RotateCcw size={13} /> Reconnect
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
