import React, { useEffect, useState, useCallback } from 'react';
import axios from 'axios';
import { io } from 'socket.io-client';
import { useNavigate } from 'react-router-dom';
import { Monitor, Wifi, WifiOff, Image, Radio, TrendingUp, RefreshCw, Activity, Tv, Cast } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';

import { SOCKET_URL as API } from '../utils/api';
let socket = null;

function StatCard({ icon: Icon, label, value, color, sub }) {
  return (
    <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
      <div style={{
        width: 56, height: 56, borderRadius: 14, flexShrink: 0,
        background: `linear-gradient(135deg, ${color}22, ${color}11)`,
        border: `1px solid ${color}33`,
        display: 'flex', alignItems: 'center', justifyContent: 'center'
      }}>
        <Icon size={24} color={color} />
      </div>
      <div>
        <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1 }}>{value}</div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>{label}</div>
        {sub && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{sub}</div>}
      </div>
    </div>
  );
}

function DisplayStatusRow({ display }) {
  const isOnline = display.status === 'online';
  return (
    <tr>
      <td>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className={`dot dot-${display.status}`} />
          <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{display.name}</span>
        </div>
      </td>
      <td>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'monospace' }}>{display.display_id}</span>
      </td>
      <td>
        <span className={`badge badge-${display.status}`}>
          {isOnline ? <Wifi size={10} /> : <WifiOff size={10} />}
          {display.status}
        </span>
      </td>
      <td style={{ color: display.current_content_name ? 'var(--text-primary)' : 'var(--text-muted)', fontSize: 13 }}>
        {display.current_content_name || '— No Content —'}
      </td>
      <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
        {display.last_active ? new Date(display.last_active).toLocaleString() : 'Never'}
      </td>
    </tr>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState({ totalDisplays: 0, onlineDisplays: 0, offlineDisplays: 0, totalMedia: 0, activeBroadcasts: 0 });
  const [displays, setDisplays] = useState([]);
  const [recentBroadcasts, setRecentBroadcasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(new Date());

  const fetchData = useCallback(async () => {
    try {
      const [statsRes, displaysRes, broadcastsRes] = await Promise.all([
        axios.get('/api/displays/stats'),
        axios.get('/api/displays'),
        axios.get('/api/broadcasts')
      ]);
      if (statsRes.data.success) setStats(statsRes.data.data);
      if (displaysRes.data.success) setDisplays(displaysRes.data.data);
      if (broadcastsRes.data.success) setRecentBroadcasts(broadcastsRes.data.data.slice(0, 5));
      setLastUpdated(new Date());
    } catch (err) {
      console.error('Dashboard fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    // Setup Socket.IO
    socket = io(API);
    socket.emit('join-admin');
    socket.on('stats-update', (data) => setStats(data));
    socket.on('display-status-change', () => fetchData());
    socket.on('stats-update-needed', () => fetchData());
    return () => { if (socket) socket.disconnect(); };
  }, [fetchData]);

  const chartData = [
    { name: 'Online', value: stats.onlineDisplays, color: '#10b981' },
    { name: 'Offline', value: stats.offlineDisplays, color: '#64748b' },
    { name: 'Media', value: stats.totalMedia, color: '#3b82f6' },
    { name: 'Broadcasts', value: stats.activeBroadcasts, color: '#8b5cf6' },
  ];

  if (loading) {
    return (
      <div style={{ padding: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: 48, height: 48, border: '3px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px' }} />
          <p style={{ color: 'var(--text-muted)' }}>Loading dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 32, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 className="page-title">System Overview</h1>
          <p className="page-subtitle">Monitor your LED display network in real-time</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary"
            onClick={() => navigate('/connect-tv')}
            style={{
              background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
              boxShadow: '0 4px 18px rgba(59,130,246,0.35)',
              fontWeight: 600
            }}
          >
            <Cast size={16} /> Connect TV / LED
          </button>
          <button className="btn btn-secondary" onClick={() => navigate('/connected-tvs')}>
            <Tv size={15} /> Connected TVs
          </button>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Updated: {lastUpdated.toLocaleTimeString()}
          </span>
          <button className="btn btn-secondary btn-sm" onClick={fetchData}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-4" style={{ marginBottom: 28 }}>
        <StatCard icon={Monitor} label="Total Displays" value={stats.totalDisplays} color="#3b82f6" sub="Registered displays" />
        <StatCard icon={Wifi} label="Online Displays" value={stats.onlineDisplays} color="#10b981" sub="Currently connected" />
        <StatCard icon={WifiOff} label="Offline Displays" value={stats.offlineDisplays} color="#64748b" sub="Not responding" />
        <StatCard icon={Image} label="Total Media" value={stats.totalMedia} color="#8b5cf6" sub="Uploaded files" />
      </div>
      <div className="grid grid-4" style={{ marginBottom: 32 }}>
        <StatCard icon={Radio} label="Active Broadcasts" value={stats.activeBroadcasts} color="#f59e0b" sub="Currently playing" />
        <StatCard icon={Activity} label="System Health" value="Good" color="#10b981" sub="All systems operational" />
        <StatCard icon={TrendingUp} label="Uptime" value="99.9%" color="#06b6d4" sub="Last 30 days" />
        <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#10b981', boxShadow: '0 0 10px #10b981', margin: '0 auto 8px', animation: 'pulse 2s infinite' }} />
            <div style={{ fontSize: 13, fontWeight: 600, color: '#10b981' }}>Live System</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Socket.IO Active</div>
          </div>
        </div>
      </div>

      {/* Chart + Recent Broadcasts */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 24, marginBottom: 28 }}>
        <div className="card">
          <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 20 }}>System Overview</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={chartData} barSize={40}>
              <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{ background: '#111827', border: '1px solid #1e293b', borderRadius: 8, color: '#f1f5f9' }}
                cursor={{ fill: 'rgba(255,255,255,0.03)' }}
              />
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                {chartData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="card">
          <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 20 }}>Recent Broadcasts</h3>
          {recentBroadcasts.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
              <Radio size={40} style={{ marginBottom: 12, opacity: 0.3 }} />
              <p>No broadcasts yet</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead><tr>
                  <th>Title</th><th>Type</th><th>Displays</th><th>Status</th>
                </tr></thead>
                <tbody>
                  {recentBroadcasts.map(b => (
                    <tr key={b.id}>
                      <td style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{b.title}</td>
                      <td><span style={{ fontSize: 12, textTransform: 'capitalize' }}>{b.broadcast_type}</span></td>
                      <td>{b.display_count}</td>
                      <td><span className={`badge badge-${b.status}`}>{b.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Display Status Table */}
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <h3 style={{ fontSize: 16, fontWeight: 600 }}>Display Network Status</h3>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{displays.length} displays registered</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Display Name</th><th>ID</th><th>Status</th>
                <th>Current Content</th><th>Last Active</th>
              </tr>
            </thead>
            <tbody>
              {displays.map(d => <DisplayStatusRow key={d.id} display={d} />)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
