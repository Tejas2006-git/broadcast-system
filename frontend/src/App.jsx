import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Login from './pages/Login';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Displays from './pages/Displays';
import MediaLibrary from './pages/MediaLibrary';
import CreateBroadcast from './pages/CreateBroadcast';
import BroadcastHistory from './pages/BroadcastHistory';
import Settings from './pages/Settings';
import DisplayPlayer from './pages/DisplayPlayer';
import ConnectTV from './pages/ConnectTV';
import ConnectedTVs from './pages/ConnectedTVs';
import TVReceiver from './pages/TVReceiver';
import TVPlayer from './pages/TVPlayer';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: '#0a0f1e' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: 48, height: 48, border: '3px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px' }} />
          <p style={{ color: '#94a3b8' }}>Loading...</p>
        </div>
      </div>
    );
  }
  return user ? children : <Navigate to="/login" replace />;
}

function AppRoutes() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/display/:displayId" element={<DisplayPlayer />} />
      <Route path="/tv" element={<TVReceiver />} />
      <Route path="/tv/:displayId" element={<TVReceiver />} />
      <Route path="/tv-player" element={<TVPlayer />} />
      <Route path="/tv-player/:displayId" element={<TVPlayer />} />
      <Route path="/" element={
        <ProtectedRoute>
          <Layout />
        </ProtectedRoute>
      }>
        <Route index element={<Dashboard />} />
        <Route path="connect-tv" element={<ConnectTV />} />
        <Route path="connected-tvs" element={<ConnectedTVs />} />
        <Route path="displays" element={<Displays />} />
        <Route path="media" element={<MediaLibrary />} />
        <Route path="broadcast" element={<CreateBroadcast />} />
        <Route path="history" element={<BroadcastHistory />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <style>{`
          @keyframes spin { to { transform: rotate(360deg); } }
          @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
          @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
          @keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
          
          :root {
            --bg-primary: #0a0f1e;
            --bg-secondary: #0d1424;
            --bg-card: #111827;
            --bg-card-hover: #1a2235;
            --border: #1e293b;
            --border-active: #334155;
            --text-primary: #f1f5f9;
            --text-secondary: #94a3b8;
            --text-muted: #64748b;
            --accent-blue: #3b82f6;
            --accent-purple: #8b5cf6;
            --accent-cyan: #06b6d4;
            --accent-green: #10b981;
            --accent-red: #ef4444;
            --accent-orange: #f59e0b;
            --accent-pink: #ec4899;
            --sidebar-width: 260px;
          }

          * { box-sizing: border-box; margin: 0; padding: 0; }
          html, body { height: 100%; }
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: var(--bg-primary); color: var(--text-primary); overflow-x: hidden; }
          
          ::-webkit-scrollbar { width: 6px; height: 6px; }
          ::-webkit-scrollbar-track { background: var(--bg-secondary); }
          ::-webkit-scrollbar-thumb { background: var(--border-active); border-radius: 3px; }
          ::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }

          .fade-in { animation: fadeIn 0.3s ease-out; }

          .btn {
            display: inline-flex; align-items: center; gap: 8px;
            padding: 10px 20px; border-radius: 8px; border: none;
            font-size: 14px; font-weight: 500; cursor: pointer;
            transition: all 0.2s; white-space: nowrap;
          }
          .btn-primary { background: linear-gradient(135deg, #3b82f6, #6366f1); color: #fff; }
          .btn-primary:hover { background: linear-gradient(135deg, #2563eb, #4f46e5); transform: translateY(-1px); box-shadow: 0 4px 15px rgba(59,130,246,0.3); }
          .btn-secondary { background: var(--bg-card); color: var(--text-secondary); border: 1px solid var(--border); }
          .btn-secondary:hover { background: var(--bg-card-hover); color: var(--text-primary); border-color: var(--border-active); }
          .btn-danger { background: rgba(239,68,68,0.15); color: #ef4444; border: 1px solid rgba(239,68,68,0.3); }
          .btn-danger:hover { background: rgba(239,68,68,0.25); }
          .btn-success { background: linear-gradient(135deg, #10b981, #059669); color: #fff; }
          .btn-success:hover { background: linear-gradient(135deg, #059669, #047857); transform: translateY(-1px); box-shadow: 0 4px 15px rgba(16,185,129,0.3); }
          .btn-sm { padding: 6px 12px; font-size: 13px; }
          .btn-lg { padding: 14px 28px; font-size: 16px; }
          .btn:disabled { opacity: 0.5; cursor: not-allowed; transform: none !important; }

          .card {
            background: var(--bg-card); border: 1px solid var(--border);
            border-radius: 12px; padding: 24px;
            transition: border-color 0.2s;
          }
          .card:hover { border-color: var(--border-active); }

          .input {
            width: 100%; padding: 10px 14px;
            background: var(--bg-secondary); border: 1px solid var(--border);
            border-radius: 8px; color: var(--text-primary); font-size: 14px;
            transition: border-color 0.2s, box-shadow 0.2s;
            outline: none;
          }
          .input:focus { border-color: var(--accent-blue); box-shadow: 0 0 0 3px rgba(59,130,246,0.1); }
          .input::placeholder { color: var(--text-muted); }

          .select {
            width: 100%; padding: 10px 14px;
            background: var(--bg-secondary); border: 1px solid var(--border);
            border-radius: 8px; color: var(--text-primary); font-size: 14px;
            outline: none; cursor: pointer;
            transition: border-color 0.2s;
          }
          .select:focus { border-color: var(--accent-blue); }

          .badge {
            display: inline-flex; align-items: center; gap: 4px;
            padding: 3px 10px; border-radius: 20px; font-size: 12px; font-weight: 500;
          }
          .badge-online { background: rgba(16,185,129,0.15); color: #10b981; border: 1px solid rgba(16,185,129,0.3); }
          .badge-offline { background: rgba(100,116,139,0.15); color: #64748b; border: 1px solid rgba(100,116,139,0.3); }
          .badge-active { background: rgba(59,130,246,0.15); color: #3b82f6; border: 1px solid rgba(59,130,246,0.3); }
          .badge-scheduled { background: rgba(245,158,11,0.15); color: #f59e0b; border: 1px solid rgba(245,158,11,0.3); }
          .badge-completed { background: rgba(16,185,129,0.15); color: #10b981; border: 1px solid rgba(16,185,129,0.3); }
          .badge-failed { background: rgba(239,68,68,0.15); color: #ef4444; border: 1px solid rgba(239,68,68,0.3); }
          .badge-stopped { background: rgba(100,116,139,0.15); color: #94a3b8; border: 1px solid rgba(100,116,139,0.3); }

          .table { width: 100%; border-collapse: collapse; }
          .table th { 
            padding: 12px 16px; text-align: left; font-size: 12px; font-weight: 600;
            color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em;
            border-bottom: 1px solid var(--border); background: rgba(255,255,255,0.02);
          }
          .table td { 
            padding: 14px 16px; font-size: 14px; color: var(--text-secondary);
            border-bottom: 1px solid rgba(30,41,59,0.5);
          }
          .table tr:hover td { background: rgba(255,255,255,0.02); color: var(--text-primary); }
          .table tr:last-child td { border-bottom: none; }

          .modal-overlay {
            position: fixed; inset: 0; background: rgba(0,0,0,0.7); backdrop-filter: blur(4px);
            z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 20px;
          }
          .modal {
            background: var(--bg-card); border: 1px solid var(--border); border-radius: 16px;
            padding: 32px; max-width: 560px; width: 100%; max-height: 90vh; overflow-y: auto;
            animation: fadeIn 0.2s ease-out;
          }
          .modal-title { font-size: 20px; font-weight: 600; margin-bottom: 24px; }

          label { display: block; font-size: 13px; font-weight: 500; color: var(--text-secondary); margin-bottom: 6px; }

          .page-title { font-size: 24px; font-weight: 700; margin-bottom: 4px; }
          .page-subtitle { font-size: 14px; color: var(--text-muted); margin-bottom: 24px; }

          .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
          .dot-online { background: #10b981; box-shadow: 0 0 6px #10b981; }
          .dot-offline { background: #64748b; }
          .dot-active { background: #3b82f6; animation: pulse 2s infinite; }

          .grid { display: grid; gap: 20px; }
          .grid-2 { grid-template-columns: repeat(2, 1fr); }
          .grid-3 { grid-template-columns: repeat(3, 1fr); }
          .grid-4 { grid-template-columns: repeat(4, 1fr); }

          @media (max-width: 1024px) { .grid-4 { grid-template-columns: repeat(2, 1fr); } .grid-3 { grid-template-columns: repeat(2, 1fr); } }
          @media (max-width: 640px) { .grid-4, .grid-3, .grid-2 { grid-template-columns: 1fr; } }

          .toast {
            position: fixed; bottom: 24px; right: 24px; z-index: 9999;
            padding: 14px 20px; border-radius: 10px; font-size: 14px;
            display: flex; align-items: center; gap: 10px; min-width: 300px;
            animation: fadeIn 0.3s ease-out; box-shadow: 0 10px 40px rgba(0,0,0,0.3);
          }
          .toast-success { background: rgba(16,185,129,0.9); color: #fff; border: 1px solid rgba(16,185,129,0.5); }
          .toast-error { background: rgba(239,68,68,0.9); color: #fff; border: 1px solid rgba(239,68,68,0.5); }
          .toast-info { background: rgba(59,130,246,0.9); color: #fff; border: 1px solid rgba(59,130,246,0.5); }
        `}</style>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
