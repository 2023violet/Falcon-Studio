/** 零依赖静态服务器（仅本地开发/验证用，不是产品服务器）。
 *  以仓库根为静态根：前端在 /apps/frontend/，设计文档原型在 /docs/... 可直接链接。
 *  用法：node tools/serve.mjs [port]   默认 4399。
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = normalize(join(here, '..', '..', '..'));
const PORT = Number(process.argv[2] ?? 4399);

const TYPES = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
}));

function safePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const target = normalize(join(REPO_ROOT, decoded));
  if (!target.startsWith(REPO_ROOT + sep) && target !== REPO_ROOT) return null;
  return target;
}

const server = createServer(async (req, res) => {
  try {
    let urlPath = req.url === '/' ? '/apps/frontend/index.html' : req.url;
    let filePath = safePath(urlPath);
    if (!filePath) {
      res.writeHead(403).end('forbidden');
      return;
    }
    let info = await stat(filePath).catch(() => null);
    if (info?.isDirectory()) {
      filePath = join(filePath, 'index.html');
      info = await stat(filePath).catch(() => null);
    }
    if (!info?.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, {
      'content-type': TYPES.get(extname(filePath).toLowerCase()) ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(`server error: ${error.message}`);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Falcon Studio frontend (Mock slice) → http://127.0.0.1:${PORT}/apps/frontend/`);
  console.log(`repo root: ${REPO_ROOT}`);
});
