import React, { useEffect, useState, useRef } from 'react';
import axios from 'axios';
import { io } from 'socket.io-client';
import {
  Radio, CheckSquare, Square, Image, Film, FileText,
  ChevronRight, ChevronLeft, Zap, Users, User, X, AlertCircle, CheckCircle,
  Upload, ArrowUp, ArrowDown, Play, Repeat, Clock, GripVertical, Tv
} from 'lucide-react';
import { SOCKET_URL as API, getMediaUrl } from '../utils/api';
import { fetchStorageCapabilities, uploadMediaWithProgress } from '../utils/uploader';
import PlaylistPlayer from '../components/PlaylistPlayer';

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

function PlaylistPreviewModal({ playlist, loopPlaylist, imageDuration, onClose }) {
  if (!playlist || playlist.length === 0) return null;
  const previewItems = playlist.map((item, idx) => ({
    index: idx,
    mediaId: item.id,
    mediaName: item.original_name,
    fileType: item.file_type,
    filePath: item.file_path,
    mimeType: item.mime_type,
    durationSeconds: item.file_type !== 'video' ? imageDuration : null
  }));

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 820, width: '95%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h3 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Playlist Playback Preview</h3>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {previewItems.length} item(s) · {loopPlaylist ? 'Looping enabled' : 'Play once'} · Images: {imageDuration}s each
            </p>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>

        <div style={{ height: 420, background: '#000', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border)' }}>
          <PlaylistPlayer
            activeDisplayId="admin-preview"
            playlist={previewItems}
            broadcastId="preview"
            broadcastDbId="preview"
            loopPlaylist={loopPlaylist}
            imageDuration={imageDuration}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Close Preview</button>
        </div>
      </div>
    </div>
  );
}

