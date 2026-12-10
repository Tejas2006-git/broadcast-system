import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';
import { Tv, Wifi, WifiOff, AlertCircle, RefreshCw, Maximize2, RotateCcw } from 'lucide-react';
import { SOCKET_URL } from '../utils/api';
import PlaylistPlayer from '../components/PlaylistPlayer';

const STORAGE_KEY = 'tv_player_display_id';

function LiveClock({ showDate = true }) {
  const [time, setTime] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      <div style={{ fontSize: showDate ? 42 : 13, fontWeight: showDate ? 300 : 400, color: showDate ? '#e2e8f0' : '#475569', fontFamily: 'monospace', marginBottom: showDate ? 6 : 0 }}>
        {time.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
      </div>
      {showDate && (
        <div style={{ fontSize: 14, color: '#64748b', marginBottom: 28 }}>
          {time.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
        </div>
      )}
    </>
  );
}

export default function TVPlayer() {
  const { displayId: routeDisplayId } = useParams();
  const navigate = useNavigate();

  const storedId = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  const [activeDisplayId, setActiveDisplayId] = useState(routeDisplayId || storedId || '');

  // TV-initiated 6-digit pairing state
  const [pairingCode, setPairingCode] = useState('');
  const [pairingStatus, setPairingStatus] = useState('initializing'); // initializing | waiting | expired | error
  const [pairingError, setPairingError] = useState('');

  // Playback & connection state
  const [displayInfo, setDisplayInfo] = useState(null);
  const [playbackState, setPlaybackState] = useState({
    playlist: [],
    broadcastId: null,
    broadcastDbId: null,
    loopPlaylist: true,
    imageDuration: 10
  });
  const [connected, setConnected] = useState(false);
  const [networkOnline, setNetworkOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncError, setSyncError] = useState('');
  const [adminDisconnected, setAdminDisconnected] = useState(false);
  const [loading, setLoading] = useState(Boolean(routeDisplayId || storedId));

  const socketRef = useRef(null);
  const heartbeatRef = useRef(null);
  const wakeLockRef = useRef(null);

  useEffect(() => {
    if (routeDisplayId && routeDisplayId !== activeDisplayId) {
      setActiveDisplayId(routeDisplayId);
    }
  }, [routeDisplayId, activeDisplayId]);

  // Keep screen active during signage display where supported by browser
  useEffect(() => {
    let active = true;
    const requestWakeLock = async () => {
      try {
        if (active && 'wakeLock' in navigator && document.visibilityState === 'visible') {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        }
      } catch {
        // Wake Lock not supported or blocked on this OS/browser
      }
    };
    requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      wakeLockRef.current?.release?.().catch(() => {});
    };
  }, []);

  // Track browser online/offline state for clear error messages & fast recovery
  useEffect(() => {
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Step A: When not yet paired, obtain a unique 6-digit code & wait for Admin approval
  const initPairingSession = useCallback(async () => {
    setPairingStatus('initializing');
    setPairingError('');
    try {
      const res = await axios.post('/api/tv/player/init');
      if (res.data?.success && res.data.data?.code) {
        setPairingCode(res.data.data.code);
        setPairingStatus('waiting');
      } else {
        setPairingStatus('error');
        setPairingError(res.data?.message || 'Unable to generate pairing code');
      }
    } catch (err) {
      setPairingStatus('error');
      setPairingError(err.response?.data?.message || 'Cannot reach server to generate 6-digit pairing code.');
    }
  }, []);

  useEffect(() => {
    if (!activeDisplayId) {
      initPairingSession();
    }
  }, [activeDisplayId, initPairingSession]);

  // Listen via Socket.IO + polling fallback while waiting for admin to enter the 6-digit code
  useEffect(() => {
    if (activeDisplayId || !pairingCode) return;

    const finishPairing = (display) => {
      if (!display?.display_id) return;
      localStorage.setItem(STORAGE_KEY, display.display_id);
      setDisplayInfo(display);
      setAdminDisconnected(false);
      setActiveDisplayId(display.display_id);
    };

    const socket = io(SOCKET_URL, {
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('join-pairing', { code: pairingCode });
    });

    socket.on('disconnect', () => setConnected(false));

    socket.on('pair-completed', (payload) => {
      if (payload?.code === pairingCode && payload?.display) {
        finishPairing(payload.display);
      }
    });

    const poll = setInterval(async () => {
      try {
        const res = await axios.get(`/api/tv/player/pair-status/${pairingCode}`);
        const data = res.data?.data;
        if (data?.paired && data?.display) {
          finishPairing(data.display);
        } else if (data?.status === 'expired') {
          setPairingStatus('expired');
        }
      } catch {
        // Keep waiting quietly on transient offline polls
      }
    }, 3000);

    return () => {
      clearInterval(poll);
      socket.disconnect();
    };
  }, [activeDisplayId, pairingCode]);

  // Step B: Once paired, sync assigned playlist and connect Socket.IO room for instant updates
  const applyPayload = useCallback((payload) => {
    if (!payload || payload.action === 'stop' || (payload.mediaId === null && (!payload.playlist || payload.playlist.length === 0))) {
      setPlaybackState((prev) => {
        if (prev.playlist.length === 0 && !prev.broadcastDbId) return prev;
        return { playlist: [], broadcastId: null, broadcastDbId: null, loopPlaylist: true, imageDuration: 10 };
      });
      return;
    }

    const items = Array.isArray(payload.playlist) && payload.playlist.length > 0
      ? payload.playlist
      : payload.filePath
        ? [{
            index: 0,
            mediaId: payload.mediaId,
            mediaName: payload.mediaName || payload.media_name,
            fileType: payload.fileType,
            filePath: payload.filePath,
            mimeType: payload.mimeType,
            durationSeconds: null
          }]
        : [];

    const nextLoop = payload.loopPlaylist !== undefined ? Boolean(payload.loopPlaylist) : true;
    const nextImgDur = Number(payload.imageDuration) > 0 ? Number(payload.imageDuration) : 10;
    const nextSig = `${payload.broadcastDbId || ''}:${nextLoop}:${nextImgDur}:${items.map((p) => `${p.mediaId}-${p.durationSeconds || ''}`).join(',')}`;

    setPlaybackState((prev) => {
      const prevSig = `${prev.broadcastDbId || ''}:${prev.loopPlaylist}:${prev.imageDuration}:${prev.playlist.map((p) => `${p.mediaId}-${p.durationSeconds || ''}`).join(',')}`;
      if (prevSig === nextSig) return prev;
      return {
        playlist: items,
        broadcastId: payload.broadcastId || null,
        broadcastDbId: payload.broadcastDbId || null,
        loopPlaylist: nextLoop,
        imageDuration: nextImgDur
      };
    });
  }, []);

  const handlePlaylistCompleted = useCallback(() => {
    setPlaybackState((s) => ({ ...s, playlist: [] }));
  }, []);

  const syncAssignedPlaylist = useCallback(async (showSpinner = false) => {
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
        setSyncError('');
        setAdminDisconnected(d.is_active === 0 || d.is_active === false);

        const playlist = Array.isArray(d.playlist) && d.playlist.length > 0
          ? d.playlist
          : d.current_content_id && d.file_path
            ? [{
                index: 0,
                mediaId: d.current_content_id,
                mediaName: d.content_name,
                fileType: d.file_type,
                filePath: d.file_path,
                mimeType: d.mime_type,
                durationSeconds: null
              }]
            : [];

        applyPayload({
          playlist,
          broadcastId: d.current_broadcast_code || null,
          broadcastDbId: d.current_broadcast_id || null,
          loopPlaylist: d.loopPlaylist,
          imageDuration: d.imageDuration
        });
      }
    } catch (err) {
      if (err.response?.status === 404 && !routeDisplayId) {
        localStorage.removeItem(STORAGE_KEY);
        setActiveDisplayId('');
      } else {
        setSyncError('Connection interrupted. Retrying automatically...');
      }
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [activeDisplayId, routeDisplayId, applyPayload]);

  useEffect(() => {
    if (!activeDisplayId) {
      setLoading(false);
      return;
    }
    syncAssignedPlaylist(true);
    const pollTimer = setInterval(() => syncAssignedPlaylist(false), 10000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncAssignedPlaylist(false);
    };
    const onOnline = () => syncAssignedPlaylist(false);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [activeDisplayId, syncAssignedPlaylist]);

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
      setSyncError('');
      register();
      syncAssignedPlaylist(false);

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

    socket.on('connect_error', () => {
      setConnected(false);
      setSyncError('Reconnecting to broadcast server...');
    });

    socket.on('content-update', (data) => {
      if (data.displayId === activeDisplayId || !data.displayId) {
        setAdminDisconnected(false);
        setSyncError('');
        applyPayload(data);
      }
    });

    socket.on('tv-disconnected', () => {
      setAdminDisconnected(true);
      applyPayload({ action: 'stop' });
    });

    socket.on('tv-reconnect', () => {
      setAdminDisconnected(false);
      register();
      syncAssignedPlaylist(false);
    });

    return () => {
      clearInterval(heartbeatRef.current);
      socket.disconnect();
      axios.patch(`/api/displays/${activeDisplayId}/status`, {
        status: 'offline',
        displayId: activeDisplayId
      }).catch(() => {});
    };
  }, [activeDisplayId, applyPayload, syncAssignedPlaylist]);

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

  const handleUnpair = () => {
    localStorage.removeItem(STORAGE_KEY);
    setActiveDisplayId('');
    setDisplayInfo(null);
    setPlaybackState({ playlist: [], broadcastId: null, broadcastDbId: null, loopPlaylist: true, imageDuration: 10 });
    navigate('/tv-player', { replace: true });
  };

  const enterFullscreen = () => {
    document.documentElement.requestFullscreen?.().catch(() => {});
  };

  // SCREEN 1: WAITING FOR PAIRING (6-DIGIT CODE)
  if (!activeDisplayId) {
    const digits = (pairingCode || '------').split('');
    return (
      <div style={{
        width: '100vw', height: '100vh',
        background: 'radial-gradient(circle at top, #0f172a 0%, #030712 75%)',
        color: '#f8fafc', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', padding: 32,
        userSelect: 'none', overflow: 'hidden', position: 'relative'
      }}>
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: 10, padding: '8px 18px',
          borderRadius: 999, marginBottom: 28,
          background: pairingStatus === 'error' || pairingStatus === 'expired'
            ? 'rgba(239,68,68,0.14)'
            : 'rgba(245,158,11,0.14)',
          border: `1px solid ${pairingStatus === 'error' || pairingStatus === 'expired' ? 'rgba(239,68,68,0.35)' : 'rgba(245,158,11,0.35)'}`
        }}>
          <span style={{
            width: 9, height: 9, borderRadius: '50%',
            background: pairingStatus === 'error' || pairingStatus === 'expired' ? '#ef4444' : '#f59e0b',
            animation: pairingStatus === 'waiting' ? 'pulse 1.5s infinite' : 'none'
          }} />
          <span style={{
            fontSize: 14, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase',
            color: pairingStatus === 'error' || pairingStatus === 'expired' ? '#f87171' : '#fbbf24'
          }}>
            {pairingStatus === 'initializing' && 'Generating Pairing Code...'}
            {pairingStatus === 'waiting' && 'Waiting for Pairing'}
            {pairingStatus === 'expired' && 'Pairing Code Expired'}
            {pairingStatus === 'error' && 'Server Connection Error'}
          </span>
        </div>

        <div style={{
          width: 72, height: 72, borderRadius: 20, marginBottom: 20,
          background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 20px 50px rgba(59,130,246,0.3)'
        }}>
          <Tv size={36} color="#fff" />
        </div>

        <h1 style={{ fontSize: 'clamp(28px, 4vw, 44px)', fontWeight: 800, marginBottom: 10, textAlign: 'center' }}>
          Digital Signage TV Player
        </h1>
        <p style={{ fontSize: 'clamp(14px, 1.8vw, 18px)', color: '#94a3b8', marginBottom: 32, textAlign: 'center', maxWidth: 620 }}>
          Enter this 6-digit pairing code in the <strong>Admin Dashboard → Connect TV / LED</strong> to register this display
        </p>

        {pairingError ? (
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12,
            padding: 24, borderRadius: 16, background: 'rgba(239,68,68,0.1)',
            border: '1px solid rgba(239,68,68,0.35)', marginBottom: 24, maxWidth: 480, textAlign: 'center'
          }}>
            <AlertCircle size={32} color="#ef4444" />
            <p style={{ color: '#fca5a5', fontSize: 14 }}>{pairingError}</p>
            <button type="button" className="btn btn-primary" onClick={initPairingSession}>
              <RefreshCw size={15} /> Retry Connection
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 'clamp(8px, 1.5vw, 16px)', marginBottom: 28, flexWrap: 'wrap', justifyContent: 'center' }}>
            {digits.map((digit, idx) => (
              <div key={idx} style={{
                width: 'clamp(52px, 8vw, 84px)', height: 'clamp(68px, 10vw, 104px)',
                borderRadius: 16, background: 'rgba(15, 23, 42, 0.9)',
                border: '2px solid rgba(59, 130, 246, 0.45)',
                boxShadow: '0 10px 30px rgba(0, 0, 0, 0.4)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 'clamp(34px, 5vw, 54px)', fontWeight: 800, fontFamily: 'monospace',
                color: '#ffffff'
              }}>
                {digit}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={initPairingSession}>
            <RefreshCw size={14} /> Refresh Code
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={enterFullscreen}>
            <Maximize2 size={14} /> Enter Fullscreen
          </button>
        </div>

        <div style={{ position: 'absolute', bottom: 20 }}>
          <LiveClock showDate={false} />
        </div>

        <style>{`
          @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        `}</style>
      </div>
    );
  }

  const hasPlaylist = playbackState.playlist && playbackState.playlist.length > 0;

  // SCREEN 2 & 3: PAIRED STANDBY OR FULLSCREEN PLAYLIST PLAYBACK
  return (
    <div style={{
      width: '100vw', height: '100vh', background: '#000',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      position: 'relative', overflow: 'hidden', userSelect: 'none'
    }}>
      {loading && (
        <div style={{ textAlign: 'center' }}>
          <div style={{
            width: 48, height: 48, border: '3px solid #3b82f6', borderTopColor: 'transparent',
            borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px'
          }} />
          <p style={{ color: '#94a3b8', fontSize: 15 }}>Initializing Digital Signage Player ({activeDisplayId})...</p>
        </div>
      )}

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

      {!loading && !adminDisconnected && !hasPlaylist && (
        <div style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', padding: 48,
          background: 'radial-gradient(circle at center, #0d1628 0%, #000000 72%)'
        }}>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 10, padding: '8px 20px',
            borderRadius: 999, marginBottom: 28,
            background: connected && networkOnline ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
            border: `1px solid ${connected && networkOnline ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'}`
          }}>
            {connected && networkOnline ? <Wifi size={16} color="#10b981" /> : <WifiOff size={16} color="#ef4444" />}
            <span style={{ fontSize: 14, fontWeight: 700, color: connected && networkOnline ? '#10b981' : '#f87171' }}>
              {connected && networkOnline ? 'Connected – Waiting for Broadcast' : 'Connection Interrupted – Reconnecting...'}
            </span>
          </div>

          <h1 style={{ fontSize: 'clamp(34px, 5vw, 56px)', fontWeight: 800, color: '#fff', marginBottom: 10, textAlign: 'center' }}>
            {displayInfo?.name || `Smart TV ${activeDisplayId}`}
          </h1>
          <p style={{ fontSize: 18, color: '#94a3b8', marginBottom: 28 }}>
            {displayInfo?.location || 'Campus Display'} · ID: <span style={{ fontFamily: 'monospace', color: '#3b82f6' }}>{activeDisplayId}</span>
          </p>

          <LiveClock showDate={true} />

          <button type="button" className="btn btn-secondary btn-sm" onClick={enterFullscreen}>
            <Maximize2 size={14} /> Launch Fullscreen
          </button>
        </div>
      )}

      {!loading && !adminDisconnected && hasPlaylist && (
        <PlaylistPlayer
          activeDisplayId={activeDisplayId}
          playlist={playbackState.playlist}
          broadcastId={playbackState.broadcastId}
          broadcastDbId={playbackState.broadcastDbId}
          loopPlaylist={playbackState.loopPlaylist}
          imageDuration={playbackState.imageDuration}
          onPlaybackAck={sendPlaybackAck}
          onPlaylistCompleted={handlePlaylistCompleted}
        />
      )}

      {/* Subtle network interruption banner during active playback */}
      {(!connected || !networkOnline || syncError) && hasPlaylist && (
        <div style={{
          position: 'absolute', top: 14, left: 14, zIndex: 15,
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
          borderRadius: 8, background: 'rgba(239,68,68,0.85)', color: '#fff', fontSize: 12
        }}>
          <WifiOff size={13} />
          <span>{!networkOnline ? 'Offline — reconnecting automatically...' : (syncError || 'Reconnecting...')}</span>
        </div>
      )}

      {/* Top-right Display ID status pill */}
      <div style={{
        position: 'absolute', top: 14, right: 14, zIndex: 12,
        display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
        borderRadius: 20, background: 'rgba(0,0,0,0.65)', border: '1px solid rgba(255,255,255,0.1)'
      }}>
        <span style={{
          width: 8, height: 8, borderRadius: '50%',
          background: connected && networkOnline && !adminDisconnected ? '#10b981' : '#ef4444'
        }} />
        <span style={{ fontSize: 11, color: '#cbd5e1', fontFamily: 'monospace' }}>
          {activeDisplayId}
        </span>
      </div>

      {/* Bottom-right Reset / Pair New TV control */}
      <button
        type="button"
        onClick={handleUnpair}
        style={{
          position: 'absolute', bottom: 14, right: 14, zIndex: 12,
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)',
          background: 'rgba(0,0,0,0.45)', color: '#94a3b8', fontSize: 11,
          cursor: 'pointer', opacity: 0.4, transition: 'opacity 0.2s'
        }}
        onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.color = '#fff'; }}
        onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.4'; e.currentTarget.style.color = '#94a3b8'; }}
      >
        <RotateCcw size={12} /> Reset Pairing
      </button>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeInUp { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
    </div>
  );
}
