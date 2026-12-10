import React, { useEffect, useState, useRef } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';

import { SOCKET_URL as API, getMediaUrl } from '../utils/api';

export default function DisplayPlayer() {
  const { displayId } = useParams();
  const [display, setDisplay] = useState(null);
  const [content, setContent] = useState(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [time, setTime] = useState(new Date());
  const socketRef = useRef(null);
  const heartbeatRef = useRef(null);
  const reconnectRef = useRef(null);

  // Update clock
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch initial display info
  useEffect(() => {
    const fetchDisplay = async () => {
      try {
        const res = await axios.get(`/api/displays/player/${displayId}`);
        if (res.data.success) {
          const d = res.data.data;
          setDisplay(d);
          if (d.current_content_id && d.file_path) {
            setContent({
              mediaId: d.current_content_id,
              fileType: d.file_type,
              filePath: d.file_path,
              mimeType: d.mime_type,
              mediaName: d.content_name
            });
          }
        }
      } catch (err) {
        console.error('Failed to fetch display info:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchDisplay();
  }, [displayId]);

  // Socket.IO connection
  useEffect(() => {
    const connectSocket = () => {
      const socket = io(API, {
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 2000,
        transports: ['websocket', 'polling']
      });

      socket.on('connect_error', () => {
        if (typeof window !== 'undefined' && socket.io.uri !== window.location.origin) {
          socket.io.uri = window.location.origin;
        }
      });

      socketRef.current = socket;

      socket.on('connect', () => {
        console.log(`📺 Display ${displayId} connected to server`);
        setConnected(true);

        // Register this display
        socket.emit('register-display', { displayId });

        // Start heartbeat
        clearInterval(heartbeatRef.current);
        heartbeatRef.current = setInterval(() => {
          socket.emit('display-heartbeat', { displayId });
          // Also update status via HTTP as fallback
          axios.patch(`/api/displays/${displayId}/status`, { status: 'online', displayId }).catch(() => {});
        }, 15000);
      });

      socket.on('disconnect', () => {
        console.log(`❌ Display ${displayId} disconnected`);
        setConnected(false);
        clearInterval(heartbeatRef.current);
      });

      socket.on('content-update', (data) => {
        console.log('📡 Content update received:', data);
        if (data.displayId === displayId || !data.displayId) {
          if (data.action === 'stop' || data.mediaId === null) {
            setContent(null);
          } else {
            setContent({
              mediaId: data.mediaId,
              fileType: data.fileType,
              filePath: data.filePath,
              mimeType: data.mimeType,
              mediaName: data.mediaName || data.media_name,
              broadcastId: data.broadcastId
            });
          }
        }
      });

      socket.on('ping', (data) => {
        socket.emit('pong', { displayId, timestamp: data.timestamp });
      });
    };

    connectSocket();

    return () => {
      clearInterval(heartbeatRef.current);
      clearTimeout(reconnectRef.current);
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
      // Mark display offline
      axios.patch(`/api/displays/${displayId}/status`, { status: 'offline', displayId }).catch(() => {});
    };
  }, [displayId]);

  const formatTime = (d) => d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  const formatDate = (d) => d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  // Full black player screen
  return (
    <div style={{
      width: '100vw', height: '100vh', background: '#000',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      position: 'relative', overflow: 'hidden', userSelect: 'none'
    }}>
      {/* Loading state */}
      {loading && (
        <div style={{ textAlign: 'center', color: '#fff' }}>
          <div style={{ width: 48, height: 48, border: '3px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 20px' }} />
          <p style={{ fontSize: 18, color: '#94a3b8' }}>Initializing display...</p>
        </div>
      )}

      {/* No content / standby */}
      {!loading && !content && (
        <div style={{ textAlign: 'center', color: '#fff' }}>
          {/* Display ID badge */}
          <div style={{ marginBottom: 40 }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 10,
              padding: '10px 24px', borderRadius: 50,
              border: '1px solid rgba(59,130,246,0.4)',
              background: 'rgba(59,130,246,0.1)',
              marginBottom: 20
            }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: connected ? '#10b981' : '#ef4444', boxShadow: connected ? '0 0 8px #10b981' : 'none', animation: connected ? 'pulse 2s infinite' : 'none' }} />
              <span style={{ fontSize: 14, fontWeight: 600, letterSpacing: '0.08em', color: '#94a3b8' }}>
                {connected ? 'CONNECTED' : 'CONNECTING...'}
              </span>
            </div>
          </div>

          {/* Logo/Brand */}
          <div style={{ fontSize: 72, fontWeight: 800, letterSpacing: '-2px', marginBottom: 16 }}>
            <span style={{ background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              {displayId}
            </span>
          </div>

          <p style={{ fontSize: 20, color: '#475569', fontWeight: 500, marginBottom: 8 }}>
            {display?.name || `Display ${displayId}`}
          </p>
          <p style={{ fontSize: 14, color: '#334155', marginBottom: 48 }}>
            {display?.location || 'Waiting for broadcast content...'}
          </p>

          {/* Clock */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 64, fontWeight: 300, letterSpacing: '0.05em', color: '#1e293b', marginBottom: 8, fontFamily: 'monospace' }}>
              {formatTime(time)}
            </div>
            <div style={{ fontSize: 18, color: '#1e293b', letterSpacing: '0.02em' }}>
              {formatDate(time)}
            </div>
          </div>

          {/* BroadcastHub branding */}
          <div style={{ position: 'absolute', bottom: 24, left: '50%', transform: 'translateX(-50%)' }}>
            <span style={{ fontSize: 13, color: '#1a2235', letterSpacing: '0.1em' }}>
              BROADCASTHUB · DIGITAL SIGNAGE PLATFORM
            </span>
          </div>
        </div>
      )}

      {/* IMAGE content */}
      {!loading && content && content.fileType === 'image' && (
        <div style={{ width: '100%', height: '100%', position: 'relative' }}>
          <img
            src={getMediaUrl(content.filePath)}
            alt={content.mediaName}
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            onError={(e) => { e.target.style.display = 'none'; }}
          />
        </div>
      )}

      {/* VIDEO content */}
      {!loading && content && content.fileType === 'video' && (
        <video
          key={content.filePath}
          src={getMediaUrl(content.filePath)}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          onCanPlay={(e) => {
            e.currentTarget.play().catch(() => {});
          }}
          onError={(e) => console.error('Video error:', e)}
        />
      )}

      {/* PDF content */}
      {!loading && content && content.fileType === 'pdf' && (
        <iframe
          src={getMediaUrl(content.filePath)}
          style={{ width: '100%', height: '100%', border: 'none' }}
          title={content.mediaName}
        />
      )}

      {/* ANNOUNCEMENT content */}
      {!loading && content && content.fileType === 'announcement' && (
        <AnnouncementDisplay filePath={content.filePath} mediaName={content.mediaName} />
      )}

      {/* Status overlay (top-right corner) — small indicator */}
      {!loading && (
        <div style={{
          position: 'absolute', top: 16, right: 16,
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '6px 12px', borderRadius: 20,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255,255,255,0.08)'
        }}>
          <div style={{
            width: 7, height: 7, borderRadius: '50%',
            background: connected ? '#10b981' : '#ef4444',
            boxShadow: connected ? '0 0 6px #10b981' : 'none',
            animation: connected ? 'pulse 2s infinite' : 'none'
          }} />
          <span style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'monospace', letterSpacing: '0.05em' }}>
            {displayId}
          </span>
        </div>
      )}

      {/* Content name overlay (bottom-left) when playing */}
      {!loading && content && (
        <div style={{
          position: 'absolute', bottom: 16, left: 16,
          padding: '6px 14px', borderRadius: 20,
          background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255,255,255,0.06)'
        }}>
          <span style={{ fontSize: 11, color: '#64748b', letterSpacing: '0.03em' }}>
            ▶ {content.mediaName || 'Playing content'}
          </span>
        </div>
      )}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        @keyframes marquee { 0% { transform: translateX(100vw); } 100% { transform: translateX(-100%); } }
        @keyframes fadeInUp { from { opacity: 0; transform: translateY(30px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
    </div>
  );
}

function AnnouncementDisplay({ filePath, mediaName }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    if (filePath) {
      fetch(getMediaUrl(filePath))
        .then(r => r.json())
        .then(d => setData(d))
        .catch(() => setData({ title: mediaName, content: 'Announcement content unavailable' }));
    }
  }, [filePath]);

  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 80, background: 'linear-gradient(135deg, #0a0f1e, #111827)' }}>
      <div style={{ textAlign: 'center', animation: 'fadeInUp 0.6s ease-out' }}>
        <div style={{ fontSize: 20, color: '#3b82f6', fontWeight: 600, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 32 }}>
          📢 Announcement
        </div>
        <h1 style={{ fontSize: 56, fontWeight: 800, color: '#fff', marginBottom: 32, lineHeight: 1.2 }}>
          {data?.title || mediaName}
        </h1>
        <p style={{ fontSize: 28, color: '#94a3b8', maxWidth: 900, lineHeight: 1.6, fontWeight: 300 }}>
          {data?.content || ''}
        </p>
      </div>
    </div>
  );
}
