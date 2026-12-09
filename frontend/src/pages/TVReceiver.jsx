import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';
import { Tv, Wifi, WifiOff, AlertCircle, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { SOCKET_URL, getMediaUrl } from '../utils/api';

function AnnouncementDisplay({ filePath, mediaName, onLoaded, onError }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    if (filePath) {
      fetch(getMediaUrl(filePath))
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((d) => {
          setData(d);
          onLoaded?.();
        })
        .catch((err) => {
          setData({ title: mediaName, content: 'Announcement content unavailable' });
          onError?.(err?.message || 'Failed to load announcement');
        });
    }
  }, [filePath, mediaName, onLoaded, onError]);

  return (
    <div style={{
      width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 64, background: 'linear-gradient(135deg, #060a15, #0f172a)'
    }}>
      <div style={{ textAlign: 'center', maxWidth: 1000, animation: 'fadeInUp 0.5s ease-out' }}>
        <div style={{ fontSize: 20, color: '#3b82f6', fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', marginBottom: 28 }}>
          📢 Campus Announcement
        </div>
        <h1 style={{ fontSize: 'clamp(32px, 5vw, 60px)', fontWeight: 800, color: '#fff', marginBottom: 28, lineHeight: 1.18 }}>
          {data?.title || mediaName}
        </h1>
        <p style={{ fontSize: 'clamp(18px, 2.4vw, 30px)', color: '#cbd5e1', lineHeight: 1.6, fontWeight: 300, whiteSpace: 'pre-wrap' }}>
          {data?.content || ''}
        </p>
      </div>
    </div>
  );
}

export default function TVReceiver() {
  const { displayId: routeDisplayId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialCode = (searchParams.get('code') || '').toUpperCase();
  const storedId = typeof window !== 'undefined' ? localStorage.getItem('tv_display_id') : null;
  const [activeDisplayId, setActiveDisplayId] = useState(routeDisplayId || storedId || '');

  // Pairing form state
  const [codeInput, setCodeInput] = useState(initialCode);
  const [tvNameInput, setTvNameInput] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [pairing, setPairing] = useState(false);
  const [pairError, setPairError] = useState('');

  // Receiver state
  const [displayInfo, setDisplayInfo] = useState(null);
  const [content, setContent] = useState(null);
  const [mediaError, setMediaError] = useState('');
  const [muted, setMuted] = useState(true);
  const [connected, setConnected] = useState(false);
  const [adminDisconnected, setAdminDisconnected] = useState(false);
  const [loading, setLoading] = useState(Boolean(routeDisplayId || storedId));
  const [time, setTime] = useState(new Date());

  const socketRef = useRef(null);
  const heartbeatRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (routeDisplayId && routeDisplayId !== activeDisplayId) {
      setActiveDisplayId(routeDisplayId);
    }
  }, [routeDisplayId, activeDisplayId]);

  const sendPlaybackAck = useCallback((payload, status, errorMsg = null) => {
    if (!socketRef.current || !activeDisplayId || !payload) return;
    socketRef.current.emit('broadcast-ack', {
      displayId: activeDisplayId,
      broadcastId: payload.broadcastId || null,
      broadcastDbId: payload.broadcastDbId || null,
      mediaId: payload.mediaId || null,
      status,
      error: errorMsg
    });
  }, [activeDisplayId]);

  const syncAssignedContent = useCallback(async (showSpinner = false) => {
    if (!activeDisplayId) {
      setLoading(false);
      return;
    }
    if (showSpinner) setLoading(true);
    try {
      const res = await axios.get(`/api/displays/player/${activeDisplayId}`);
      if (res.data?.success) {
        const d = res.data.data;
        setDisplayInfo(d);
        setAdminDisconnected(d.is_active === 0 || d.is_active === false);
        if (d.current_content_id && d.file_path) {
          setMediaError('');
          setContent((prev) => {
            if (
              prev &&
              prev.mediaId === d.current_content_id &&
              prev.filePath === d.file_path &&
              prev.broadcastDbId === d.current_broadcast_id
            ) {
              return prev;
            }
            return {
              mediaId: d.current_content_id,
              fileType: d.file_type,
              filePath: d.file_path,
              mimeType: d.mime_type,
              mediaName: d.content_name,
              broadcastId: d.current_broadcast_code || null,
              broadcastDbId: d.current_broadcast_id || null
            };
          });
        } else {
          setContent(null);
          setMediaError('');
        }
      }
    } catch (err) {
      if (err.response?.status === 404 && !routeDisplayId) {
        localStorage.removeItem('tv_display_id');
        setActiveDisplayId('');
      }
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [activeDisplayId, routeDisplayId]);

  const handlePairSubmit = async (e) => {
    e.preventDefault();
    setPairError('');
    setPairing(true);
    try {
      const res = await axios.post('/api/tv/pair/confirm', {
        code: codeInput.trim().toUpperCase(),
        tvName: tvNameInput.trim(),
        location: locationInput.trim()
      });
      if (res.data?.success && res.data.data?.display_id) {
        const pairedDisplay = res.data.data;
        localStorage.setItem('tv_display_id', pairedDisplay.display_id);
        setDisplayInfo(pairedDisplay);
        setAdminDisconnected(false);
        setActiveDisplayId(pairedDisplay.display_id);
        navigate(`/tv/${pairedDisplay.display_id}`, { replace: true });
      } else {
        setPairError(res.data?.message || 'Pairing failed');
      }
    } catch (err) {
      setPairError(err.response?.data?.message || 'Unable to connect to server for pairing');
    } finally {
      setPairing(false);
    }
  };

  // Initial sync + periodic fallback sync (handles mobile sleep/wake or missed packets)
  useEffect(() => {
    if (!activeDisplayId) {
      setLoading(false);
      return;
    }
    syncAssignedContent(true);
    const pollTimer = setInterval(() => syncAssignedContent(false), 10000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        syncAssignedContent(false);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeDisplayId, syncAssignedContent]);

  // Real-time Socket.IO connection with automatic reconnection
  useEffect(() => {
    if (!activeDisplayId) return;

    const socket = io(SOCKET_URL, {
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      transports: ['websocket', 'polling']
    });
    socketRef.current = socket;

    const register = () => {
      socket.emit('register-display', { displayId: activeDisplayId });
    };

    socket.on('connect', () => {
      setConnected(true);
      register();
      syncAssignedContent(false);

      clearInterval(heartbeatRef.current);
      heartbeatRef.current = setInterval(() => {
        socket.emit('display-heartbeat', { displayId: activeDisplayId });
        axios.patch(`/api/displays/${activeDisplayId}/status`, {
          status: 'online',
          displayId: activeDisplayId
        }).catch(() => {});
      }, 15000);
    });

    socket.on('disconnect', () => {
      setConnected(false);
      clearInterval(heartbeatRef.current);
    });

    socket.on('content-update', (data) => {
      if (data.displayId === activeDisplayId || !data.displayId) {
        setAdminDisconnected(false);
        setMediaError('');
        if (data.action === 'stop' || data.mediaId === null) {
          setContent(null);
        } else {
          setContent({
            mediaId: data.mediaId,
            fileType: data.fileType,
            filePath: data.filePath,
            mimeType: data.mimeType,
            mediaName: data.mediaName || data.media_name,
            broadcastId: data.broadcastId || null,
            broadcastDbId: data.broadcastDbId || null
          });
        }
      }
    });

    socket.on('tv-disconnected', () => {
      setAdminDisconnected(true);
      setContent(null);
    });

    socket.on('tv-reconnect', () => {
      setAdminDisconnected(false);
      register();
      syncAssignedContent(false);
    });

    return () => {
      clearInterval(heartbeatRef.current);
      socket.disconnect();
      axios.patch(`/api/displays/${activeDisplayId}/status`, {
        status: 'offline',
        displayId: activeDisplayId
      }).catch(() => {});
    };
  }, [activeDisplayId, syncAssignedContent]);

  const handleUnpair = () => {
    localStorage.removeItem('tv_display_id');
    setActiveDisplayId('');
    setDisplayInfo(null);
    setContent(null);
    setMediaError('');
    navigate('/tv', { replace: true });
  };

  // PAIRING MODE (Full-screen dark TV UI with pairing code form, no admin controls)
  if (!activeDisplayId) {
    return (
      <div style={{
        width: '100vw', height: '100vh', background: '#050811',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24
      }}>
        <div style={{
          width: '100%', maxWidth: 460, padding: 36, borderRadius: 20,
          background: '#0d1424', border: '1px solid #1e293b',
          boxShadow: '0 25px 70px rgba(0,0,0,0.65)'
        }}>
          <div style={{ textAlign: 'center', marginBottom: 28 }}>
            <div style={{
              width: 68, height: 68, borderRadius: 18, margin: '0 auto 16px',
              background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <Tv size={34} color="#fff" />
            </div>
            <h1 style={{ fontSize: 24, fontWeight: 800, color: '#f8fafc', marginBottom: 6 }}>
              TV Receiver Pairing
            </h1>
            <p style={{ fontSize: 13, color: '#94a3b8' }}>
              Enter the 6-character pairing code shown on the Admin Dashboard
            </p>
          </div>

          {pairError && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px',
              borderRadius: 10, marginBottom: 18,
              background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)',
              color: '#f87171', fontSize: 13
            }}>
              <AlertCircle size={16} />
              <span>{pairError}</span>
            </div>
          )}

          <form onSubmit={handlePairSubmit}>
            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 12, color: '#94a3b8', display: 'block', marginBottom: 6 }}>
                Pairing Code *
              </label>
              <input
                className="input"
                type="text"
                maxLength={12}
                placeholder="e.g. A7K9P2"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                style={{
                  textAlign: 'center', fontSize: 24, fontWeight: 700,
                  letterSpacing: '0.2em', fontFamily: 'monospace'
                }}
                required
              />
            </div>

            <div style={{ marginBottom: 14 }}>
              <label style={{ fontSize: 12, color: '#94a3b8', display: 'block', marginBottom: 6 }}>
                TV Name (Optional)
              </label>
              <input
                className="input"
                type="text"
                placeholder="e.g. Main Hall LED TV"
                value={tvNameInput}
                onChange={(e) => setTvNameInput(e.target.value)}
              />
            </div>

            <div style={{ marginBottom: 24 }}>
              <label style={{ fontSize: 12, color: '#94a3b8', display: 'block', marginBottom: 6 }}>
                Location (Optional)
              </label>
              <input
                className="input"
                type="text"
                placeholder="e.g. Ground Floor Reception"
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-lg"
              style={{ width: '100%', justifyContent: 'center' }}
              disabled={pairing}
            >
              {pairing ? 'Connecting TV...' : 'Connect TV'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // FULL-SCREEN TV RECEIVER PLAYBACK MODE (zero admin navigation)
  return (
    <div style={{
      width: '100vw', height: '100vh', background: '#000',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      position: 'relative', overflow: 'hidden'
    }}>
      {loading && (
        <div style={{ textAlign: 'center' }}>
          <div style={{
            width: 48, height: 48, border: '3px solid #3b82f6', borderTopColor: 'transparent',
            borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px'
          }} />
          <p style={{ color: '#94a3b8', fontSize: 14 }}>Connecting TV Receiver ({activeDisplayId})...</p>
        </div>
      )}

      {/* Admin disconnected notice */}
      {!loading && adminDisconnected && (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <WifiOff size={56} color="#ef4444" style={{ margin: '0 auto 18px' }} />
          <h2 style={{ fontSize: 28, fontWeight: 700, color: '#fff', marginBottom: 8 }}>
            TV Disconnected by Administrator
          </h2>
          <p style={{ fontSize: 15, color: '#94a3b8' }}>
            {displayInfo?.name || activeDisplayId} is paused. Waiting for reconnect signal...
          </p>
        </div>
      )}

      {/* Standby / Waiting for Broadcast */}
      {!loading && !adminDisconnected && !content && (
        <div style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', padding: 48,
          background: 'radial-gradient(circle at center, #0d1628 0%, #000000 72%)'
        }}>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 10, padding: '8px 18px',
            borderRadius: 30, marginBottom: 32,
            background: connected ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
            border: `1px solid ${connected ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'}`
          }}>
            {connected ? <Wifi size={16} color="#10b981" /> : <WifiOff size={16} color="#ef4444" />}
            <span style={{ fontSize: 13, fontWeight: 600, color: connected ? '#10b981' : '#ef4444' }}>
              {connected ? 'CONNECTED · WAITING FOR BROADCAST' : 'RECONNECTING TO SERVER...'}
            </span>
          </div>

          <h1 style={{ fontSize: 'clamp(36px, 5vw, 56px)', fontWeight: 800, color: '#fff', marginBottom: 10, textAlign: 'center' }}>
            {displayInfo?.name || `Smart TV ${activeDisplayId}`}
          </h1>
          <p style={{ fontSize: 18, color: '#94a3b8', marginBottom: 28 }}>
            {displayInfo?.location || 'Campus Display'} · ID: <span style={{ fontFamily: 'monospace', color: '#3b82f6' }}>{activeDisplayId}</span>
          </p>

          <div style={{ fontSize: 42, fontWeight: 300, color: '#e2e8f0', fontFamily: 'monospace', marginBottom: 6 }}>
            {time.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
          </div>
          <div style={{ fontSize: 14, color: '#64748b' }}>
            {time.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </div>
        </div>
      )}

      {/* Media Load Error Overlay */}
      {!loading && !adminDisconnected && content && mediaError && (
        <div style={{ textAlign: 'center', padding: 32, maxWidth: 520 }}>
          <AlertCircle size={48} color="#ef4444" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ color: '#fff', fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Media Playback Failed</h3>
          <p style={{ color: '#94a3b8', fontSize: 13, marginBottom: 16 }}>{mediaError}</p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => { setMediaError(''); syncAssignedContent(false); }}
          >
            Retry Media
          </button>
        </div>
      )}

      {/* IMAGE Broadcast */}
      {!loading && !adminDisconnected && content && !mediaError && content.fileType === 'image' && (
        <img
          key={content.filePath}
          src={getMediaUrl(content.filePath)}
          alt={content.mediaName}
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          onLoad={() => sendPlaybackAck(content, 'playing')}
          onError={() => {
            const msg = `Image failed to load (${getMediaUrl(content.filePath)})`;
            setMediaError(msg);
            sendPlaybackAck(content, 'failed', msg);
          }}
        />
      )}

      {/* VIDEO Broadcast (muted by default so mobile Chrome/Safari allow autoplay immediately) */}
      {!loading && !adminDisconnected && content && !mediaError && content.fileType === 'video' && (
        <>
          <video
            key={content.filePath}
            src={getMediaUrl(content.filePath)}
            autoPlay
            loop
            muted={muted}
            playsInline
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            onPlaying={() => sendPlaybackAck(content, 'playing')}
            onError={() => {
              const msg = `Video failed to load (${getMediaUrl(content.filePath)})`;
              setMediaError(msg);
              sendPlaybackAck(content, 'failed', msg);
            }}
          />
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            style={{
              position: 'absolute', bottom: 14, left: 14,
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)',
              background: 'rgba(0,0,0,0.6)', color: '#e2e8f0', fontSize: 11, cursor: 'pointer'
            }}
          >
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            {muted ? 'Tap to Unmute' : 'Sound On'}
          </button>
        </>
      )}

      {/* PDF Broadcast */}
      {!loading && !adminDisconnected && content && !mediaError && content.fileType === 'pdf' && (
        <iframe
          src={getMediaUrl(content.filePath)}
          style={{ width: '100%', height: '100%', border: 'none' }}
          title={content.mediaName}
          onLoad={() => sendPlaybackAck(content, 'playing')}
        />
      )}

      {/* ANNOUNCEMENT Broadcast */}
      {!loading && !adminDisconnected && content && !mediaError && content.fileType === 'announcement' && (
        <AnnouncementDisplay
          filePath={content.filePath}
          mediaName={content.mediaName}
          onLoaded={() => sendPlaybackAck(content, 'playing')}
          onError={(err) => sendPlaybackAck(content, 'failed', err)}
        />
      )}

      {/* Subtle status badge (top-right) */}
      <div style={{
        position: 'absolute', top: 14, right: 14,
        display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
        borderRadius: 20, background: 'rgba(0,0,0,0.65)', border: '1px solid rgba(255,255,255,0.1)'
      }}>
        <span style={{
          width: 8, height: 8, borderRadius: '50%',
          background: connected && !adminDisconnected ? '#10b981' : '#ef4444'
        }} />
        <span style={{ fontSize: 11, color: '#cbd5e1', fontFamily: 'monospace' }}>
          {activeDisplayId}
        </span>
      </div>

      {/* Subtle unpair/reset button in bottom-right for re-pairing */}
      <button
        type="button"
        onClick={handleUnpair}
        title="Pair a different TV"
        style={{
          position: 'absolute', bottom: 14, right: 14,
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)',
          background: 'rgba(0,0,0,0.45)', color: '#64748b', fontSize: 11,
          cursor: 'pointer', opacity: 0.45, transition: 'opacity 0.2s'
        }}
        onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.color = '#e2e8f0'; }}
        onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.45'; e.currentTarget.style.color = '#64748b'; }}
      >
        <RotateCcw size={12} /> Change TV
      </button>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeInUp { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
    </div>
  );
}
