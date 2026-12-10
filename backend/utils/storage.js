const fs = require('fs');
const path = require('path');
const {
  S3Client,
  PutObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { v2: cloudinary } = require('cloudinary');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const CHUNKS_DIR = path.join(UPLOADS_DIR, '.chunks');

function getS3Config() {
  const endpoint = (process.env.S3_ENDPOINT || process.env.BUCKET_ENDPOINT || '').trim();
  const bucket = (process.env.S3_BUCKET || process.env.BUCKET_NAME || '').trim();
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.S3_REGION || 'auto').trim();

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return { endpoint, bucket, accessKeyId, secretAccessKey, region };
}

function isS3Configured() {
  return Boolean(getS3Config());
}

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

let cachedS3Client = null;
function getS3Client() {
  const cfg = getS3Config();
  if (!cfg) return null;
  if (!cachedS3Client) {
    cachedS3Client = new S3Client({
      endpoint: cfg.endpoint,
      region: cfg.region,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey
      },
      // Railway Storage Buckets use virtual-host addressing
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true'
    });
  }
  return { client: cachedS3Client, bucket: cfg.bucket };
}

function getStorageCapabilities() {
  const maxUploadMB = Number(process.env.MAX_UPLOAD_MB) || 500;
  if (isS3Configured()) {
    return {
      storageMode: 'railway-s3',
      persistent: true,
      maxFileSizeMB: maxUploadMB,
      chunkSizeMB: 6,
      chunkSizeBytes: 6 * 1024 * 1024,
      description: 'Railway S3 Storage Bucket (up to 500 MB per video via 6 MB streamed chunks)'
    };
  }
  if (isCloudinaryConfigured()) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true
    });
    return {
      storageMode: 'cloudinary',
      persistent: true,
      maxFileSizeMB: 100, // Cloudinary free plan max video size
      chunkSizeMB: 6,
      chunkSizeBytes: 6 * 1024 * 1024,
      description: 'Cloudinary CDN Storage (free plan video limit: 100 MB)'
    };
  }
  return {
    storageMode: 'local',
    persistent: false,
    maxFileSizeMB: maxUploadMB,
    chunkSizeMB: 5,
    chunkSizeBytes: 5 * 1024 * 1024,
    description: 'Local disk storage (backend/uploads)'
  };
}

function ensureLocalDirs() {
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(CHUNKS_DIR)) fs.mkdirSync(CHUNKS_DIR, { recursive: true });
}

function sanitizeFilename(name) {
  return String(name || 'media')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
}

function buildS3Key(originalName) {
  const stamp = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
  return `media/${stamp}-${sanitizeFilename(originalName)}`;
}

async function putS3Object(key, buffer, contentType) {
  const s3 = getS3Client();
  if (!s3) throw new Error('S3 storage is not configured');
  await s3.client.send(
    new PutObjectCommand({
      Bucket: s3.bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType || 'application/octet-stream'
    })
  );
  return key;
}

async function createS3Multipart(key, contentType) {
  const s3 = getS3Client();
  if (!s3) throw new Error('S3 storage is not configured');
  const out = await s3.client.send(
    new CreateMultipartUploadCommand({
      Bucket: s3.bucket,
      Key: key,
      ContentType: contentType || 'application/octet-stream'
    })
  );
  return out.UploadId;
}

async function uploadS3Part(key, uploadId, partNumber, buffer) {
  const s3 = getS3Client();
  if (!s3) throw new Error('S3 storage is not configured');
  const out = await s3.client.send(
    new UploadPartCommand({
      Bucket: s3.bucket,
      Key: key,
      UploadId: uploadId,
      PartNumber: Number(partNumber),
      Body: buffer
    })
  );
  return { PartNumber: Number(partNumber), ETag: out.ETag };
}

