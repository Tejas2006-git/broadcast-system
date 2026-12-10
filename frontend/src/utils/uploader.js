import axios from 'axios';

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'application/pdf'
];

const EXTENSION_MIME_FALLBACK = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogg: 'video/ogg',
  pdf: 'application/pdf'
};

export function resolveMimeType(file) {
  if (file.type && ALLOWED_MIME_TYPES.includes(file.type.toLowerCase())) {
    return file.type.toLowerCase();
  }
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  return EXTENSION_MIME_FALLBACK[ext] || file.type || '';
}

export async function fetchStorageCapabilities() {
  try {
    const res = await axios.get('/api/media/storage-info');
    if (res.data?.success && res.data.data) {
      return res.data.data;
    }
  } catch {
    // fallback defaults
  }
  return {
    storageMode: 'railway-s3',
    persistent: true,
    maxFileSizeMB: 500,
    chunkSizeMB: 6,
    chunkSizeBytes: 6 * 1024 * 1024
  };
}

export function validateUploadFile(file, maxFileSizeMB = 500) {
  const mime = resolveMimeType(file);
  if (!ALLOWED_MIME_TYPES.includes(mime)) {
    return {
      valid: false,
      message: `"${file.name}" has unsupported format (${mime || 'unknown'}). Allowed: JPG, PNG, MP4, WebM, PDF.`
    };
  }
  const maxBytes = maxFileSizeMB * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      valid: false,
      message: `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB, exceeding the ${maxFileSizeMB} MB upload limit.`
    };
  }
  if (file.size === 0) {
    return {
      valid: false,
      message: `"${file.name}" is empty (0 bytes).`
    };
  }
  return { valid: true, mimeType: mime };
}

/**
 * Uploads or resumes a single File:
 * - Files <= chunkSizeBytes use direct single POST /api/media/upload with progress.
 * - Larger files (up to 500 MB) use /api/media/upload-chunked/* (6 MB chunks, auto-retry + resume).
 */
