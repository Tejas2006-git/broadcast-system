import React, { useEffect, useState, useRef, useCallback } from 'react';
import { AlertCircle, Volume2, VolumeX, Maximize2, FileText } from 'lucide-react';
import { getMediaUrl } from '../utils/api';

function AnnouncementDisplay({ filePath, mediaName, onLoaded, onError }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    if (filePath) {
      fetch(getMediaUrl(filePath))
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((d) => {
          if (!active) return;
          setData(d);
          onLoaded?.();
        })
        .catch((err) => {
          if (!active) return;
          setData({ title: mediaName, content: 'Announcement content unavailable' });
          onError?.(err?.message || 'Failed to load announcement');
        });
    }
    return () => { active = false; };
  }, [filePath, mediaName, onLoaded, onError]);

  return (
    <div style={{
      width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 48, background: 'linear-gradient(135deg, #060a15, #0f172a)'
    }}>
      <div style={{ textAlign: 'center', maxWidth: 1000, animation: 'fadeInUp 0.5s ease-out' }}>
        <div style={{ fontSize: 18, color: '#3b82f6', fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', marginBottom: 24 }}>
          Campus Announcement
        </div>
        <h1 style={{ fontSize: 'clamp(30px, 5vw, 58px)', fontWeight: 800, color: '#fff', marginBottom: 24, lineHeight: 1.18 }}>
          {data?.title || mediaName}
        </h1>
        <p style={{ fontSize: 'clamp(18px, 2.4vw, 28px)', color: '#cbd5e1', lineHeight: 1.6, fontWeight: 300, whiteSpace: 'pre-wrap' }}>
          {data?.content || ''}
        </p>
      </div>
    </div>
  );
}

/**
 * Fullscreen sequential signage player supporting multi-video, image, PDF, and announcement playlists,
 * configurable image durations, automatic looping, error skip recovery, and position preservation.
 */
export default function PlaylistPlayer({
  activeDisplayId,
  playlist = [],
  broadcastId = null,
  broadcastDbId = null,
  loopPlaylist = true,
  imageDuration = 10,
  onPlaybackAck,
  onPlaylistCompleted
}) {
  const storageKey = `signage_pos_${activeDisplayId || 'preview'}`;
  const playlistSignature = `${broadcastDbId || broadcastId || 'legacy'}:${playlist.map((p) => `${p.mediaId}-${p.durationSeconds || ''}`).join(',')}`;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [mediaError, setMediaError] = useState('');
  const [showHud, setShowHud] = useState(false);

  const lastSignatureRef = useRef('');
  const videoRef = useRef(null);
  const imageTimerRef = useRef(null);
  const skipTimerRef = useRef(null);
  const hudTimerRef = useRef(null);
  const onPlaylistCompletedRef = useRef(onPlaylistCompleted);
  const onPlaybackAckRef = useRef(onPlaybackAck);

  useEffect(() => {
    onPlaylistCompletedRef.current = onPlaylistCompleted;
    onPlaybackAckRef.current = onPlaybackAck;
  }, [onPlaylistCompleted, onPlaybackAck]);

  // Preserve index across temporary reconnects when signature is unchanged; reset only for a new playlist
  useEffect(() => {
    if (!playlist || playlist.length === 0) {
      lastSignatureRef.current = '';
      setCurrentIndex(0);
      setMediaError('');
      return;
    }

    if (lastSignatureRef.current !== playlistSignature) {
      lastSignatureRef.current = playlistSignature;
      setMediaError('');
      try {
        const savedRaw = sessionStorage.getItem(storageKey);
        if (savedRaw) {
          const saved = JSON.parse(savedRaw);
          if (saved.signature === playlistSignature && Number.isInteger(saved.index) && saved.index >= 0 && saved.index < playlist.length) {
            setCurrentIndex(saved.index);
            return;
          }
        }
      } catch {
        // ignore storage restrictions
      }
      setCurrentIndex(0);
    } else if (currentIndex >= playlist.length) {
      setCurrentIndex(0);
    }
  }, [playlistSignature, playlist.length, storageKey, currentIndex]);

  // Persist current position so temporary network refresh resumes cleanly
  useEffect(() => {
    if (!playlist || playlist.length === 0) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ signature: playlistSignature, index: currentIndex }));
    } catch {
      // ignore storage errors
    }
  }, [storageKey, playlistSignature, currentIndex, playlist.length]);

  const currentItem = playlist[currentIndex] || null;
  const playlistLength = playlist.length;

  const advanceToNext = useCallback(() => {
    clearTimeout(imageTimerRef.current);
    clearTimeout(skipTimerRef.current);
    setMediaError('');

    if (playlistLength === 0) return;

    setCurrentIndex((prevIdx) => {
      if (prevIdx >= playlistLength - 1) {
        if (loopPlaylist) return 0;
        setTimeout(() => onPlaylistCompletedRef.current?.(), 0);
        return prevIdx;
      }
      return prevIdx + 1;
    });
  }, [playlistLength, loopPlaylist]);

  // Timed advancement for images, PDFs, and announcements (depends only on stable primitives)
  const currentMediaId = currentItem?.mediaId || null;
  const currentFileType = currentItem?.fileType || null;
  const currentDurationSec = currentItem?.durationSeconds || null;

  useEffect(() => {
    clearTimeout(imageTimerRef.current);
    clearTimeout(skipTimerRef.current);

    if (!currentMediaId || currentFileType === 'video') return;
    if (playlistLength <= 1 && loopPlaylist) return;

    const seconds = Number(currentDurationSec) > 0
      ? Number(currentDurationSec)
      : Number(imageDuration) > 0
        ? Number(imageDuration)
        : 10;

    imageTimerRef.current = setTimeout(() => {
      advanceToNext();
    }, seconds * 1000);

    return () => clearTimeout(imageTimerRef.current);
  }, [playlistSignature, currentIndex, currentMediaId, currentFileType, currentDurationSec, playlistLength, loopPlaylist, imageDuration, advanceToNext]);

  // Ensure video playback starts cleanly under browser autoplay policies
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !currentMediaId || currentFileType !== 'video') return;
    const playPromise = vid.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (!muted) {
          setMuted(true);
          vid.muted = true;
          vid.play().catch(() => {});
        }
      });
    }
  }, [playlistSignature, currentIndex, currentMediaId, currentFileType, muted]);

  useEffect(() => {
    return () => {
      clearTimeout(imageTimerRef.current);
      clearTimeout(skipTimerRef.current);
      clearTimeout(hudTimerRef.current);
    };
  }, []);

  const revealHud = () => {
    setShowHud(true);
    clearTimeout(hudTimerRef.current);
    hudTimerRef.current = setTimeout(() => setShowHud(false), 3500);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleItemError = (msg) => {
    setMediaError(msg);
    onPlaybackAckRef.current?.({
      broadcastId,
      broadcastDbId,
      mediaId: currentItem?.mediaId
    }, 'failed', msg);

    if (playlist.length > 1) {
      clearTimeout(skipTimerRef.current);
      skipTimerRef.current = setTimeout(() => {
        advanceToNext();
      }, 3500);
    }
  };

  if (!currentItem) return null;

  const mediaUrl = getMediaUrl(currentItem.filePath);

  return (
    <div
      onMouseMove={revealHud}
      onTouchStart={revealHud}
      style={{
        width: '100%', height: '100%', position: 'relative', background: '#000',
        display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden'
      }}
    >
      {mediaError && (
        <div style={{ textAlign: 'center', padding: 32, maxWidth: 560, zIndex: 5 }}>
          <AlertCircle size={48} color="#ef4444" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ color: '#fff', fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Media Playback Error</h3>
          <p style={{ color: '#cbd5e1', fontSize: 14, marginBottom: 14 }}>{mediaError}</p>
          {playlist.length > 1 ? (
            <p style={{ color: '#94a3b8', fontSize: 12 }}>Skipping to next playlist item automatically...</p>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setMediaError('')}
            >
              Retry Media
            </button>
          )}
        </div>
      )}

      {!mediaError && currentItem.fileType === 'image' && (
        <img
          key={`${playlistSignature}-${currentIndex}`}
          src={mediaUrl}
          alt={currentItem.mediaName || 'Broadcast image'}
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
          onLoad={() => onPlaybackAck?.({ broadcastId, broadcastDbId, mediaId: currentItem.mediaId }, 'playing')}
          onError={() => handleItemError(`Unable to load image: ${currentItem.mediaName || mediaUrl}`)}
        />
      )}

      {!mediaError && currentItem.fileType === 'video' && (
        <video
          key={`${playlistSignature}-${currentIndex}`}
          ref={videoRef}
          src={mediaUrl}
          autoPlay
          playsInline
          muted={muted}
          loop={playlist.length === 1 && loopPlaylist}
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', background: '#000' }}
          onPlaying={() => onPlaybackAck?.({ broadcastId, broadcastDbId, mediaId: currentItem.mediaId }, 'playing')}
          onEnded={() => {
            if (playlist.length > 1 || !loopPlaylist) {
              advanceToNext();
            }
          }}
          onError={() => handleItemError(`Unable to play video: ${currentItem.mediaName || mediaUrl}`)}
        />
      )}

      {!mediaError && currentItem.fileType === 'pdf' && (
        <iframe
          key={`${playlistSignature}-${currentIndex}`}
          src={mediaUrl}
          style={{ width: '100%', height: '100%', border: 'none', background: '#fff' }}
          title={currentItem.mediaName || 'PDF Broadcast'}
          onLoad={() => onPlaybackAck?.({ broadcastId, broadcastDbId, mediaId: currentItem.mediaId }, 'playing')}
          onError={() => handleItemError(`Unable to display PDF: ${currentItem.mediaName || mediaUrl}`)}
        />
      )}

      {!mediaError && currentItem.fileType === 'announcement' && (
        <AnnouncementDisplay
          key={`${playlistSignature}-${currentIndex}`}
          filePath={currentItem.filePath}
          mediaName={currentItem.mediaName}
          onLoaded={() => onPlaybackAck?.({ broadcastId, broadcastDbId, mediaId: currentItem.mediaId }, 'playing')}
          onError={(err) => handleItemError(err)}
        />
      )}

      {!mediaError && !['image', 'video', 'pdf', 'announcement'].includes(currentItem.fileType) && (
        <div style={{ textAlign: 'center', color: '#94a3b8' }}>
          <FileText size={48} style={{ marginBottom: 12 }} />
          <p>{currentItem.mediaName}</p>
        </div>
      )}

      {/* Subtle corner HUD controls revealed briefly on pointer/remote move */}
      <div style={{
        position: 'absolute', bottom: 14, left: 14,
        display: 'flex', alignItems: 'center', gap: 8,
        opacity: showHud ? 0.95 : 0.35, transition: 'opacity 0.25s', zIndex: 10
      }}>
        {currentItem.fileType === 'video' && (
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.16)',
              background: 'rgba(0,0,0,0.65)', color: '#e2e8f0', fontSize: 11, cursor: 'pointer'
            }}
          >
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            {muted ? 'Unmute' : 'Sound On'}
          </button>
        )}

        <button
          type="button"
          onClick={toggleFullscreen}
          title="Toggle Browser Fullscreen"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.16)',
            background: 'rgba(0,0,0,0.65)', color: '#e2e8f0', fontSize: 11, cursor: 'pointer'
          }}
        >
          <Maximize2 size={13} />
          Fullscreen
        </button>

        {playlist.length > 1 && (
          <span style={{
            padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)',
            background: 'rgba(0,0,0,0.65)', color: '#93c5fd', fontSize: 11, fontFamily: 'monospace'
          }}>
            {currentIndex + 1} / {playlist.length} · {currentItem.mediaName}
          </span>
        )}
      </div>
    </div>
  );
}
