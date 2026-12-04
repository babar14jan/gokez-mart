import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { config, isAllowedFolder } from '../config';
import { requireProjectAccess, requireWriteAuth } from '../middleware/auth';
import { uploadLimiter, readLimiter } from '../middleware/rateLimit';
import * as storage from '../services/storage';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxUploadBytes,
    files: 1,
    parts: 20,
    fields: 20,
    fieldSize: 64 * 1024,
  },
});

function parseNoThumbnail(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function multerErrorMessage(code: string): { status: number; error: string } {
  switch (code) {
    case 'LIMIT_FILE_SIZE':
      return { status: 413, error: `File too large. Max ${config.maxUploadBytes} bytes.` };
    case 'LIMIT_FILE_COUNT':
      return { status: 400, error: 'Too many files uploaded. Only 1 file is allowed.' };
    case 'LIMIT_UNEXPECTED_FILE':
      return { status: 400, error: 'Unexpected file field. Use the "file" field.' };
    case 'LIMIT_PART_COUNT':
      return { status: 400, error: 'Too many multipart parts.' };
    case 'LIMIT_FIELD_COUNT':
      return { status: 400, error: 'Too many form fields.' };
    case 'LIMIT_FIELD_VALUE':
    case 'LIMIT_FIELD_KEY':
      return { status: 400, error: 'Form field value is too large.' };
    default:
      return { status: 400, error: 'Invalid multipart upload.' };
  }
}

function singleUpload(field: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    upload.single(field)(req, res, (err: unknown) => {
      if (!err) { next(); return; }
      if (err instanceof multer.MulterError) {
        const mapped = multerErrorMessage(err.code);
        res.status(mapped.status).json({ success: false, error: mapped.error });
        return;
      }
      console.error('Storage upload parse error:', err);
      res.status(400).json({ success: false, error: 'Invalid upload' });
    });
  };
}

function serverErrorMessage(err: unknown): string {
  if (err instanceof Error && /too large|Unsupported|Empty|Invalid|not found/i.test(err.message)) {
    return err.message;
  }
  console.error('Storage error:', err);
  return 'Unexpected storage error';
}

const router = Router();

router.use(requireProjectAccess);

// List
router.get('/', readLimiter, async (req: Request, res: Response) => {
  try {
    const folder = typeof req.query.folder === 'string' ? req.query.folder : undefined;
    if (folder && !isAllowedFolder(folder)) {
      res.status(400).json({ success: false, error: 'Invalid folder' });
      return;
    }
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const limit = Math.min(parseInt(String(req.query.limit || '50'), 10) || 50, 200);
    const offset = Math.max(parseInt(String(req.query.offset || '0'), 10) || 0, 0);
    const result = await storage.listFiles({ folder, search, limit, offset });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: serverErrorMessage(err) });
  }
});

// Get one
router.get('/:id', readLimiter, async (req: Request, res: Response) => {
  try {
    const rec = await storage.getFile(req.params.id);
    if (!rec) { res.status(404).json({ success: false, error: 'Not found' }); return; }
    res.json({ success: true, data: rec });
  } catch (err) {
    res.status(500).json({ success: false, error: serverErrorMessage(err) });
  }
});

// Upload
router.post('/upload', uploadLimiter, requireWriteAuth, singleUpload('file'), async (req: Request, res: Response) => {
  try {
    const folder = String(req.body?.folder || '').trim();
    if (!isAllowedFolder(folder)) {
      res.status(400).json({ success: false, error: 'Invalid or missing folder' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ success: false, error: 'No file uploaded' });
      return;
    }
    const key = typeof req.body?.key === 'string' && req.body.key.trim() ? req.body.key.trim() : undefined;
    const noThumbnail = parseNoThumbnail(req.body?.noThumbnail);
    const result = await storage.uploadFile({
      folder,
      originalName: req.file.originalname,
      buffer: req.file.buffer,
      projectId: config.projectId,
      key,
      noThumbnail,
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    const msg = serverErrorMessage(err);
    const status = /too large|Unsupported|Empty|Invalid/i.test(msg) ? 400 : 500;
    res.status(status).json({ success: false, error: msg });
  }
});

// Replace
router.put('/:id', uploadLimiter, requireWriteAuth, singleUpload('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ success: false, error: 'No file uploaded' });
      return;
    }
    const rec = await storage.replaceFile(req.params.id, req.file.buffer, req.file.originalname);
    res.json({ success: true, data: rec });
  } catch (err) {
    const msg = serverErrorMessage(err);
    const status = /not found/i.test(msg) ? 404 : /too large|Unsupported|Empty/i.test(msg) ? 400 : 500;
    res.status(status).json({ success: false, error: msg });
  }
});

// Delete
router.delete('/:id', uploadLimiter, requireWriteAuth, async (req: Request, res: Response) => {
  try {
    await storage.deleteFile(req.params.id);
    res.json({ success: true, message: 'Deleted' });
  } catch (err) {
    const msg = serverErrorMessage(err);
    const status = /not found/i.test(msg) ? 404 : 500;
    res.status(status).json({ success: false, error: msg });
  }
});

export default router;
