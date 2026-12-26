import { Hono } from 'hono';
import { HttpError } from '../lib/http.js';
import {
  readLocalUploadFile,
  verifyLocalStorageSignature,
} from '../lib/storage.js';

export const uploadsRouter = new Hono();

// Query-param signed local upload endpoint (no Bearer header required for <img>)
uploadsRouter.get('/signed', async (c) => {
  const key = c.req.query('key');
  const exp = c.req.query('exp');
  const sig = c.req.query('sig');

  if (!key) {
    throw new HttpError(403, 'INVALID_STORAGE_KEY', 'Missing key query parameter.');
  }

  const safeKey = verifyLocalStorageSignature(key, exp, sig);

  try {
    const file = await readLocalUploadFile(safeKey);
    return new Response(new Uint8Array(file.data), {
      status: 200,
      headers: {
        'Content-Type': file.contentType,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      throw new HttpError(404, 'FILE_NOT_FOUND', 'Uploaded file not found.');
    }
    throw err;
  }
});
