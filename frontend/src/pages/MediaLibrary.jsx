import React, { useEffect, useState, useRef } from 'react';
import axios from 'axios';
import { Upload, Image, Video, FileText, Trash2, Search, X, Film, Eye, Plus } from 'lucide-react';

function Toast({ msg, type, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [onClose]);
  return <div className={`toast toast-${type}`}><span style={{ flex: 1 }}>{msg}</span><button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={16} /></button></div>;
}

import { getMediaUrl } from '../utils/api';
const FILTERS = ['all', 'image', 'video', 'pdf', 'announcement'];

function getIcon(type) {
  if (type === 'image') return <Image size={18} color="#3b82f6" />;
  if (type === 'video') return <Film size={18} color="#8b5cf6" />;
  if (type === 'pdf') return <FileText size={18} color="#f59e0b" />;
  return <FileText size={18} color="#10b981" />;
}

function formatBytes(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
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
    } finally { setLoading(false); }
  };
  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <h3 className="modal-title" style={{ margin: 0 }}>Create Announcement</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label>Announcement Title *</label>
            <input className="input" placeholder="Enter title..." value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))} required />
          </div>
          <div style={{ marginBottom: 24 }}>
            <label>Content *</label>
            <textarea className="input" placeholder="Enter announcement text..." value={form.content}
              onChange={e => setForm(f => ({ ...f, content: e.target.value }))} rows={6} style={{ resize: 'vertical' }} required />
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
        .then(r => r.json())
        .then(d => setAnnouncementText(d))
        .catch(() => setAnnouncementText({ title: media.original_name, content: 'Content could not be loaded.' }));
    }
  }, [media]);

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 700 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>{media.original_name}</h3>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{media.file_type} • {formatBytes(media.file_size)}</p>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ background: '#000', borderRadius: 10, overflow: 'hidden', minHeight: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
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
            <iframe src={getMediaUrl(media.file_path)} style={{ width: '100%', height: 400, border: 'none' }} title={media.original_name} />
          )}
        </div>
        <button className="btn btn-secondary" style={{ marginTop: 20 }} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

export default function MediaLibrary() {
  const [media, setMedia] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState(null);
  const [showAnnouncement, setShowAnnouncement] = useState(false);
  const [previewMedia, setPreviewMedia] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const fetchMedia = async () => {
    try {
      const params = {};
      if (filter !== 'all') params.type = filter;
      if (search) params.search = search;
      const res = await axios.get('/api/media', { params });
      if (res.data.success) setMedia(res.data.data);
    } catch { showToast('Failed to load media', 'error'); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchMedia(); }, [filter, search]);

  const handleUpload = async (files) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    let uploaded = 0;
    for (const file of files) {
      const formData = new FormData();
      formData.append('file', file);
      try {
        await axios.post('/api/media/upload', formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
        uploaded++;
      } catch (err) {
        showToast(`Failed to upload: ${file.name}`, 'error');
      }
    }
    setUploading(false);
    if (uploaded > 0) {
      showToast(`${uploaded} file(s) uploaded successfully`);
      fetchMedia();
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete "${item.original_name}"?`)) return;
    try {
      await axios.delete(`/api/media/${item.id}`);
      showToast('Media deleted');
      fetchMedia();
    } catch { showToast('Failed to delete media', 'error'); }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    handleUpload(e.dataTransfer.files);
  };

  return (
    <div style={{ padding: 32 }} className="fade-in">
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      {showAnnouncement && <AnnouncementModal onClose={() => setShowAnnouncement(false)} onSave={() => { fetchMedia(); showToast('Announcement created'); }} />}
      {previewMedia && <PreviewModal media={previewMedia} onClose={() => setPreviewMedia(null)} />}

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 28, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 className="page-title">Media Library</h1>
          <p className="page-subtitle">Upload and manage content for your displays</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn-secondary" onClick={() => setShowAnnouncement(true)}>
            <Plus size={16} /> New Announcement
          </button>
          <button className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
            <Upload size={16} /> Upload Media
          </button>
        </div>
      </div>

      <input ref={fileInputRef} type="file" multiple accept="image/*,video/mp4,video/webm,application/pdf"
        style={{ display: 'none' }} onChange={e => handleUpload(e.target.files)} />

      {/* Drag & Drop Zone */}
      <div
        className="card"
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        style={{
          marginBottom: 24, border: `2px dashed ${dragOver ? '#3b82f6' : 'var(--border)'}`,
          background: dragOver ? 'rgba(59,130,246,0.05)' : 'transparent',
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', padding: '40px 32px', cursor: 'pointer',
          transition: 'all 0.2s', textAlign: 'center'
        }}
        onClick={() => fileInputRef.current?.click()}
      >
        {uploading ? (
          <>
            <div style={{ width: 40, height: 40, border: '3px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', marginBottom: 12 }} />
            <p style={{ color: 'var(--text-secondary)', fontSize: 15 }}>Uploading files...</p>
          </>
        ) : (
          <>
            <Upload size={40} color={dragOver ? '#3b82f6' : '#334155'} style={{ marginBottom: 16 }} />
            <p style={{ fontSize: 16, fontWeight: 600, color: dragOver ? '#3b82f6' : 'var(--text-secondary)', marginBottom: 6 }}>
              {dragOver ? 'Drop files here' : 'Drag & drop files here'}
            </p>
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Supports: JPG, PNG, MP4, WebM, PDF — up to 500MB per file
            </p>
          </>
        )}
      </div>

      {/* Filters & Search */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {FILTERS.map(f => (
            <button key={f} className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setFilter(f)} style={{ textTransform: 'capitalize' }}>
              {f === 'all' ? 'All Media' : f}
            </button>
          ))}
        </div>
        <div style={{ position: 'relative', marginLeft: 'auto' }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input className="input" style={{ paddingLeft: 36, width: 240 }}
            placeholder="Search media..." value={search} onChange={e => setSearch(e.target.value)} />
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
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
          {media.map(item => (
            <div key={item.id} className="card" style={{ padding: 0, overflow: 'hidden', transition: 'transform 0.2s, box-shadow 0.2s', cursor: 'pointer' }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = '0 8px 30px rgba(0,0,0,0.3)'; }}
              onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = ''; }}>
              {/* Thumbnail */}
              <div style={{ height: 140, background: '#0a0f1e', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden' }}>
                {item.file_type === 'image' ? (
                  <img src={getMediaUrl(item.file_path)} alt={item.original_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { e.target.style.display = 'none'; }} />
                ) : item.file_type === 'video' ? (
                  <div style={{ textAlign: 'center', color: '#8b5cf6' }}>
                    <Film size={48} />
                    <p style={{ fontSize: 11, marginTop: 6, color: 'var(--text-muted)' }}>Video</p>
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', color: item.file_type === 'announcement' ? '#10b981' : '#f59e0b' }}>
                    <FileText size={48} />
                    <p style={{ fontSize: 11, marginTop: 6, color: 'var(--text-muted)', textTransform: 'capitalize' }}>{item.file_type}</p>
                  </div>
                )}
                {/* Type badge */}
                <div style={{ position: 'absolute', top: 8, left: 8 }}>
                  <span className={`badge badge-${item.file_type === 'announcement' ? 'completed' : 'active'}`} style={{ fontSize: 10 }}>
                    {item.file_type}
                  </span>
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
                  <button className="btn btn-secondary btn-sm" style={{ flex: 1, justifyContent: 'center' }}
                    onClick={() => setPreviewMedia(item)}>
                    <Eye size={13} /> Preview
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={(e) => { e.stopPropagation(); handleDelete(item); }}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
