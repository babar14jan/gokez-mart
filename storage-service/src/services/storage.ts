import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { config, ALLOWED_FOLDERS, isAllowedFolder } from '../config';
import { FileRecord, UploadResult } from '../types';
import { processImage, makeThumbnail } from './image';
import { normalizeRelativeKey, safeResolve } from '../utils/path';

const INDEX_FILE = path.join(config.storageRoot, '.index.json');

let lock: Promise<void> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = lock.then(fn, fn);
  lock = next.then(() => undefined, () => undefined);
  return next;
}

async function readIndex(): Promise<FileRecord[]> {
  try {
    const raw = await fs.readFile(INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeIndex(records: FileRecord[]): Promise<void> {
  const tmp = INDEX_FILE + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(records, null, 2), 'utf8');
  await fs.rename(tmp, INDEX_FILE);
}

async function writeFileAtomic(filePath: string, buffer: Buffer): Promise<void> {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  await fs.writeFile(tmp, buffer);
  try {
    await fs.rename(tmp, filePath);
  } catch (err) {
    await fs.unlink(tmp).catch(() => undefined);
    throw err;
  }
}

function buildFilename(originalName: string, key: string | undefined, id: string, version: string, suffix = ''): string {
  const relativeKey = key ? normalizeRelativeKey(key) : '';
  const keyBase = relativeKey.split('/').pop() || '';
  const base = ((keyBase || originalName).replace(/\.[^.]+$/, '') || 'image').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60) || 'image';
  const parent = relativeKey.includes('/') ? relativeKey.slice(0, relativeKey.lastIndexOf('/')) : '';
  return `${parent ? `${parent}/` : ''}${id}-${version}-${base}${suffix}.webp`;
}

function buildReplacementFilename(rec: FileRecord, originalName: string, version: string, suffix = ''): string {
  const current = rec.filename.replace(/\.webp$/i, '');
  const lastSlash = current.lastIndexOf('/');
  const parent = lastSlash >= 0 ? current.slice(0, lastSlash + 1) : '';
  const namePart = lastSlash >= 0 ? current.slice(lastSlash + 1) : current;
  const base = (namePart.replace(new RegExp(`^${rec.id}(?:-[^-]+)?-`), '').replace(/-thumb$/, '') || originalName.replace(/\.[^.]+$/, '') || 'image')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 60) || 'image';
  return `${parent}${rec.id}-${version}-${base}${suffix}.webp`;
}

export async function ensureRoot(): Promise<void> {
  await fs.mkdir(config.storageRoot, { recursive: true });
  for (const folder of ALLOWED_FOLDERS) {
    await fs.mkdir(path.join(config.storageRoot, folder), { recursive: true });
  }
}

