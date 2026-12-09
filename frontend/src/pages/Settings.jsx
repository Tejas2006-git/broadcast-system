import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { Settings as SettingsIcon, Lock, User, Database, Info, ExternalLink, X, CheckCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BACKEND_URL } from '../utils/api';

function Toast({ msg, type, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [onClose]);
  return <div className={`toast toast-${type}`}><span style={{ flex: 1 }}>{msg}</span><button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={16} /></button></div>;
}

export default function Settings() {
  const { user } = useAuth();
  const [toast, setToast] = useState(null);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState('');
  const [displays, setDisplays] = useState([]);

  useEffect(() => {
    axios.get('/api/displays')
      .then(res => {
        if (res.data.success) {
          setDisplays(res.data.data);
        }
      })
      .catch(() => {});
  }, []);

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwError('New passwords do not match');
      return;
    }
    if (pwForm.newPassword.length < 6) {
      setPwError('Password must be at least 6 characters');
      return;
    }
    setPwLoading(true);
    try {
      const res = await axios.put('/api/auth/change-password', {
        currentPassword: pwForm.currentPassword,
        newPassword: pwForm.newPassword
      });
      if (res.data.success) {
        showToast('Password changed successfully');
        setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        setPwError(res.data.message);
      }
    } catch (err) {
      setPwError(err.response?.data?.message || 'Failed to change password');
    } finally { setPwLoading(false); }
  };

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div style={{ marginBottom: 32 }}>
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">System configuration and account management</p>
      </div>

      <div style={{ display: 'grid', gap: 24 }}>
        {/* Account Info */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <User size={20} color="#3b82f6" />
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>Account Information</h3>
          </div>
          <div style={{ display: 'grid', gap: 12 }}>
            {[
              ['Username', user?.username || 'admin'],
              ['Email', user?.email || 'admin@broadcastsystem.com'],
              ['Role', 'Administrator'],
              ['Access Level', 'Full Access'],
            ].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                <span style={{ fontSize: 13, color: 'var(--text-muted)', width: 140, flexShrink: 0 }}>{k}</span>
                <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>{v}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Change Password */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <Lock size={20} color="#8b5cf6" />
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>Change Password</h3>
          </div>
          {pwError && (
            <div style={{ padding: '10px 14px', borderRadius: 8, marginBottom: 16, background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', fontSize: 13 }}>
              {pwError}
            </div>
          )}
          <form onSubmit={handleChangePassword}>
            <div style={{ display: 'grid', gap: 16, maxWidth: 460 }}>
              <div>
                <label>Current Password</label>
                <input className="input" type="password" value={pwForm.currentPassword}
                  onChange={e => setPwForm(f => ({ ...f, currentPassword: e.target.value }))} required />
              </div>
              <div>
                <label>New Password</label>
                <input className="input" type="password" value={pwForm.newPassword}
                  onChange={e => setPwForm(f => ({ ...f, newPassword: e.target.value }))} required />
              </div>
              <div>
                <label>Confirm New Password</label>
                <input className="input" type="password" value={pwForm.confirmPassword}
                  onChange={e => setPwForm(f => ({ ...f, confirmPassword: e.target.value }))} required />
              </div>
              <div>
                <button type="submit" className="btn btn-primary" disabled={pwLoading}>
                  {pwLoading ? 'Updating...' : <><Lock size={15} /> Update Password</>}
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Display Player URLs */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <ExternalLink size={20} color="#10b981" />
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>Display Player URLs</h3>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
            Open these URLs in separate browser windows to simulate LED display screens. Each URL corresponds to one physical display.
          </p>
          <div style={{ display: 'grid', gap: 8 }}>
            {displays.map(d => {
              const url = `${window.location.origin}/display/${d.display_id}`;
              return (
                <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 14px', background: 'var(--bg-secondary)', borderRadius: 8, border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', width: 160 }}>{d.name} ({d.display_id})</span>
                  <code style={{ flex: 1, fontSize: 12, color: '#3b82f6' }}>{url}</code>
                  <a href={`/display/${d.display_id}`} target="_blank" rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
                    <ExternalLink size={12} /> Open
                  </a>
                </div>
              );
            })}
          </div>
        </div>

        {/* System Info */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <Database size={20} color="#f59e0b" />
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>System Information</h3>
          </div>
          <div style={{ display: 'grid', gap: 12 }}>
            {[
              ['Application', 'BroadcastHub v1.0'],
              ['Backend', 'Node.js + Express + Socket.IO'],
              ['Database', 'MySQL'],
              ['Frontend', 'React + Vite'],
              ['Real-time', 'Socket.IO WebSockets'],
              ['API Endpoint', `${BACKEND_URL}/api`],
              ['Socket Server', BACKEND_URL.replace(/^http/i, 'ws')],
            ].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                <span style={{ fontSize: 13, color: 'var(--text-muted)', width: 140, flexShrink: 0 }}>{k}</span>
                <span style={{ fontSize: 13, color: 'var(--text-primary)', fontFamily: v.startsWith('http') || v.startsWith('ws') ? 'monospace' : 'inherit' }}>{v}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Quick Reference */}
        <div className="card" style={{ background: 'linear-gradient(135deg, rgba(59,130,246,0.08), rgba(139,92,246,0.05))', border: '1px solid rgba(59,130,246,0.2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <Info size={20} color="#3b82f6" />
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>Quick Reference</h3>
          </div>
          <div style={{ display: 'grid', gap: 12 }}>
            {[
              ['Change Password', 'Use the form above to update administrator credentials'],
              ['Connect TV', 'Go to Connect TV / LED → Pair via pairing code or QR code'],
              ['Connected TVs', 'Go to Connected TVs → Manage, disconnect, reconnect & broadcast'],
              ['Upload Media', 'Go to Media Library → Upload or Drag & Drop'],
              ['Start Broadcast', 'Go to Create Broadcast → Follow 4-step wizard'],
              ['TV Receiver Mode', 'Open /tv on a Smart TV or browser to pair and receive content'],
            ].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <CheckCircle size={14} color="#10b981" style={{ marginTop: 2, flexShrink: 0 }} />
                <div>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{k}: </span>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{v}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
