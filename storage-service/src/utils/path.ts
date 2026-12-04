import path from 'path';
import { config, isAllowedFolder } from '../config';

export function normalizeRelativeKey(value: string): string {
  const cleaned = String(value || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.some(part => part === '.' || part === '..')) throw new Error('Invalid file key');
  return parts
    .slice(0, 6)
    .map(part => part.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^[.-]+|[.-]+$/g, ''))
    .filter(Boolean)
    .join('/');
}

export function safeResolve(folder: string, filename: string): string {
  const root = path.resolve(config.storageRoot);
  const target = path.resolve(root, folder, normalizeRelativeKey(filename));
  const relative = path.relative(root, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Path traversal detected');
  }
  const top = relative.split(path.sep)[0];
  if (!isAllowedFolder(top)) throw new Error('Invalid folder');
  return target;
}
