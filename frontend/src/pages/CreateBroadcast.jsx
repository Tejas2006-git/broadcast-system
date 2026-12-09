import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { io } from 'socket.io-client';
import {
  Radio, CheckSquare, Square, Image, Film, FileText,
  ChevronRight, ChevronLeft, Zap, Users, User, X, AlertCircle, CheckCircle
} from 'lucide-react';

import { SOCKET_URL as API, getMediaUrl, getDisplayPlayerUrl } from '../utils/api';
let socket = null;

function StepIndicator({ step, current }) {
  const done = current > step;
  const active = current === step;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{
        width: 32, height: 32, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 13, fontWeight: 700, border: '2px solid',
        borderColor: done ? '#10b981' : active ? '#3b82f6' : 'var(--border)',
        background: done ? '#10b981' : active ? 'rgba(59,130,246,0.15)' : 'transparent',
        color: done ? '#fff' : active ? '#3b82f6' : 'var(--text-muted)',
        transition: 'all 0.3s'
      }}>
        {done ? '✓' : step}
      </div>
    </div>
  );
}

export default function CreateBroadcast() {
  const [step, setStep] = useState(1);
  const [media, setMedia] = useState([]);
  const [displays, setDisplays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [broadcasting, setBroadcasting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  // Form state
  const [selectedMedia, setSelectedMedia] = useState(null);
  const [selectedDisplays, setSelectedDisplays] = useState([]);
  const [broadcastType, setBroadcastType] = useState('group');
  const [individualAssignments, setIndividualAssignments] = useState({});
  const [config, setConfig] = useState({
    title: '', startTime: '', endTime: '', duration: '', priority: 'normal', notes: ''
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [mediaRes, displayRes] = await Promise.all([
          axios.get('/api/media'),
          axios.get('/api/displays')
        ]);
        if (mediaRes.data.success) setMedia(mediaRes.data.data);
        if (displayRes.data.success) {
          const sorted = [...displayRes.data.data].sort((a, b) => {
            if (a.status === 'online' && b.status !== 'online') return -1;
            if (b.status === 'online' && a.status !== 'online') return 1;
            const aTv = a.display_id?.startsWith('TV');
            const bTv = b.display_id?.startsWith('TV');
            if (aTv && !bTv) return -1;
            if (bTv && !aTv) return 1;
            return (a.display_id || '').localeCompare(b.display_id || '');
          });
          setDisplays(sorted);
        }
      } catch (err) {
        setError('Failed to load data. Please check if the server is running.');
      } finally { setLoading(false); }
    };
    fetchData();

    socket = io(API, { transports: ['websocket', 'polling'] });
    socket.emit('join-admin');
    socket.on('broadcast-delivery-update', (ack) => {
      setResult((prev) => {
        if (!prev?.deliveryResults) return prev;
        if (ack.broadcastId && prev.broadcastId && ack.broadcastId !== prev.broadcastId) return prev;
        return {
          ...prev,
          deliveryResults: prev.deliveryResults.map((r) =>
            r.displayId === ack.displayId
              ? { ...r, delivered: ack.status === 'playing', status: ack.status, error: ack.error || null }
              : r
          )
        };
      });
    });
    return () => { if (socket) socket.disconnect(); };
  }, []);

  const toggleDisplay = (d) => {
    setSelectedDisplays(prev =>
      prev.find(x => x.id === d.id) ? prev.filter(x => x.id !== d.id) : [...prev, d]
    );
  };

  const selectAll = () => setSelectedDisplays([...displays]);
  const clearAll = () => setSelectedDisplays([]);

  const getMediaIcon = (type) => {
    if (type === 'image') return <Image size={18} color="#3b82f6" />;
    if (type === 'video') return <Film size={18} color="#8b5cf6" />;
    return <FileText size={18} color="#10b981" />;
  };

  const canProceed = () => {
    if (step === 1) return !!selectedMedia;
    if (step === 2) return selectedDisplays.length > 0;
    if (step === 3) {
      if (broadcastType === 'individual') {
        return selectedDisplays.every(d => individualAssignments[d.id]);
      }
      return true;
    }
    if (step === 4) return config.title.trim() !== '';
    return true;
  };

  const handleBroadcast = async () => {
    setError('');
    setBroadcasting(true);
    try {
      let payload = {
        title: config.title,
        broadcast_type: broadcastType,
        start_time: config.startTime ? new Date(config.startTime).toISOString() : null,
        end_time: config.endTime ? new Date(config.endTime).toISOString() : null,
        duration: config.duration || null,
        priority: config.priority,
        notes: config.notes
      };

      if (broadcastType === 'group') {
        payload.mediaId = selectedMedia.id;
        payload.displayIds = selectedDisplays.map(d => d.display_id);
      } else {
        payload.assignments = selectedDisplays.map(d => ({
          displayId: d.display_id,
          mediaId: individualAssignments[d.id].id
        }));
      }

      const res = await axios.post('/api/broadcasts', payload);

      if (res.data.success) {
        setResult(res.data.data);
        setStep(5);
      } else {
        setError(res.data.message || 'Broadcast failed');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to start broadcast. Please check server connection.');
    } finally { setBroadcasting(false); }
  };

  const reset = () => {
    setStep(1); setSelectedMedia(null); setSelectedDisplays([]);
    setBroadcastType('group'); setIndividualAssignments({});
    setConfig({ title: '', startTime: '', endTime: '', duration: '', priority: 'normal', notes: '' });
    setResult(null); setError('');
  };

  if (loading) return (
    <div style={{ padding: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ width: 48, height: 48, border: '3px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px' }} />
        <p style={{ color: 'var(--text-muted)' }}>Loading broadcast manager...</p>
      </div>
    </div>
  );

  const steps = ['Select Media', 'Select Displays', 'Broadcast Type', 'Configure', 'Launch'];

  return (
    <div style={{ padding: 32 }} className="fade-in">
      <div style={{ marginBottom: 32 }}>
        <h1 className="page-title">Create Broadcast</h1>
        <p className="page-subtitle">Upload once, broadcast to multiple displays simultaneously</p>
      </div>

      {/* Step Progress */}
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 36, overflowX: 'auto', paddingBottom: 8 }}>
        {steps.map((label, i) => (
          <React.Fragment key={i}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, minWidth: 80 }}>
              <StepIndicator step={i + 1} current={step} />
              <span style={{ fontSize: 11, color: step === i + 1 ? '#3b82f6' : step > i + 1 ? '#10b981' : 'var(--text-muted)', fontWeight: step === i + 1 ? 600 : 400, textAlign: 'center' }}>
                {label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div style={{ flex: 1, height: 2, background: step > i + 1 ? '#10b981' : 'var(--border)', margin: '0 8px 20px', transition: 'background 0.3s', minWidth: 20 }} />
            )}
          </React.Fragment>
        ))}
      </div>

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 10, marginBottom: 20, background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', fontSize: 14 }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {/* ===== STEP 1: SELECT MEDIA ===== */}
      {step === 1 && (
        <div className="card">
          <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 6 }}>Step 1: Select Media Content</h3>
          <p style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 24 }}>Choose the content to broadcast to your displays</p>

          {media.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-muted)' }}>
              <Image size={48} style={{ opacity: 0.2, marginBottom: 16 }} />
              <p>No media found. Please upload files in the Media Library first.</p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14 }}>
              {media.map(item => {
                const isSelected = selectedMedia?.id === item.id;
                return (
                  <div key={item.id}
                    onClick={() => setSelectedMedia(item)}
                    style={{
                      border: `2px solid ${isSelected ? '#3b82f6' : 'var(--border)'}`,
                      borderRadius: 12, overflow: 'hidden', cursor: 'pointer',
                      background: isSelected ? 'rgba(59,130,246,0.08)' : 'var(--bg-secondary)',
                      transition: 'all 0.2s', transform: isSelected ? 'scale(1.02)' : 'scale(1)',
                      boxShadow: isSelected ? '0 0 0 3px rgba(59,130,246,0.2)' : 'none'
                    }}>
                    <div style={{ height: 120, background: '#0a0f1e', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                      {item.file_type === 'image' ? (
                        <img src={getMediaUrl(item.file_path)} alt={item.original_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { e.target.style.display = 'none'; }} />
                      ) : (
                        <div style={{ textAlign: 'center' }}>{getMediaIcon(item.file_type)}</div>
                      )}
                      {isSelected && (
                        <div style={{ position: 'absolute', top: 8, right: 8, width: 24, height: 24, borderRadius: '50%', background: '#3b82f6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <span style={{ color: '#fff', fontSize: 12 }}>✓</span>
                        </div>
                      )}
                    </div>
                    <div style={{ padding: '10px 12px' }}>
                      <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.original_name}</p>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                        {getMediaIcon(item.file_type)}
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'capitalize' }}>{item.file_type}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===== STEP 2: SELECT DISPLAYS ===== */}
      {step === 2 && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 4 }}>Step 2: Select Target Displays</h3>
              <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>{selectedDisplays.length} of {displays.length} displays selected</p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-secondary btn-sm" onClick={selectAll}>
                <CheckSquare size={14} /> Select All
              </button>
              <button className="btn btn-secondary btn-sm" onClick={clearAll}>
                <Square size={14} /> Clear All
              </button>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {displays.map(d => {
              const isSel = selectedDisplays.find(x => x.id === d.id);
              return (
                <div key={d.id} onClick={() => toggleDisplay(d)}
                  style={{
                    padding: '14px 16px', borderRadius: 10, cursor: 'pointer',
                    border: `2px solid ${isSel ? '#3b82f6' : 'var(--border)'}`,
                    background: isSel ? 'rgba(59,130,246,0.08)' : 'var(--bg-secondary)',
                    display: 'flex', alignItems: 'center', gap: 14, transition: 'all 0.2s'
                  }}>
                  <div style={{
                    width: 20, height: 20, borderRadius: 4,
                    border: `2px solid ${isSel ? '#3b82f6' : 'var(--border)'}`,
                    background: isSel ? '#3b82f6' : 'transparent',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                  }}>
                    {isSel && <span style={{ color: '#fff', fontSize: 11 }}>✓</span>}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{d.name}</span>
                      <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#3b82f6', background: 'rgba(59,130,246,0.12)', padding: '1px 6px', borderRadius: 4 }}>
                        {d.display_id}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{d.location || d.display_id}</div>
                  </div>
                  <span className={`badge badge-${d.status}`} style={{ fontSize: 10 }}>{d.status}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===== STEP 3: BROADCAST TYPE ===== */}
      {step === 3 && (
        <div className="card">
          <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Step 3: Broadcast Type</h3>
          <p style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 24 }}>Choose how content will be distributed to selected displays</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 24 }}>
            {[
              { type: 'group', icon: <Users size={28} />, title: 'Group Broadcast', desc: 'Send the same content to all selected displays simultaneously', color: '#3b82f6' },
              { type: 'individual', icon: <User size={28} />, title: 'Individual Broadcast', desc: 'Assign different content to each selected display', color: '#8b5cf6' }
            ].map(opt => (
              <div key={opt.type} onClick={() => setBroadcastType(opt.type)}
                style={{
                  padding: 24, borderRadius: 14, cursor: 'pointer',
                  border: `2px solid ${broadcastType === opt.type ? opt.color : 'var(--border)'}`,
                  background: broadcastType === opt.type ? `${opt.color}11` : 'var(--bg-secondary)',
                  transition: 'all 0.2s', textAlign: 'center'
                }}>
                <div style={{ color: broadcastType === opt.type ? opt.color : 'var(--text-muted)', marginBottom: 12 }}>{opt.icon}</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: broadcastType === opt.type ? 'var(--text-primary)' : 'var(--text-secondary)', marginBottom: 8 }}>{opt.title}</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{opt.desc}</div>
              </div>
            ))}
          </div>

          {/* Individual assignments */}
          {broadcastType === 'individual' && (
            <div>
              <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 16, color: '#8b5cf6' }}>Assign Content to Each Display</h4>
              <div style={{ display: 'grid', gap: 12 }}>
                {selectedDisplays.map(d => (
                  <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '14px 16px', background: 'var(--bg-secondary)', borderRadius: 10, border: '1px solid var(--border)' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{d.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{d.display_id}</div>
                    </div>
                    <ChevronRight size={16} color="var(--text-muted)" />
                    <select className="select" style={{ width: 240 }}
                      value={individualAssignments[d.id]?.id || ''}
                      onChange={e => {
                        const med = media.find(m => m.id === parseInt(e.target.value));
                        setIndividualAssignments(prev => ({ ...prev, [d.id]: med || null }));
                      }}>
                      <option value="">— Select content —</option>
                      {media.map(m => <option key={m.id} value={m.id}>{m.original_name}</option>)}
                    </select>
                    {individualAssignments[d.id] && <span style={{ color: '#10b981', fontSize: 18 }}>✓</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== STEP 4: CONFIGURE ===== */}
      {step === 4 && (
        <div className="card">
          <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Step 4: Configure Broadcast</h3>
          <p style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 24 }}>Set scheduling and priority settings</p>
          <div style={{ display: 'grid', gap: 20 }}>
            <div>
              <label>Broadcast Title *</label>
              <input className="input" placeholder="e.g. Morning Announcement - Nov 2025" value={config.title}
                onChange={e => setConfig(c => ({ ...c, title: e.target.value }))} />
            </div>
            <div className="grid grid-2">
              <div>
                <label>Start Date & Time</label>
                <input className="input" type="datetime-local" value={config.startTime}
                  onChange={e => setConfig(c => ({ ...c, startTime: e.target.value }))} />
                <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Leave blank to start immediately</p>
              </div>
              <div>
                <label>End Date & Time</label>
                <input className="input" type="datetime-local" value={config.endTime}
                  onChange={e => setConfig(c => ({ ...c, endTime: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-2">
              <div>
                <label>Duration (seconds)</label>
                <input className="input" type="number" placeholder="e.g. 30" value={config.duration}
                  onChange={e => setConfig(c => ({ ...c, duration: e.target.value }))} />
              </div>
              <div>
                <label>Priority</label>
                <select className="select" value={config.priority}
                  onChange={e => setConfig(c => ({ ...c, priority: e.target.value }))}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">🚨 Urgent</option>
                </select>
              </div>
            </div>
            <div>
              <label>Notes (optional)</label>
              <textarea className="input" placeholder="Additional notes for this broadcast..." value={config.notes}
                onChange={e => setConfig(c => ({ ...c, notes: e.target.value }))} rows={3} style={{ resize: 'vertical' }} />
            </div>

            {/* Summary box */}
            <div style={{ padding: 20, background: 'rgba(59,130,246,0.06)', borderRadius: 12, border: '1px solid rgba(59,130,246,0.2)' }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 14, color: '#3b82f6' }}>📋 Broadcast Summary</h4>
              <div style={{ display: 'grid', gap: 8 }}>
                {[
                  ['Content', selectedMedia?.original_name || '—'],
                  ['Type', broadcastType === 'group' ? 'Group Broadcast' : 'Individual Broadcast'],
                  ['Displays', `${selectedDisplays.length} display(s): ${selectedDisplays.map(d => d.display_id).join(', ')}`],
                  ['Priority', config.priority],
                  ['Schedule', config.startTime ? new Date(config.startTime).toLocaleString() : 'Immediate'],
                ].map(([key, val]) => (
                  <div key={key} style={{ display: 'flex', gap: 12 }}>
                    <span style={{ fontSize: 13, color: 'var(--text-muted)', width: 90, flexShrink: 0 }}>{key}</span>
                    <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>{val}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== STEP 5: SUCCESS ===== */}
      {step === 5 && result && (
        <div className="card" style={{ textAlign: 'center', padding: 60 }}>
          <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'rgba(16,185,129,0.15)', border: '3px solid #10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
            <CheckCircle size={40} color="#10b981" />
          </div>
          <h2 style={{ fontSize: 24, fontWeight: 800, color: '#10b981', marginBottom: 8 }}>Broadcast Started!</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 15, marginBottom: 32 }}>
            Content is now being delivered to {result.displayCount} display(s) in real-time
          </p>
          <div style={{ display: 'inline-grid', gap: 12, textAlign: 'left', background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 14, padding: 24, marginBottom: 32, minWidth: 360 }}>
            {[
              ['Broadcast ID', result.broadcastId],
              ['Title', result.broadcast?.title],
              ['Display Count', `${result.displayCount} display(s)`],
              ['Content', selectedMedia?.original_name],
              ['Status', result.status === 'active' ? '🟢 Live Now' : '🕐 Scheduled'],
              ['Type', broadcastType === 'group' ? '👥 Group Broadcast' : '👤 Individual Broadcast'],
            ].map(([key, val]) => (
              <div key={key} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                <span style={{ fontSize: 13, color: 'var(--text-muted)', width: 110, flexShrink: 0 }}>{key}</span>
                <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 600 }}>{val}</span>
              </div>
            ))}
          </div>

          <div style={{ padding: 16, background: 'rgba(59,130,246,0.08)', borderRadius: 10, border: '1px solid rgba(59,130,246,0.2)', marginBottom: 28, textAlign: 'left' }}>
            <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 8, fontWeight: 600 }}>📡 Live Delivery &amp; Playback Status:</p>
            <div style={{ display: 'grid', gap: 6 }}>
              {(result.deliveryResults || selectedDisplays.map(d => ({ displayId: d.display_id, displayName: d.name, status: 'pending' }))).map(d => (
                <div key={d.displayId} style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: 8, background: 'rgba(15,23,42,0.5)' }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#3b82f6' }}>{d.displayId}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>{d.displayName}</span>
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 600, color: d.status === 'failed' ? '#ef4444' : d.delivered ? '#10b981' : '#fbbf24' }}>
                    {d.status === 'failed' ? `Failed: ${d.error || 'Error'}` : d.delivered ? 'Playing Live' : (d.error || 'Queued (Offline)')}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
            <button className="btn btn-secondary" onClick={reset}>
              <Radio size={16} /> New Broadcast
            </button>
            <a href="/history" className="btn btn-primary" style={{ textDecoration: 'none' }}>
              View History
            </a>
          </div>
        </div>
      )}

      {/* Navigation Buttons */}
      {step < 5 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
          <button className="btn btn-secondary" onClick={() => setStep(s => Math.max(1, s - 1))} disabled={step === 1}>
            <ChevronLeft size={16} /> Back
          </button>
          {step < 4 ? (
            <button className="btn btn-primary" onClick={() => setStep(s => s + 1)} disabled={!canProceed()}>
              Next <ChevronRight size={16} />
            </button>
          ) : (
            <button className="btn btn-success btn-lg" onClick={handleBroadcast} disabled={broadcasting || !canProceed()}>
              {broadcasting ? (
                <>
                  <div style={{ width: 18, height: 18, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                  Broadcasting...
                </>
              ) : (
                <>
                  <Zap size={18} /> Start Broadcast
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