async function completeS3Multipart(key, uploadId, parts) {
  const s3 = getS3Client();
  if (!s3) throw new Error('S3 storage is not configured');
  const sortedParts = [...parts]
    .sort((a, b) => a.PartNumber - b.PartNumber)
    .map((p) => ({ PartNumber: p.PartNumber, ETag: p.ETag }));

  await s3.client.send(
    new CompleteMultipartUploadCommand({
      Bucket: s3.bucket,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: sortedParts }
    })
  );
  return key;
}

async function abortS3Multipart(key, uploadId) {
  const s3 = getS3Client();
  if (!s3 || !uploadId || !key) return;
  await s3.client.send(
    new AbortMultipartUploadCommand({
      Bucket: s3.bucket,
      Key: key,
      UploadId: uploadId
    })
  ).catch((err) => {
    console.warn('S3 abort multipart warning:', err.message);
  });
}

async function getS3SignedReadUrl(key, expiresInSeconds = 21600) {
  const s3 = getS3Client();
  if (!s3) throw new Error('S3 storage is not configured');
  const cmd = new GetObjectCommand({ Bucket: s3.bucket, Key: key });
  return getSignedUrl(s3.client, cmd, { expiresIn: expiresInSeconds });
}

async function deleteStoredMediaObject(mediaRow) {
  if (!mediaRow) return { deleted: false, reason: 'No media record' };

  // Announcements live purely in MySQL content_data (plus optional legacy json file)
  if (mediaRow.file_type === 'announcement') {
    if (mediaRow.file_path && mediaRow.file_path.startsWith('/uploads/')) {
      const legacyPath = path.join(UPLOADS_DIR, mediaRow.file_path.replace('/uploads/', ''));
      if (fs.existsSync(legacyPath)) {
        await fs.promises.unlink(legacyPath);
      }
    }
    return { deleted: true, provider: 'mysql' };
  }

  // Railway S3 object
  if (mediaRow.filename && mediaRow.filename.startsWith('s3:')) {
    const s3 = getS3Client();
    if (!s3) {
      throw new Error('Cannot delete S3 file: S3 bucket credentials are not configured on backend');
    }
    const key = mediaRow.filename.slice(3);
    await s3.client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: key }));

    // Confirm deletion when object previously existed (HeadObject should throw NotFound)
    try {
      await s3.client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: key }));
      throw new Error('File still exists in S3 bucket after delete command');
    } catch (headErr) {
      if (headErr.name === 'NotFound' || headErr.$metadata?.httpStatusCode === 404) {
        return { deleted: true, provider: 'railway-s3', key };
      }
      throw headErr;
    }
  }

  // Cloudinary object
  if (mediaRow.filename && mediaRow.filename.startsWith('cloudinary:')) {
    if (!isCloudinaryConfigured()) {
      throw new Error('Cannot delete Cloudinary file: Cloudinary credentials are not configured');
    }
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true
    });
    const parts = mediaRow.filename.split(':');
    const resourceType = parts[1] || 'image';
    const publicId = parts.slice(2).join(':');
    if (publicId) {
      const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
      if (result.result !== 'ok' && result.result !== 'not found') {
        throw new Error(`Cloudinary deletion failed: ${result.result}`);
      }
    }
    return { deleted: true, provider: 'cloudinary' };
  }

  // Local / volume disk file
  if (mediaRow.file_path && mediaRow.file_path.startsWith('/uploads/')) {
    const rel = mediaRow.file_path.replace(/^\/uploads\//, '');
    const diskPath = path.join(UPLOADS_DIR, rel);
    if (fs.existsSync(diskPath)) {
      await fs.promises.unlink(diskPath);
    }
    return { deleted: true, provider: 'local', diskPath };
  }

  return { deleted: true, provider: 'none' };
}

module.exports = {
  UPLOADS_DIR,
  CHUNKS_DIR,
  isS3Configured,
  isCloudinaryConfigured,
  getStorageCapabilities,
  ensureLocalDirs,
  sanitizeFilename,
  buildS3Key,
  putS3Object,
  createS3Multipart,
  uploadS3Part,
  completeS3Multipart,
  abortS3Multipart,
  getS3SignedReadUrl,
  deleteStoredMediaObject
};