export async function uploadFile(params: {
  folder: string;
  originalName: string;
  buffer: Buffer;
  projectId: string;
  key?: string;
  noThumbnail?: boolean;
}): Promise<UploadResult> {
  const { folder, originalName, buffer, projectId, key, noThumbnail } = params;
  if (!isAllowedFolder(folder)) throw new Error('Invalid folder');
  if (buffer.length > config.maxUploadBytes) throw new Error(`File too large. Max ${config.maxUploadBytes} bytes.`);
  if (buffer.length === 0) throw new Error('Empty file');

  const processed = await processImage(buffer);
  const thumbBuffer = noThumbnail ? null : await makeThumbnail(buffer, config.thumbnailWidth);
  const id = uuidv4();
  const version = Date.now().toString(36);
  const filename = buildFilename(originalName, key, id, version);
  const thumbnailFilename = noThumbnail ? null : buildFilename(originalName, key, id, version, '-thumb');

  const filePath = safeResolve(folder, filename);
  const thumbPath = thumbnailFilename ? safeResolve(folder, thumbnailFilename) : null;

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await writeFileAtomic(filePath, processed.buffer);
  if (thumbPath && thumbBuffer) {
    await fs.mkdir(path.dirname(thumbPath), { recursive: true });
    await writeFileAtomic(thumbPath, thumbBuffer);
  }

  const record: FileRecord = {
    id,
    projectId,
    folder,
    filename,
    originalName,
    mimeType: processed.mimeType,
    size: processed.buffer.length,
    width: processed.width,
    height: processed.height,
    thumbnailFilename,
    url: `${config.publicBaseUrl}/${folder}/${filename}`,
    thumbnailUrl: thumbnailFilename ? `${config.publicBaseUrl}/${folder}/${thumbnailFilename}` : null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await withLock(async () => {
    const records = await readIndex();
    records.push(record);
    await writeIndex(records);
  });

  return {
    id: record.id,
    folder: record.folder,
    filename: record.filename,
    url: record.url,
    thumbnailUrl: record.thumbnailUrl,
    mimeType: record.mimeType,
    size: record.size,
    width: record.width,
    height: record.height,
  };
}

export async function listFiles(params: { folder?: string; search?: string; limit?: number; offset?: number }): Promise<{ items: FileRecord[]; total: number }> {
  const { folder, search, limit = 50, offset = 0 } = params;
  return withLock(async () => {
    let records = await readIndex();
    if (folder) records = records.filter(r => r.folder === folder);
    if (search) {
      const q = search.toLowerCase();
      records = records.filter(r => r.originalName.toLowerCase().includes(q) || r.filename.toLowerCase().includes(q));
    }
    const total = records.length;
    const items = records.slice(offset, offset + limit);
    return { items, total };
  });
}

export async function getFile(id: string): Promise<FileRecord | null> {
  return withLock(async () => {
    const records = await readIndex();
    return records.find(r => r.id === id) || null;
  });
}

export async function replaceFile(id: string, buffer: Buffer, originalName: string): Promise<FileRecord> {
  return withLock(async () => {
    const records = await readIndex();
    const idx = records.findIndex(r => r.id === id);
    if (idx === -1) throw new Error('File not found');
    const rec = records[idx];

    if (buffer.length > config.maxUploadBytes) throw new Error(`File too large. Max ${config.maxUploadBytes} bytes.`);
    if (buffer.length === 0) throw new Error('Empty file');

    const processed = await processImage(buffer);
    const thumbBuffer = rec.thumbnailFilename ? await makeThumbnail(buffer, config.thumbnailWidth) : null;
    const version = Date.now().toString(36);
    const oldFilePath = safeResolve(rec.folder, rec.filename);
    const oldThumbPath = rec.thumbnailFilename ? safeResolve(rec.folder, rec.thumbnailFilename) : null;
    const nextFilename = buildReplacementFilename(rec, originalName, version);
    const nextThumbnailFilename = rec.thumbnailFilename ? buildReplacementFilename(rec, originalName, version, '-thumb') : null;
    const filePath = safeResolve(rec.folder, nextFilename);
    const thumbPath = nextThumbnailFilename ? safeResolve(rec.folder, nextThumbnailFilename) : null;

    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await writeFileAtomic(filePath, processed.buffer);
    if (thumbPath && thumbBuffer) {
      await fs.mkdir(path.dirname(thumbPath), { recursive: true });
      await writeFileAtomic(thumbPath, thumbBuffer);
    }

    rec.filename = nextFilename;
    rec.thumbnailFilename = nextThumbnailFilename;
    rec.url = `${config.publicBaseUrl}/${rec.folder}/${nextFilename}`;
    rec.thumbnailUrl = nextThumbnailFilename ? `${config.publicBaseUrl}/${rec.folder}/${nextThumbnailFilename}` : null;
    rec.originalName = originalName;
    rec.mimeType = processed.mimeType;
    rec.size = processed.buffer.length;
    rec.width = processed.width;
    rec.height = processed.height;
    rec.updatedAt = new Date().toISOString();
    records[idx] = rec;
    await writeIndex(records);

    if (oldFilePath !== filePath) await fs.unlink(oldFilePath).catch(() => undefined);
    if (oldThumbPath && oldThumbPath !== thumbPath) await fs.unlink(oldThumbPath).catch(() => undefined);
    return rec;
  });
}

export async function deleteFile(id: string): Promise<void> {
  await withLock(async () => {
    const records = await readIndex();
    const idx = records.findIndex(r => r.id === id);
    if (idx === -1) throw new Error('File not found');
    const rec = records[idx];
    const filePath = safeResolve(rec.folder, rec.filename);
    try { await fs.unlink(filePath); } catch { /* ignore */ }
    if (rec.thumbnailFilename) {
      const thumbPath = safeResolve(rec.folder, rec.thumbnailFilename);
      try { await fs.unlink(thumbPath); } catch { /* ignore */ }
    }
    records.splice(idx, 1);
    await writeIndex(records);
  });
}
