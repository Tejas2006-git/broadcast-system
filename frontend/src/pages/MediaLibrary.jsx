import React, { useEffect, useState, useRef, useCallback } from 'react';
import axios from 'axios';
import {
  Upload, Image, FileText, Trash2, Search, X, Film, Eye, Plus,
  AlertTriangle, CheckSquare, Square, RefreshCw, CheckCircle2, HardDrive
} from 'lucide-react';
import { getMediaUrl } from '../utils/api';
import {
  fetchStorageCapabilities,
  uploadMediaWithProgress,
  abortChunkedSession
} from '../utils/uploader';

const FILTERS = ['all', 'image', 'video', 'pdf', 'announcement'];

function Toast({ msg, type, onClose }) {
  useEffect(() => {
    const t = setTimeout(onClose, 4500);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <div className={`toast toast-${type}`}>
      <span style={{ flex: 1 }}>{msg}</span>
      <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
        <X size={16} />
      </button>
    </div>
  );
}

function getIcon(type) {
  if (type === 'image') return <Image size={18} color="#3b82f6" />;
  if (type === 'video') return <Film size={18} color="#8b5cf6" />;
  if (type === 'pdf') return <FileText size={18} color="#f59e0b" />;
  return <FileText size={18} color="#10b981" />;
}

function formatBytes(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AnnouncementModal({ onClose, onSave }) {
  const [form, setForm] = useState({ title: '', content: '' });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await axios.post('/api/media/announcement', form);
      onSave();
      onClose();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to create announcement');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <h3 className="modal-title" style={{ margin: 0 }}>Create Announcement</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label>Announcement Title *</label>
            <input
              className="input"
              placeholder="Enter title..."
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              required
            />
          </div>
          <div style={{ marginBottom: 24 }}>
            <label>Content *</label>
            <textarea
              className="input"
              placeholder="Enter announcement text..."
              value={form.content}
              onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
              rows={6}
              style={{ resize: 'vertical' }}
              required
            />
          </div>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Creating...' : 'Create Announcement'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function PreviewModal({ media, onClose }) {
  if (!media) return null;
  const [announcementText, setAnnouncementText] = useState(null);

  useEffect(() => {
    if (media.file_type === 'announcement' && media.file_path) {
      fetch(getMediaUrl(media.file_path))
        .then((r) => r.json())
        .then((d) => setAnnouncementText(d))
        .catch(() => setAnnouncementText({ title: media.original_name, content: 'Content could not be loaded.' }));
    }
  }, [media]);

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 720 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>{media.original_name}</h3>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {media.file_type} • {formatBytes(media.file_size)}
            </p>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>
        <div style={{ background: '#000', borderRadius: 10, overflow: 'hidden', minHeight: 220, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {media.file_type === 'image' && (
            <img src={getMediaUrl(media.file_path)} alt={media.original_name} style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain' }} />
          )}
          {media.file_type === 'video' && (
            <video src={getMediaUrl(media.file_path)} controls style={{ maxWidth: '100%', maxHeight: '60vh' }} />
          )}
          {media.file_type === 'announcement' && (
            <div style={{ padding: 32, textAlign: 'center', width: '100%' }}>
              <FileText size={40} color="#10b981" style={{ marginBottom: 16 }} />
              <h4 style={{ fontSize: 20, color: '#f1f5f9', marginBottom: 12, fontWeight: 700 }}>{announcementText?.title || media.original_name}</h4>
              <p style={{ color: 'var(--text-secondary)', fontSize: 15, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                {announcementText?.content || 'Loading announcement...'}
              </p>
            </div>
          )}
          {media.file_type === 'pdf' && (
            <iframe src={getMediaUrl(media.file_path)} style={{ width: '100%', height: 420, border: 'none' }} title={media.original_name} />
          )}
        </div>
        <button className="btn btn-secondary" style={{ marginTop: 20 }} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

function DeleteConfirmModal({ target, usage, loading, deleting, onClose, onConfirmDelete, onDetachAndDelete }) {
  if (!target) return null;
  const inUse = Boolean(usage?.inUse);

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 520 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 style={{ fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10, color: inUse ? '#fbbf24' : '#f87171' }}>
            <AlertTriangle size={20} />
            {inUse ? 'Media In Active Use' : 'Delete Uploaded File'}
          </h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>

        <p style={{ fontSize: 14, color: 'var(--text-primary)', marginBottom: 12 }}>
          File: <strong>{target.original_name}</strong> ({formatBytes(target.file_size)})
        </p>

        {loading ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
            Checking active broadcasts &amp; displays...
          </div>
        ) : inUse ? (
          <div style={{
            padding: 14, borderRadius: 10, marginBottom: 18,
            background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.35)'
          }}>
            <p style={{ fontSize: 13, color: '#fbbf24', fontWeight: 600, marginBottom: 8 }}>
              This file cannot be deleted directly because it is currently playing or scheduled:
            </p>
            {usage.activeBroadcasts?.length > 0 && (
              <ul style={{ fontSize: 12, color: 'var(--text-secondary)', paddingLeft: 18, marginBottom: 6 }}>
                {usage.activeBroadcasts.map((b) => (
                  <li key={b.id}>{b.title} ({b.broadcast_id} · {b.status})</li>
                ))}
              </ul>
            )}
            {usage.activeDisplays?.length > 0 && (
              <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Displays: {usage.activeDisplays.map((d) => `${d.name} (${d.display_id})`).join(', ')}
              </p>
            )}
            <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>
              Choose <strong>Remove from Broadcast &amp; Delete</strong> to detach it from active broadcasts/playlists cleanly before deleting the stored file.
            </p>
          </div>
        ) : (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 20 }}>
            This permanently deletes the actual file from cloud/server storage and removes its record from the Media Library. This action cannot be undone.
          </p>
        )}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={deleting}>
            Cancel
          </button>
          {!loading && !inUse && (
            <button type="button" className="btn btn-danger" onClick={onConfirmDelete} disabled={deleting}>
              {deleting ? 'Deleting...' : 'Delete Permanently'}
            </button>
          )}
          {!loading && inUse && (
            <button type="button" className="btn btn-danger" onClick={onDetachAndDelete} disabled={deleting}>
              {deleting ? 'Removing & Deleting...' : 'Remove from Broadcast & Delete'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function MediaLibrary() {
  const [media, setMedia] = useState([]);
  const [loading, setLoading] = useState(true);
  const [storageCaps, setStorageCaps] = useState({ maxFileSizeMB: 500, chunkSizeBytes: 6 * 1024 * 1024, storageMode: 'railway-s3' });
  const [uploadTasks, setUploadTasks] = useState([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState(null);
  const [showAnnouncement, setShowAnnouncement] = useState(false);
  const [previewMedia, setPreviewMedia] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Safe single-delete modal state
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteUsage, setDeleteUsage] = useState(null);
  const [checkingUsage, setCheckingUsage] = useState(false);
  const [deletingOne, setDeletingOne] = useState(false);

  const fileInputRef = useRef(null);

  const showToast = useCallback((msg, type = 'success') => setToast({ msg, type }), []);

  const fetchMedia = useCallback(async () => {
    try {
      const params = {};
      if (filter !== 'all') params.type = filter;
      if (search) params.search = search;
      const res = await axios.get('/api/media', { params });
      if (res.data.success) setMedia(res.data.data);
    } catch {
      showToast('Failed to load media', 'error');
    } finally {
      setLoading(false);
    }
  }, [filter, search, showToast]);

  useEffect(() => {
    fetchMedia();
  }, [fetchMedia]);

  useEffect(() => {
    fetchStorageCapabilities().then(setStorageCaps);
  }, []);

  const updateTask = useCallback((taskId, patch) => {
    setUploadTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
  }, []);

  const runTaskUpload = useCallback(async (task) => {
    const controller = new AbortController();
    updateTask(task.id, {
      status: 'uploading',
      error: null,
      abortController: controller,
      message: task.sessionId ? 'Resuming upload...' : 'Preparing upload...'
    });

    try {
      const result = await uploadMediaWithProgress({
        file: task.file,
        existingSessionId: task.sessionId || null,
        chunkSizeBytes: storageCaps.chunkSizeBytes || 6 * 1024 * 1024,
        maxFileSizeMB: storageCaps.maxFileSizeMB || 500,
        signal: controller.signal,
        onProgress: (prog) => {
          updateTask(task.id, {
            percent: prog.percent,
            status: prog.status,
            message: prog.message,
            sessionId: prog.sessionId || task.sessionId || null
          });
        }
      });

      updateTask(task.id, {
        percent: 100,
        status: 'completed',
        message: 'Uploaded & saved',
        media: result.media,
        abortController: null
      });
      await fetchMedia();
      showToast(`Uploaded "${task.name}" successfully`);
    } catch (err) {
      if (err.name === 'CanceledError' || err.name === 'AbortError' || controller.signal.aborted) {
        updateTask(task.id, { status: 'cancelled', message: 'Upload cancelled', abortController: null });
        return;
      }
      const msg = err.response?.data?.message || err.message || 'Upload failed';
      updateTask(task.id, {
        status: 'failed',
        message: msg,
        error: msg,
        sessionId: err.sessionId || task.sessionId || null,
        abortController: null
      });
      showToast(`Upload failed for "${task.name}": ${msg}`, 'error');
    }
  }, [storageCaps, updateTask, fetchMedia, showToast]);

  const handleFilesSelected = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const newTasks = files.map((file, idx) => ({
      id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      name: file.name,
      size: file.size,
      percent: 0,
      status: 'queued',
      message: 'Queued...',
      sessionId: null,
      error: null,
      abortController: null
    }));

    setUploadTasks((prev) => [...newTasks, ...prev]);
    if (fileInputRef.current) fileInputRef.current.value = '';

    for (const task of newTasks) {
      await runTaskUpload(task);
    }
  };

  const handleRetryTask = (task) => {
    runTaskUpload(task);
  };

  const handleCancelTask = async (task) => {
    task.abortController?.abort();
    if (task.sessionId) {
      await abortChunkedSession(task.sessionId);
    }
    setUploadTasks((prev) => prev.filter((t) => t.id !== task.id));
  };

  const openDeleteModal = async (item) => {
    setDeleteTarget(item);
    setDeleteUsage(null);
    setCheckingUsage(true);
    try {
      const res = await axios.get(`/api/media/${item.id}/usage`);
      if (res.data?.success) {
        setDeleteUsage(res.data.data);
      }
    } catch {
      // fallback: server DELETE still enforces 409 check
    } finally {
      setCheckingUsage(false);
    }
  };

  const executeDelete = async (forceDetach = false) => {
    if (!deleteTarget) return;
    setDeletingOne(true);
    try {
      const url = forceDetach ? `/api/media/${deleteTarget.id}?force=true` : `/api/media/${deleteTarget.id}`;
      await axios.delete(url);
      showToast(`Deleted "${deleteTarget.original_name}" from storage and Media Library`);
      setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id));
      setDeleteTarget(null);
      setDeleteUsage(null);
      fetchMedia();
    } catch (err) {
      if (err.response?.status === 409 && err.response.data?.data) {
        setDeleteUsage(err.response.data.data);
      } else {
        showToast(err.response?.data?.message || 'Failed to delete media', 'error');
      }
    } finally {
      setDeletingOne(false);
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectUnused = () => {
    const unused = media
      .filter((m) => Number(m.active_broadcast_count || 0) === 0 && Number(m.active_display_count || 0) === 0)
      .map((m) => m.id);
    setSelectedIds(unused);
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Permanently delete ${selectedIds.length} selected file(s)? Active in-use files will be skipped safely.`)) {
      return;
    }
    setBulkDeleting(true);
    try {
      const res = await axios.post('/api/media/delete-batch', { ids: selectedIds });
      const data = res.data?.data || {};
      const deletedCount = data.deletedIds?.length || 0;
      const skippedCount = data.skipped?.length || 0;
      if (skippedCount > 0) {
        showToast(`${deletedCount} deleted; ${skippedCount} skipped because they are in active broadcasts/displays`, 'error');
      } else {
        showToast(`${deletedCount} file(s) permanently deleted from storage`);
      }
      setSelectedIds([]);
      fetchMedia();
    } catch (err) {
      showToast(err.response?.data?.message || 'Bulk delete failed', 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    handleFilesSelected(e.dataTransfer.files);
  };

  const activeUploads = uploadTasks.some((t) => t.status === 'uploading' || t.status === 'retrying' || t.status === 'queued');

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      {showAnnouncement && (
        <AnnouncementModal
          onClose={() => setShowAnnouncement(false)}
          onSave={() => { fetchMedia(); showToast('Announcement created'); }}
        />
      )}
      {previewMedia && <PreviewModal media={previewMedia} onClose={() => setPreviewMedia(null)} />}
      {deleteTarget && (
        <DeleteConfirmModal
          target={deleteTarget}
          usage={deleteUsage}
          loading={checkingUsage}
          deleting={deletingOne}
          onClose={() => !deletingOne && setDeleteTarget(null)}
          onConfirmDelete={() => executeDelete(false)}
          onDetachAndDelete={() => executeDelete(true)}
        />
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 className="page-title">Media Library</h1>
          <p className="page-subtitle">Upload images, large videos (up to {storageCaps.maxFileSizeMB} MB), PDFs, and announcements</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={() => setShowAnnouncement(true)}>
            <Plus size={16} /> New Announcement
          </button>
          <button className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
            <Upload size={16} /> Upload Media
          </button>
        </div>
      </div>

      {/* Storage status banner */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10,
        padding: '10px 16px', borderRadius: 10, marginBottom: 18,
        background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.22)', fontSize: 12, color: '#cbd5e1'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <HardDrive size={15} color="#3b82f6" />
          <span>
            Storage: <strong>{storageCaps.storageMode === 'railway-s3' ? 'Railway Persistent S3 Bucket' : storageCaps.storageMode}</strong> · Max file size: <strong>{storageCaps.maxFileSizeMB} MB</strong> · Chunked &amp; resumable ({Math.round((storageCaps.chunkSizeBytes || 6291456) / (1024 * 1024))} MB parts)
          </span>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/mp4,video/webm,video/ogg,application/pdf"
        style={{ display: 'none' }}
        onChange={(e) => handleFilesSelected(e.target.files)}
      />

      {/* Drag & Drop Zone */}
      <div
        className="card"
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        style={{
          marginBottom: 20, border: `2px dashed ${dragOver ? '#3b82f6' : 'var(--border)'}`,
          background: dragOver ? 'rgba(59,130,246,0.05)' : 'transparent',
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', padding: '32px 24px', cursor: 'pointer',
          transition: 'all 0.2s', textAlign: 'center'
        }}
      >
        <Upload size={36} color={dragOver ? '#3b82f6' : '#64748b'} style={{ marginBottom: 12 }} />
        <p style={{ fontSize: 15, fontWeight: 600, color: dragOver ? '#3b82f6' : 'var(--text-secondary)', marginBottom: 4 }}>
          {activeUploads ? 'Uploading in progress — drop more files anytime' : dragOver ? 'Drop files here' : 'Drag & drop images or videos here, or click to browse'}
        </p>
        <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Supports JPG, PNG, MP4, WebM, PDF — streamed reliably up to {storageCaps.maxFileSizeMB} MB per file
        </p>
      </div>

      {/* Live Chunked Upload Queue */}
      {uploadTasks.length > 0 && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ fontSize: 15, fontWeight: 600 }}>Upload Progress</h3>
            {!activeUploads && (
              <button className="btn btn-secondary btn-sm" onClick={() => setUploadTasks([])}>Clear List</button>
            )}
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {uploadTasks.map((t) => (
              <div key={t.id} style={{ padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.name} <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: 11 }}>({formatBytes(t.size)})</span>
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <span style={{
                      fontSize: 11, fontWeight: 600,
                      color: t.status === 'completed' ? '#10b981' : t.status === 'failed' ? '#ef4444' : t.status === 'retrying' ? '#fbbf24' : '#60a5fa'
                    }}>
                      {t.message}
                    </span>
                    {t.status === 'failed' && (
                      <button type="button" className="btn btn-primary btn-sm" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => handleRetryTask(t)}>
                        <RefreshCw size={11} /> Retry
                      </button>
                    )}
                    {t.status !== 'completed' && (
                      <button type="button" className="btn btn-secondary btn-sm" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => handleCancelTask(t)}>
                        <X size={11} />
                      </button>
                    )}
                    {t.status === 'completed' && <CheckCircle2 size={15} color="#10b981" />}
                  </div>
                </div>
                <div style={{ width: '100%', height: 6, borderRadius: 999, background: '#1e293b', overflow: 'hidden' }}>
                  <div style={{
                    width: `${t.percent || 0}%`,
                    height: '100%',
                    background: t.status === 'failed' ? '#ef4444' : t.status === 'completed' ? '#10b981' : 'linear-gradient(90deg, #3b82f6, #8b5cf6)',
                    transition: 'width 0.25s ease'
                  }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters, Search & Bulk Delete Bar */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {FILTERS.map((f) => (
            <button
              key={f}
              className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setFilter(f)}
              style={{ textTransform: 'capitalize' }}
            >
              {f === 'all' ? 'All Media' : f}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, marginLeft: 'auto', flexWrap: 'wrap', alignItems: 'center' }}>
          {media.length > 0 && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={selectUnused}>
                <CheckSquare size={14} /> Select Unused
              </button>
              {selectedIds.length > 0 && (
                <>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedIds([])}>
                    <Square size={14} /> Clear ({selectedIds.length})
                  </button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={handleBulkDelete} disabled={bulkDeleting}>
                    <Trash2 size={14} /> {bulkDeleting ? 'Deleting...' : `Delete Selected (${selectedIds.length})`}
                  </button>
                </>
              )}
            </>
          )}
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 36, width: 220 }}
              placeholder="Search media..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Media Grid */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-muted)' }}>
          <div style={{ width: 40, height: 40, border: '3px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px' }} />
          Loading media...
        </div>
      ) : media.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 80 }}>
          <Image size={56} style={{ opacity: 0.15, marginBottom: 20, display: 'block', margin: '0 auto 20px' }} />
          <p style={{ fontSize: 18, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>No media found</p>
          <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>Upload images, videos, or create announcements</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(225px, 1fr))', gap: 16 }}>
          {media.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            const isInUse = Number(item.active_broadcast_count || 0) > 0 || Number(item.active_display_count || 0) > 0;
            return (
              <div
                key={item.id}
                className="card"
                style={{
                  padding: 0, overflow: 'hidden', transition: 'transform 0.2s, box-shadow 0.2s',
                  border: isSelected ? '2px solid #3b82f6' : undefined
                }}
              >
                {/* Thumbnail */}
                <div style={{ height: 144, background: '#0a0f1e', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden' }}>
                  {item.file_type === 'image' ? (
                    <img
                      src={getMediaUrl(item.file_path)}
                      alt={item.original_name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      onError={(e) => { e.target.style.display = 'none'; }}
                    />
                  ) : item.file_type === 'video' ? (
                    <video
                      src={getMediaUrl(item.file_path)}
                      muted
                      preload="metadata"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
                    />
                  ) : (
                    <div style={{ textAlign: 'center', color: item.file_type === 'announcement' ? '#10b981' : '#f59e0b' }}>
                      <FileText size={44} />
                      <p style={{ fontSize: 11, marginTop: 6, color: 'var(--text-muted)', textTransform: 'capitalize' }}>{item.file_type}</p>
                    </div>
                  )}

                  {/* Select checkbox */}
                  <button
                    type="button"
                    onClick={() => toggleSelect(item.id)}
                    style={{
                      position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: 5,
                      border: `2px solid ${isSelected ? '#3b82f6' : 'rgba(255,255,255,0.5)'}`,
                      background: isSelected ? '#3b82f6' : 'rgba(15,23,42,0.75)',
                      color: '#fff', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}
                    title="Select for batch delete"
                  >
                    {isSelected ? '✓' : ''}
                  </button>

                  {/* Type & Active badges */}
                  <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', gap: 4 }}>
                    <span className={`badge badge-${item.file_type === 'announcement' ? 'completed' : 'active'}`} style={{ fontSize: 10 }}>
                      {item.file_type}
                    </span>
                    {isInUse && (
                      <span className="badge badge-online" style={{ fontSize: 10 }} title="Used in active broadcast or display">
                        In Use
                      </span>
                    )}
                  </div>
                </div>

                {/* Info */}
                <div style={{ padding: '12px 14px' }}>
                  <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginBottom: 4 }}>
                    {item.original_name}
                  </p>
                  <p style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {formatBytes(item.file_size)} • {new Date(item.uploaded_at).toLocaleDateString()}
                  </p>
                  <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ flex: 1, justifyContent: 'center' }}
                      onClick={() => setPreviewMedia(item)}
                    >
                      <Eye size={13} /> Preview
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => openDeleteModal(item)}
                      title={isInUse ? 'In active use — click for safe removal options' : 'Delete file permanently'}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
