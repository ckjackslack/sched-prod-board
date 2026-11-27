// A small static server for the board and the recording.
//
//   APP_DIR=... MEDIA_DIR=... PORT=... HOST=... node server.mjs
//
// It serves two roots and nothing else:
//   /            and /<file>   from APP_DIR  (the built board)
//   /video/<file>              from MEDIA_DIR (the recording)
//
// It is deliberately dull: GET and HEAD only, no directory listing, no path
// that leaves its root, and Range requests for the video so a player can seek.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

const APP_DIR = path.resolve(process.env.APP_DIR || path.join(process.cwd(), 'app'));
const MEDIA_DIR = path.resolve(process.env.MEDIA_DIR || path.join(process.cwd(), 'media'));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 8794);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

/** The file a request path names inside one root, or null if it names none. */
function resolveIn(root, requestPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const clean = path.posix.normalize(decoded);
  if (clean.split('/').includes('..')) return null;

  const target = path.resolve(root, `.${clean}`);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  return target;
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('not found\n');
}

async function sendFile(req, res, filePath) {
  let info;
  try {
    info = await stat(filePath);
  } catch {
    return notFound(res);
  }
  // A directory is not a listing: there is no index of what is in there.
  if (!info.isFile()) return notFound(res);

  const size = info.size;
  const type = TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  res.setHeader('Content-Type', type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=300');

  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : null;
    let end = range[2] ? Number(range[2]) : null;
    if (start === null) {
      // "bytes=-500": the last 500 bytes.
      start = Math.max(0, size - (end || 0));
      end = size - 1;
    }
    if (end === null) end = size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    end = Math.min(end, size - 1);
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1,
    });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(filePath, { start, end }).pipe(res);
  }

  res.writeHead(200, { 'Content-Length': size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(filePath).pipe(res);
}

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }

  const pathname = new URL(req.url || '/', 'http://localhost').pathname;
  let root = APP_DIR;
  let requestPath = pathname === '/' ? '/index.html' : pathname;
  if (pathname === '/video' || pathname.startsWith('/video/')) {
    root = MEDIA_DIR;
    requestPath = pathname.slice('/video'.length) || '/';
  }

  const filePath = resolveIn(root, requestPath);
  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('forbidden\n');
  }
  sendFile(req, res, filePath).catch((err) => {
    console.error('send failed', err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`board server: http://${HOST}:${PORT} (app ${APP_DIR}, media ${MEDIA_DIR})`);
});