export default function CreateBroadcast() {
  const [step, setStep] = useState(1);
  const [media, setMedia] = useState([]);
  const [displays, setDisplays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadPercent, setUploadPercent] = useState(0);
  const [storageCaps, setStorageCaps] = useState({ maxFileSizeMB: 500, chunkSizeBytes: 6 * 1024 * 1024 });
  const [broadcasting, setBroadcasting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [mediaFilter, setMediaFilter] = useState('all');

  // Playlist + target state
  const [playlist, setPlaylist] = useState([]);
  const [dragIndex, setDragIndex] = useState(null);
  const [selectedDisplays, setSelectedDisplays] = useState([]);
  const [broadcastType, setBroadcastType] = useState('group');
  const [individualAssignments, setIndividualAssignments] = useState({});
  const [config, setConfig] = useState({
    title: '',
    startTime: '',
    endTime: '',
    duration: '',
    imageDuration: 10,
    loopPlaylist: true,
    priority: 'normal',
    notes: ''
  });

  const fileInputRef = useRef(null);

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
      } catch {
        setError('Failed to load data. Please check if the server is running.');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
    fetchStorageCapabilities().then(setStorageCaps);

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

  const handleMultiUpload = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setError('');
    setUploading(true);
    setUploadPercent(0);
    setUploadStatus(`Preparing upload of ${files.length} file(s)...`);

    const uploadedItems = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const res = await uploadMediaWithProgress({
          file,
          chunkSizeBytes: storageCaps.chunkSizeBytes || 6 * 1024 * 1024,
          maxFileSizeMB: storageCaps.maxFileSizeMB || 500,
          onProgress: (prog) => {
            const overallPct = Math.round(((i + (prog.percent || 0) / 100) / files.length) * 100);
            setUploadPercent(overallPct);
            setUploadStatus(`[${i + 1}/${files.length}] ${file.name}: ${prog.message}`);
          }
        });
        if (res.media) {
          uploadedItems.push(res.media);
        }
      }

      if (uploadedItems.length > 0) {
        setMedia((prev) => [...uploadedItems, ...prev]);
        setPlaylist((prev) => [...prev, ...uploadedItems]);
        setUploadPercent(100);
        setUploadStatus(`${uploadedItems.length} file(s) uploaded and added to playlist`);
        setTimeout(() => { setUploadStatus(''); setUploadPercent(0); }, 3500);
      }
    } catch (err) {
      if (uploadedItems.length > 0) {
        setMedia((prev) => [...uploadedItems, ...prev]);
        setPlaylist((prev) => [...prev, ...uploadedItems]);
      }
      setError(err.response?.data?.message || err.message || 'Failed to upload selected files');
      setUploadStatus('');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const togglePlaylistItem = (item) => {
    setPlaylist((prev) => {
      const exists = prev.some((p) => p.id === item.id);
      if (exists) return prev.filter((p) => p.id !== item.id);
      return [...prev, item];
    });
  };

  const appendPlaylistItem = (item, e) => {
    e.stopPropagation();
    setPlaylist((prev) => [...prev, item]);
  };

  const removePlaylistAt = (index) => {
    setPlaylist((prev) => prev.filter((_, idx) => idx !== index));
  };

  const movePlaylistItem = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= playlist.length || fromIdx === toIdx) return;
    setPlaylist((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const toggleDisplay = (d) => {
    setSelectedDisplays((prev) =>
      prev.find((x) => x.id === d.id) ? prev.filter((x) => x.id !== d.id) : [...prev, d]
    );
  };

  const selectAll = () => setSelectedDisplays([...displays]);
  const selectOnlineTvs = () => {
    const online = displays.filter((d) => d.status === 'online');
    setSelectedDisplays(online.length > 0 ? online : displays.filter((d) => d.display_id?.startsWith('TV')));
  };
  const clearAll = () => setSelectedDisplays([]);

  const getMediaIcon = (type) => {
    if (type === 'image') return <Image size={18} color="#3b82f6" />;
    if (type === 'video') return <Film size={18} color="#8b5cf6" />;
    return <FileText size={18} color="#10b981" />;
  };

  const canProceed = () => {
    if (step === 1) return playlist.length > 0;
    if (step === 2) return selectedDisplays.length > 0;
    if (step === 3) {
      if (broadcastType === 'individual') {
        return selectedDisplays.every((d) => individualAssignments[d.id]);
      }
      return playlist.length > 0;
    }
    if (step === 4) return config.title.trim() !== '';
    return true;
  };

  const handleBroadcast = async () => {
    setError('');
    setBroadcasting(true);
    try {
      const effectiveType = broadcastType === 'individual'
        ? 'individual'
        : playlist.length > 1
          ? 'playlist'
          : 'group';

      const payload = {
        title: config.title.trim(),
        broadcast_type: effectiveType,
        start_time: config.startTime ? new Date(config.startTime).toISOString() : null,
        end_time: config.endTime ? new Date(config.endTime).toISOString() : null,
        duration: config.duration || null,
        loopPlaylist: config.loopPlaylist,
        imageDuration: Number(config.imageDuration) || 10,
        priority: config.priority,
        notes: config.notes
      };

      if (effectiveType === 'individual') {
        payload.assignments = selectedDisplays.map((d) => ({
          displayId: d.display_id,
          mediaId: individualAssignments[d.id].id
        }));
      } else {
        payload.mediaId = playlist[0].id;
        payload.playlistItems = playlist.map((item) => ({
          mediaId: item.id,
          durationSeconds: item.file_type !== 'video' ? (Number(config.imageDuration) || 10) : null
        }));
        payload.displayIds = selectedDisplays.map((d) => d.display_id);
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
    } finally {
      setBroadcasting(false);
    }
  };

  const reset = () => {
    setStep(1);
    setPlaylist([]);
    setSelectedDisplays([]);
    setBroadcastType('group');
    setIndividualAssignments({});
    setConfig({
      title: '', startTime: '', endTime: '', duration: '',
      imageDuration: 10, loopPlaylist: true, priority: 'normal', notes: ''
    });
    setResult(null);
    setError('');
  };

  if (loading) {
    return (
      <div style={{ padding: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: 48, height: 48, border: '3px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px' }} />
          <p style={{ color: 'var(--text-muted)' }}>Loading broadcast manager...</p>
        </div>
      </div>
    );
  }

  const steps = ['Select Media / Playlist', 'Select Target TVs', 'Broadcast Mode', 'Configure', 'Publish'];
  const filteredMedia = mediaFilter === 'all' ? media : media.filter((m) => m.file_type === mediaFilter);
  const onlineCount = displays.filter((d) => d.status === 'online').length;

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {showPreview && (
        <PlaylistPreviewModal
          playlist={playlist}
          loopPlaylist={config.loopPlaylist}
          imageDuration={Number(config.imageDuration) || 10}
          onClose={() => setShowPreview(false)}
        />
      )}

      <div style={{ marginBottom: 28 }}>
        <h1 className="page-title">Create Broadcast &amp; Playlist</h1>
        <p className="page-subtitle">Select single media or build an ordered multi-video &amp; image playlist to publish to your TVs</p>
      </div>

      {/* Step Progress */}
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 32, overflowX: 'auto', paddingBottom: 8 }}>
        {steps.map((label, i) => (
          <React.Fragment key={i}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, minWidth: 90 }}>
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

      {/* ===== STEP 1: SELECT MULTIPLE MEDIA & BUILD PLAYLIST ===== */}
      {step === 1 && (
        <div style={{ display: 'grid', gap: 20 }}>
          {/* Active Playlist Queue */}
          <div className="card" style={{ border: playlist.length > 0 ? '1px solid rgba(59,130,246,0.35)' : undefined }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
              <div>
                <h3 style={{ fontSize: 17, fontWeight: 700 }}>
                  Playlist Queue ({playlist.length} {playlist.length === 1 ? 'item' : 'items'})
                </h3>
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  TVs play items in order automatically (#1 → #{Math.max(1, playlist.length)}). Drag or use arrows to reorder.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,video/mp4,video/webm,video/ogg,application/pdf"
                  style={{ display: 'none' }}
                  onChange={(e) => handleMultiUpload(e.target.files)}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  <Upload size={14} /> {uploading ? 'Uploading...' : 'Add Media (Multi-File)'}
                </button>
                {playlist.length > 0 && (
                  <>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowPreview(true)}>
                      <Play size={14} /> Preview Playlist
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPlaylist([])}>
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>

            {uploadStatus && (
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', color: '#34d399', fontSize: 12, marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: uploading ? 6 : 0 }}>
                  <span>{uploadStatus}</span>
                  {uploading && <span>{uploadPercent}%</span>}
                </div>
                {uploading && (
                  <div style={{ width: '100%', height: 5, borderRadius: 999, background: '#1e293b', overflow: 'hidden' }}>
                    <div style={{ width: `${uploadPercent}%`, height: '100%', background: 'linear-gradient(90deg, #3b82f6, #8b5cf6)', transition: 'width 0.2s ease' }} />
                  </div>
                )}
              </div>
            )}

            {playlist.length === 0 ? (
              <div style={{
                padding: '24px 16px', textAlign: 'center', borderRadius: 10,
                border: '1px dashed var(--border)', color: 'var(--text-muted)', fontSize: 13
              }}>
                Click <strong>Add Media (Multi-File)</strong> above to upload multiple videos/images, or select items from your Media Library below.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {playlist.map((item, idx) => (
                  <div
                    key={`${item.id}-${idx}`}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex !== null) movePlaylistItem(dragIndex, idx);
                      setDragIndex(null);
                    }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px',
                      borderRadius: 10, background: 'var(--bg-secondary)',
                      border: dragIndex === idx ? '1px solid #3b82f6' : '1px solid var(--border)'
                    }}
                  >
                    <GripVertical size={16} color="var(--text-muted)" style={{ cursor: 'grab', flexShrink: 0 }} />
                    <span style={{
                      minWidth: 28, height: 24, borderRadius: 6, background: 'rgba(59,130,246,0.16)',
                      color: '#60a5fa', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'monospace'
                    }}>
                      #{idx + 1}
                    </span>

                    <div style={{ width: 48, height: 34, borderRadius: 6, overflow: 'hidden', background: '#050811', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {item.file_type === 'image' ? (
                        <img src={getMediaUrl(item.file_path)} alt={item.original_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        getMediaIcon(item.file_type)
                      )}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.original_name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'capitalize' }}>
                        {item.file_type} {item.file_type !== 'video' ? `· ${config.imageDuration || 10}s display` : '· Plays until video ends'}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '4px 8px' }}
                        onClick={() => movePlaylistItem(idx, idx - 1)}
                        disabled={idx === 0}
                        title="Move Up"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '4px 8px' }}
                        onClick={() => movePlaylistItem(idx, idx + 1)}
                        disabled={idx === playlist.length - 1}
                        title="Move Down"
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '4px 8px', color: '#f87171' }}
                        onClick={() => removePlaylistAt(idx)}
                        title="Remove from Playlist"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Media Library Picker */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
              <div>
                <h3 style={{ fontSize: 17, fontWeight: 600, marginBottom: 4 }}>Media Library ({media.length} files)</h3>
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>Click items to add/remove them from the broadcast playlist</p>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {['all', 'video', 'image', 'pdf', 'announcement'].map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`btn btn-sm ${mediaFilter === t ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setMediaFilter(t)}
                    style={{ textTransform: 'capitalize' }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {filteredMedia.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
                <Image size={44} style={{ opacity: 0.2, marginBottom: 12 }} />
                <p>No media found. Use <strong>Add Media (Multi-File)</strong> above to upload videos or images.</p>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14 }}>
                {filteredMedia.map((item) => {
                  const firstOrder = playlist.findIndex((p) => p.id === item.id);
                  const isSelected = firstOrder !== -1;
                  return (
                    <div
                      key={item.id}
                      onClick={() => togglePlaylistItem(item)}
                      style={{
                        border: `2px solid ${isSelected ? '#3b82f6' : 'var(--border)'}`,
                        borderRadius: 12, overflow: 'hidden', cursor: 'pointer',
                        background: isSelected ? 'rgba(59,130,246,0.08)' : 'var(--bg-secondary)',
                        transition: 'all 0.2s',
                        boxShadow: isSelected ? '0 0 0 3px rgba(59,130,246,0.18)' : 'none'
                      }}
                    >
                      <div style={{ height: 118, background: '#0a0f1e', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                        {item.file_type === 'image' ? (
                          <img src={getMediaUrl(item.file_path)} alt={item.original_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={(e) => { e.target.style.display = 'none'; }} />
                        ) : (
                          <div style={{ textAlign: 'center' }}>{getMediaIcon(item.file_type)}</div>
                        )}
                        {isSelected && (
                          <div style={{
                            position: 'absolute', top: 8, right: 8, padding: '3px 8px', borderRadius: 999,
                            background: '#3b82f6', color: '#fff', fontSize: 11, fontWeight: 700
                          }}>
                            #{firstOrder + 1}
                          </div>
                        )}
                      </div>
                      <div style={{ padding: '10px 12px' }}>
                        <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.original_name}
                        </p>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {getMediaIcon(item.file_type)}
                            <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'capitalize' }}>{item.file_type}</span>
                          </div>
                          {isSelected && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '2px 6px', fontSize: 10 }}
                              onClick={(e) => appendPlaylistItem(item, e)}
                              title="Add again to playlist"
                            >
                              + Add Again
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== STEP 2: SELECT DISPLAYS ===== */}
      {step === 2 && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 4 }}>Step 2: Select Target TV(s) / Displays</h3>
              <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>
                {selectedDisplays.length} of {displays.length} selected ({onlineCount} currently online)
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={selectOnlineTvs}>
                <Tv size={14} /> All Connected TVs ({onlineCount})
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={selectAll}>
                <CheckSquare size={14} /> Select All
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={clearAll}>
                <Square size={14} /> Clear All
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {displays.map((d) => {
              const isSel = selectedDisplays.find((x) => x.id === d.id);
              return (
                <div
                  key={d.id}
                  onClick={() => toggleDisplay(d)}
                  style={{
                    padding: '14px 16px', borderRadius: 10, cursor: 'pointer',
                    border: `2px solid ${isSel ? '#3b82f6' : 'var(--border)'}`,
                    background: isSel ? 'rgba(59,130,246,0.08)' : 'var(--bg-secondary)',
                    display: 'flex', alignItems: 'center', gap: 14, transition: 'all 0.2s'
                  }}
                >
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
          <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Step 3: Broadcast Mode</h3>
          <p style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 24 }}>
            Choose how your selected media/playlist will be distributed
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginBottom: 24 }}>
            {[
              {
                type: 'group',
                icon: <Users size={28} />,
                title: playlist.length > 1 ? `Playlist Broadcast (${playlist.length} items)` : 'Group Broadcast',
                desc: playlist.length > 1
                  ? 'Play the ordered media playlist sequentially on all selected TVs automatically'
                  : 'Send the selected content to all selected displays simultaneously',
                color: '#3b82f6'
              },
              {
                type: 'individual',
                icon: <User size={28} />,
                title: 'Individual Broadcast',
                desc: 'Assign different single media items to each selected display',
                color: '#8b5cf6'
              }
            ].map((opt) => (
              <div
                key={opt.type}
                onClick={() => setBroadcastType(opt.type)}
                style={{
                  padding: 24, borderRadius: 14, cursor: 'pointer',
                  border: `2px solid ${broadcastType === opt.type ? opt.color : 'var(--border)'}`,
                  background: broadcastType === opt.type ? `${opt.color}11` : 'var(--bg-secondary)',
                  transition: 'all 0.2s', textAlign: 'center'
                }}
              >
                <div style={{ color: broadcastType === opt.type ? opt.color : 'var(--text-muted)', marginBottom: 12 }}>{opt.icon}</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: broadcastType === opt.type ? 'var(--text-primary)' : 'var(--text-secondary)', marginBottom: 8 }}>{opt.title}</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{opt.desc}</div>
              </div>
            ))}
          </div>

          {broadcastType === 'group' && playlist.length > 0 && (
            <div style={{ padding: 16, borderRadius: 10, background: 'rgba(59,130,246,0.06)', border: '1px solid rgba(59,130,246,0.2)' }}>
              <p style={{ fontSize: 13, fontWeight: 600, color: '#60a5fa', marginBottom: 8 }}>Playback Order Preview:</p>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                {playlist.map((p, idx) => `${idx + 1}. ${p.original_name}`).join('  →  ')}
                {config.loopPlaylist ? '  →  (Repeat from #1)' : ''}
              </p>
            </div>
          )}

          {broadcastType === 'individual' && (
            <div>
              <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 16, color: '#8b5cf6' }}>Assign Content to Each Display</h4>
              <div style={{ display: 'grid', gap: 12 }}>
                {selectedDisplays.map((d) => (
                  <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '14px 16px', background: 'var(--bg-secondary)', borderRadius: 10, border: '1px solid var(--border)', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 150 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{d.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{d.display_id}</div>
                    </div>
                    <ChevronRight size={16} color="var(--text-muted)" />
                    <select
                      className="select"
                      style={{ width: 240 }}
                      value={individualAssignments[d.id]?.id || ''}
                      onChange={(e) => {
                        const med = media.find((m) => m.id === parseInt(e.target.value, 10));
                        setIndividualAssignments((prev) => ({ ...prev, [d.id]: med || null }));
                      }}
                    >
                      <option value="">— Select content —</option>
                      {media.map((m) => <option key={m.id} value={m.id}>{m.original_name}</option>)}
                    </select>
                    {individualAssignments[d.id] && <span style={{ color: '#10b981', fontSize: 18 }}>✓</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== STEP 4: CONFIGURE PLAYLIST & SCHEDULE ===== */}
      {step === 4 && (
        <div className="card">
          <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Step 4: Configure Playlist &amp; Schedule</h3>
          <p style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 24 }}>Set broadcast title, looping, image display duration, and schedule</p>
          <div style={{ display: 'grid', gap: 20 }}>
            <div>
              <label>Broadcast Title *</label>
              <input
                className="input"
                placeholder="e.g. Campus Events Playlist - Dec 2026"
                value={config.title}
                onChange={(e) => setConfig((c) => ({ ...c, title: e.target.value }))}
              />
            </div>

            {broadcastType !== 'individual' && (
              <div className="grid grid-2">
                <div style={{ padding: 14, borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Repeat size={15} color="#3b82f6" /> Loop Playlist Continuously
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      Automatically repeat from Item #1 after the last item finishes
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.loopPlaylist}
                    onChange={(e) => setConfig((c) => ({ ...c, loopPlaylist: e.target.checked }))}
                    style={{ width: 20, height: 20, cursor: 'pointer' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Clock size={14} color="#8b5cf6" /> Image Display Duration (seconds)
                  </label>
                  <input
                    className="input"
                    type="number"
                    min={2}
                    max={3600}
                    value={config.imageDuration}
                    onChange={(e) => setConfig((c) => ({ ...c, imageDuration: e.target.value }))}
                  />
                  <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                    Videos play for their full length automatically; images advance after this many seconds
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-2">
              <div>
                <label>Start Date &amp; Time</label>
                <input
                  className="input"
                  type="datetime-local"
                  value={config.startTime}
                  onChange={(e) => setConfig((c) => ({ ...c, startTime: e.target.value }))}
                />
                <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Leave blank to publish immediately</p>
              </div>
              <div>
                <label>End Date &amp; Time</label>
                <input
                  className="input"
                  type="datetime-local"
                  value={config.endTime}
                  onChange={(e) => setConfig((c) => ({ ...c, endTime: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-2">
              <div>
                <label>Overall Schedule Duration (seconds, optional)</label>
                <input
                  className="input"
                  type="number"
                  placeholder="Optional"
                  value={config.duration}
                  onChange={(e) => setConfig((c) => ({ ...c, duration: e.target.value }))}
                />
              </div>
              <div>
                <label>Priority</label>
                <select
                  className="select"
                  value={config.priority}
                  onChange={(e) => setConfig((c) => ({ ...c, priority: e.target.value }))}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div>
              <label>Notes (optional)</label>
              <textarea
                className="input"
                placeholder="Additional notes for this broadcast..."
                value={config.notes}
                onChange={(e) => setConfig((c) => ({ ...c, notes: e.target.value }))}
                rows={3}
                style={{ resize: 'vertical' }}
              />
            </div>

            {/* Summary */}
            <div style={{ padding: 20, background: 'rgba(59,130,246,0.06)', borderRadius: 12, border: '1px solid rgba(59,130,246,0.2)' }}>
              <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 14, color: '#3b82f6' }}>Broadcast Summary</h4>
              <div style={{ display: 'grid', gap: 8 }}>
                {[
                  ['Mode', broadcastType === 'individual' ? 'Individual Assignment' : (playlist.length > 1 ? `Playlist (${playlist.length} items)` : 'Single Media')],
                  ['Playlist Order', broadcastType === 'individual' ? 'Assigned per TV' : playlist.map((p, i) => `#${i + 1} ${p.original_name}`).join(' → ')],
                  ['Looping', broadcastType === 'individual' ? 'N/A' : (config.loopPlaylist ? 'Enabled (Repeats automatically)' : 'Disabled (Play once)')],
                  ['Image Duration', `${config.imageDuration || 10} seconds`],
                  ['Target TVs', `${selectedDisplays.length} display(s): ${selectedDisplays.map((d) => d.display_id).join(', ')}`],
                  ['Schedule', config.startTime ? new Date(config.startTime).toLocaleString() : 'Immediate']
                ].map(([key, val]) => (
                  <div key={key} style={{ display: 'flex', gap: 12 }}>
                    <span style={{ fontSize: 13, color: 'var(--text-muted)', width: 120, flexShrink: 0 }}>{key}</span>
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
        <div className="card" style={{ textAlign: 'center', padding: 48 }}>
          <div style={{ width: 76, height: 76, borderRadius: '50%', background: 'rgba(16,185,129,0.15)', border: '3px solid #10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
            <CheckCircle size={38} color="#10b981" />
          </div>
          <h2 style={{ fontSize: 24, fontWeight: 800, color: '#10b981', marginBottom: 8 }}>
            {result.playlist?.length > 1 ? 'Playlist Published!' : 'Broadcast Started!'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 15, marginBottom: 28 }}>
            Content is now being delivered to {result.displayCount} display(s) in real-time
          </p>

          <div style={{ display: 'inline-grid', gap: 10, textAlign: 'left', background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 14, padding: 22, marginBottom: 24, minWidth: 340, maxWidth: '100%' }}>
            {[
              ['Broadcast ID', result.broadcastId],
              ['Title', result.broadcast?.title],
              ['Display Count', `${result.displayCount} display(s)`],
              ['Playlist Items', result.playlist?.length ? `${result.playlist.length} item(s): ${result.playlist.map((p) => p.mediaName).join(' → ')}` : playlist[0]?.original_name],
              ['Status', result.status === 'active' ? 'Live Now' : 'Scheduled']
            ].map(([key, val]) => (
              <div key={key} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                <span style={{ fontSize: 13, color: 'var(--text-muted)', width: 110, flexShrink: 0 }}>{key}</span>
                <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 600 }}>{val}</span>
              </div>
            ))}
          </div>

          <div style={{ padding: 16, background: 'rgba(59,130,246,0.08)', borderRadius: 10, border: '1px solid rgba(59,130,246,0.2)', marginBottom: 24, textAlign: 'left' }}>
            <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 8, fontWeight: 600 }}>Live Delivery &amp; Playback Status:</p>
            <div style={{ display: 'grid', gap: 6 }}>
              {(result.deliveryResults || selectedDisplays.map((d) => ({ displayId: d.display_id, displayName: d.name, status: 'pending' }))).map((d) => (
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
          <button className="btn btn-secondary" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={step === 1}>
            <ChevronLeft size={16} /> Back
          </button>
          {step < 4 ? (
            <button className="btn btn-primary" onClick={() => setStep((s) => s + 1)} disabled={!canProceed()}>
              Next <ChevronRight size={16} />
            </button>
          ) : (
            <button className="btn btn-success btn-lg" onClick={handleBroadcast} disabled={broadcasting || !canProceed()}>
              {broadcasting ? (
                <>
                  <div style={{ width: 18, height: 18, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                  Publishing...
                </>
              ) : (
                <>
                  <Zap size={18} /> {playlist.length > 1 ? 'Publish Playlist' : 'Start Broadcast'}
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