export async function uploadMediaWithProgress({
  file,
  existingSessionId = null,
  chunkSizeBytes = 6 * 1024 * 1024,
  maxFileSizeMB = 500,
  signal,
  onProgress
}) {
  const check = validateUploadFile(file, maxFileSizeMB);
  if (!check.valid) {
    throw new Error(check.message);
  }
  const mimeType = check.mimeType;

  // Small files <= chunkSizeBytes -> fast single POST with real upload %
  if (file.size <= chunkSizeBytes && !existingSessionId) {
    onProgress?.({ percent: 0, status: 'uploading', message: 'Uploading...' });
    const formData = new FormData();
    formData.append('file', file);
    const res = await axios.post('/api/media/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      signal,
      timeout: 120000,
      onUploadProgress: (evt) => {
        if (evt.total) {
          const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
          onProgress?.({ percent: pct, status: 'uploading', message: `Uploading ${pct}%` });
        }
      }
    });
    if (!res.data?.success) {
      throw new Error(res.data?.message || 'Upload failed');
    }
    onProgress?.({ percent: 100, status: 'completed', message: 'Completed' });
    return { media: res.data.data, sessionId: null };
  }

  // Chunked / resumable path for files > chunkSizeBytes
  const totalChunks = Math.ceil(file.size / chunkSizeBytes);
  let sessionId = existingSessionId;
  let uploadedSet = new Set();

  if (sessionId) {
    try {
      const st = await axios.get(`/api/media/upload-chunked/${sessionId}/status`, { signal });
      if (st.data?.success && st.data.data?.status === 'in_progress') {
        uploadedSet = new Set(st.data.data.uploadedPartNumbers || []);
      } else {
        sessionId = null;
      }
    } catch {
      sessionId = null;
    }
  }

  if (!sessionId) {
    const initRes = await axios.post(
      '/api/media/upload-chunked/init',
      {
        originalName: file.name,
        mimeType,
        fileSize: file.size,
        totalChunks
      },
      { signal }
    );
    if (!initRes.data?.success) {
      throw new Error(initRes.data?.message || 'Failed to initialize upload session');
    }
    sessionId = initRes.data.data.sessionId;
  }

  // Compute bytes already uploaded if resuming
  const getUploadedBytesBefore = (set) => {
    let total = 0;
    for (const partNum of set) {
      const start = (partNum - 1) * chunkSizeBytes;
      const end = Math.min(file.size, start + chunkSizeBytes);
      total += end - start;
    }
    return total;
  };

  let completedBytes = getUploadedBytesBefore(uploadedSet);

  for (let partNumber = 1; partNumber <= totalChunks; partNumber++) {
    if (signal?.aborted) {
      throw new DOMException('Upload cancelled', 'AbortError');
    }
    if (uploadedSet.has(partNumber)) continue;

    const start = (partNumber - 1) * chunkSizeBytes;
    const end = Math.min(file.size, start + chunkSizeBytes);
    const blobSlice = file.slice(start, end);
    const sliceSize = end - start;

    let attempt = 0;
    const maxAttempts = 3;
    let uploaded = false;

    while (!uploaded && attempt < maxAttempts) {
      attempt++;
      try {
        const formData = new FormData();
        formData.append('partNumber', String(partNumber));
        formData.append('chunk', blobSlice, `${file.name}.part${partNumber}`);

        await axios.post(`/api/media/upload-chunked/${sessionId}/part`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          signal,
          timeout: 180000,
          onUploadProgress: (evt) => {
            const loadedInPart = evt.total ? Math.min(sliceSize, Math.round((evt.loaded / evt.total) * sliceSize)) : 0;
            const totalPct = Math.min(98, Math.round(((completedBytes + loadedInPart) / file.size) * 100));
            onProgress?.({
              percent: totalPct,
              status: attempt > 1 ? 'retrying' : 'uploading',
              sessionId,
              message: attempt > 1
                ? `Retrying chunk ${partNumber}/${totalChunks} (${totalPct}%)`
                : `Uploading ${totalPct}% (part ${partNumber}/${totalChunks})`
            });
          }
        });
        uploaded = true;
        uploadedSet.add(partNumber);
        completedBytes += sliceSize;
        const pct = Math.min(98, Math.round((completedBytes / file.size) * 100));
        onProgress?.({
          percent: pct,
          status: 'uploading',
          sessionId,
          message: `Uploading ${pct}% (part ${partNumber}/${totalChunks})`
        });
      } catch (err) {
        if (err.name === 'CanceledError' || err.name === 'AbortError' || signal?.aborted) {
          throw err;
        }
        const status = err.response?.status;
        if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          const msg = err.response?.data?.message || err.message;
          const nonRetryErr = new Error(msg);
          nonRetryErr.sessionId = sessionId;
          throw nonRetryErr;
        }
        if (attempt >= maxAttempts) {
          const msg = err.response?.data?.message || err.message || 'Chunk upload failed';
          const failedErr = new Error(msg);
          failedErr.sessionId = sessionId;
          throw failedErr;
        }
        onProgress?.({
          percent: Math.round((completedBytes / file.size) * 100),
          status: 'retrying',
          sessionId,
          message: `Retrying chunk ${partNumber}/${totalChunks} (attempt ${attempt + 1}/${maxAttempts})...`
        });
        await new Promise((r) => setTimeout(r, attempt * 1200));
      }
    }
  }

  onProgress?.({ percent: 99, status: 'uploading', sessionId, message: 'Finalizing stored file (99%)...' });
  const completeRes = await axios.post(`/api/media/upload-chunked/${sessionId}/complete`, {}, { signal, timeout: 120000 });
  if (!completeRes.data?.success) {
    const err = new Error(completeRes.data?.message || 'Failed to finalize upload');
    err.sessionId = sessionId;
    throw err;
  }

  onProgress?.({ percent: 100, status: 'completed', sessionId, message: 'Completed' });
  return { media: completeRes.data.data, sessionId };
}

export async function abortChunkedSession(sessionId) {
  if (!sessionId) return;
  try {
    await axios.post(`/api/media/upload-chunked/${sessionId}/abort`);
  } catch {
    // ignore cleanup error
  }
}
