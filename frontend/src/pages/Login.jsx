import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { Wifi, Eye, EyeOff, Lock, User, AlertCircle, CheckCircle2 } from 'lucide-react';

export default function Login() {
  const [form, setForm] = useState({ username: '', password: '' });
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [serverStatus, setServerStatus] = useState(null); // { ok, text }
  const { login } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const checkHealth = async () => {
      try {
        const res = await axios.get('/api/health', { timeout: 4000 });
        if (!active) return;
        if (res.data?.success && res.data?.service === 'broadcast-system-backend') {
          setServerStatus({ ok: true, text: `Server & MySQL (${res.data.dbName}) connected` });
        } else {
          setServerStatus({ ok: false, text: res.data?.message || 'Unexpected backend response on port 5000' });
        }
      } catch (err) {
        if (!active) return;
        const msg = err.response?.data?.message || (
          err.response?.status === 404
            ? 'Another service is occupying port 5000 (/api/health returned 404)'
            : 'Backend server unreachable on port 5000'
        );
        setServerStatus({ ok: false, text: msg });
      }
    };
    checkHealth();
    return () => { active = false; };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await login(form.username, form.password);
      if (result.success) {
        navigate('/');
      } else {
        setError(result.message || 'Invalid credentials');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Connection error. Please check if the server is running.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(135deg, #0a0f1e 0%, #0d1424 50%, #111827 100%)',
      padding: 20, position: 'relative', overflow: 'hidden'
    }}>
      {/* Background decorations */}
      {[...Array(5)].map((_, i) => (
        <div key={i} style={{
          position: 'absolute',
          width: `${200 + i * 100}px`, height: `${200 + i * 100}px`,
          borderRadius: '50%',
          border: '1px solid rgba(59,130,246,0.08)',
          top: `${10 + i * 15}%`, left: `${5 + i * 10}%`,
          animation: `spin ${15 + i * 5}s linear infinite`,
          pointerEvents: 'none'
        }} />
      ))}
      <div style={{
        position: 'absolute', top: '20%', right: '15%',
        width: 300, height: 300, borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(59,130,246,0.08) 0%, transparent 70%)',
        pointerEvents: 'none'
      }} />
      <div style={{
        position: 'absolute', bottom: '15%', left: '10%',
        width: 400, height: 400, borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(139,92,246,0.06) 0%, transparent 70%)',
        pointerEvents: 'none'
      }} />

      <div style={{ width: '100%', maxWidth: 440, position: 'relative', zIndex: 1 }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 40 }}>
          <div style={{
            width: 72, height: 72, borderRadius: 20,
            background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 20px', boxShadow: '0 20px 60px rgba(59,130,246,0.3)'
          }}>
            <Wifi size={36} color="#fff" />
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 800, color: '#f1f5f9', marginBottom: 8, letterSpacing: '-0.5px' }}>
            BroadcastHub
          </h1>
          <p style={{ color: '#64748b', fontSize: 15 }}>
            Centralized Digital Signage Management
          </p>
        </div>

        {/* Login Card */}
        <div style={{
          background: 'rgba(17,24,39,0.8)', backdropFilter: 'blur(20px)',
          border: '1px solid rgba(30,41,59,0.8)', borderRadius: 20,
          padding: 40, boxShadow: '0 25px 80px rgba(0,0,0,0.5)'
        }}>
          <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8, color: '#f1f5f9' }}>
            Administrator Login
          </h2>
          <p style={{ fontSize: 14, color: '#64748b', marginBottom: 20 }}>
            Sign in to manage your LED display network
          </p>

          {serverStatus && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '8px 12px', borderRadius: 8, marginBottom: 20,
              background: serverStatus.ok ? 'rgba(16,185,129,0.08)' : 'rgba(245,158,11,0.1)',
              border: `1px solid ${serverStatus.ok ? 'rgba(16,185,129,0.25)' : 'rgba(245,158,11,0.3)'}`,
              color: serverStatus.ok ? '#34d399' : '#fbbf24', fontSize: 12
            }}>
              {serverStatus.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
              <span>{serverStatus.text}</span>
            </div>
          )}

          {error && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '12px 16px', borderRadius: 10, marginBottom: 24,
              background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
              color: '#ef4444', fontSize: 14
            }}>
              <AlertCircle size={16} />
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: 20 }}>
              <label>Username</label>
              <div style={{ position: 'relative' }}>
                <User size={16} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 42 }}
                  type="text"
                  placeholder="Enter username"
                  value={form.username}
                  onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
                  required
                />
              </div>
            </div>

            <div style={{ marginBottom: 28 }}>
              <label>Password</label>
              <div style={{ position: 'relative' }}>
                <Lock size={16} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 42, paddingRight: 42 }}
                  type={showPass ? 'text' : 'password'}
                  placeholder="Enter password"
                  value={form.password}
                  onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPass(s => !s)}
                  style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                >
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-lg"
              style={{ width: '100%', justifyContent: 'center' }}
              disabled={loading}
            >
              {loading ? (
                <>
                  <div style={{ width: 18, height: 18, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                  Authenticating...
                </>
              ) : (
                <>
                  <Lock size={18} />
                  Sign In to Dashboard
                </>
              )}
            </button>
          </form>

          <div style={{
            marginTop: 28, padding: '14px 16px', borderRadius: 10,
            background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.2)'
          }}>
            <p style={{ fontSize: 12, color: '#64748b', marginBottom: 6, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Demo Credentials</p>
            <div style={{ display: 'flex', gap: 24 }}>
              <div>
                <span style={{ fontSize: 12, color: '#94a3b8' }}>Username: </span>
                <span style={{ fontSize: 13, color: '#3b82f6', fontWeight: 600, fontFamily: 'monospace' }}>admin</span>
              </div>
              <div>
                <span style={{ fontSize: 12, color: '#94a3b8' }}>Password: </span>
                <span style={{ fontSize: 13, color: '#3b82f6', fontWeight: 600, fontFamily: 'monospace' }}>admin123</span>
              </div>
            </div>
          </div>
        </div>

        <p style={{ textAlign: 'center', marginTop: 24, fontSize: 13, color: '#334155' }}>
          © 2025 BroadcastHub — Digital Signage Platform v1.0
        </p>
      </div>
    </div>
  );
}
