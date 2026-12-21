import { publicReviews, reviewAction } from './src/reviews.mjs';
import { macOutput } from './src/mac-output.mjs';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  BUILTIN_PRESETS,
  DEVICE_PROFILES,
  EQ_BANDS,
  RULE_VERSION,
  diagnoseSession,
  diffDiagnosticReports,
  serializeProfile,
  validatePresetInput
} from './src/engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_PRESETS_FILE = path.join(__dirname, 'data', 'presets.json');
const DEFAULT_HISTORY_FILE = path.join(__dirname, 'data', 'diagnostics-history.json');

const MAX_CUSTOM_PRESETS = 100;
const MAX_HISTORY_ENTRIES = 50;
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png'
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'"
};

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

function isAllowedHostHeader(hostHeader) {
  if (!hostHeader || typeof hostHeader !== 'string') return false;
  try {
    const parsed = new URL(`http://${hostHeader}`);
    return ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isAllowedOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin non-CORS or CLI test client
  try {
    const parsed = new URL(origin);
    if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    // Match scheme and exact Host (port included) so another local port cannot call mutating APIs.
    const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
    return parsed.protocol === 'http:' && parsed.host.toLowerCase() === hostHeader;
  } catch {
    return false;
  }
}

async function readJsonBody(req, maxBytes = 16 * 1024) {
  const chunks = [];
  let total = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    if (tooLarge) continue;
    total += chunk.length;
    if (total > maxBytes) {
      tooLarge = true;
      continue;
    }
    chunks.push(chunk);
  }
  if (tooLarge) {
    const err = new Error('Request body too large.');
    err.status = 413;
    throw err;
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error('Invalid JSON payload.');
    err.status = 400;
    throw err;
  }
}

async function loadJsonArray(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    if (err instanceof SyntaxError) {
      const backup = `${filePath}.corrupt-${Date.now()}`;
      await fs.copyFile(filePath, backup).catch(() => {});
      console.error(`Corrupt JSON in ${filePath}; backed up to ${backup}.`);
      throw Object.assign(new Error('Stored data file is unreadable. Backup created; refusing to overwrite.'), { status: 500 });
    }
    throw err;
  }
}

async function writeJsonAtomic(filePath, value) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpFile = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmpFile, JSON.stringify(value, null, 2), 'utf8');
    await fs.rename(tmpFile, filePath);
  } catch (err) {
    await fs.unlink(tmpFile).catch(() => {});
    throw err;
  }
}

function createSerialQueue() {
  let chain = Promise.resolve();
  return (fn) => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  };
}

export function createAppServer({
  dataFile = DEFAULT_PRESETS_FILE,
  historyFile = DEFAULT_HISTORY_FILE,
  reviewFile = path.join(path.dirname(historyFile), "reviews.json")
} = {}) {
  const presetQueue = createSerialQueue();
  const historyQueue = createSerialQueue();
  const reviewQueue = createSerialQueue();

  return http.createServer(async (req, res) => {
    try {
      // DNS rebinding protection
      if (!isAllowedHostHeader(req.headers.host)) {
        return sendJson(res, 403, { ok: false, error: 'Invalid Host header.' });
      }

      let url;
      try {
        url = new URL(req.url || '/', 'http://localhost');
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Malformed request URL.' });
      }

      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Malformed URL path.' });
      }

      if (pathname.includes('\0')) {
        return sendJson(res, 400, { ok: false, error: 'Invalid URL path.' });
      }

      // CSRF protection for mutating API calls
      if (pathname.startsWith('/api/') && (req.method === 'POST' || req.method === 'DELETE' || req.method === 'PUT' || req.method === 'PATCH')) {
        if (!isAllowedOrigin(req)) {
          return sendJson(res, 403, { ok: false, error: 'Cross-origin request blocked.' });
        }
        if (req.method === 'POST') {
          const ct = String(req.headers['content-type'] || '').toLowerCase();
          if (!ct.includes('application/json')) {
            return sendJson(res, 415, { ok: false, error: 'Content-Type must be application/json.' });
          }
        }
      }

      // --- API routes ---
      if (pathname === '/api/reviews' && req.method === 'GET') {
        const rows = await loadJsonArray(reviewFile);
        return sendJson(res, 200, publicReviews(rows));
      }
      if (pathname === '/api/reviews' && req.method === 'POST') {
        const review = reviewAction(await readJsonBody(req));
        if (!review) return sendJson(res, 400, { error: 'Invalid review.' });
        return await reviewQueue(async () => {
          const rows = await loadJsonArray(reviewFile);
          if (!review.action) {
            await writeJsonAtomic(reviewFile, [review, ...rows].slice(0, 200));
            return sendJson(res, 201, review);
          }
          const index = rows.findIndex(row => row?.id === review.id);
          if (index < 0) return sendJson(res, 404, { error: 'Review unavailable.' });
          if (review.action === 'remove') {
            if (review.receipt !== rows[index].receipt) return sendJson(res, 403, { error: 'Invalid receipt.' });
            rows.splice(index, 1);
          } else {
            rows[index].reported = true;
          }
          await writeJsonAtomic(reviewFile, rows);
          res.writeHead(204, SECURITY_HEADERS);
          res.end();
        });
      }

      if (pathname === '/api/default-output' && req.method === 'POST') {
        return sendJson(res, 200, await macOutput());
      }

      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          service: 'soundlint',
          ruleVersion: RULE_VERSION,
          eqBands: EQ_BANDS
        });
      }

      if (pathname === '/api/profiles' && req.method === 'GET') {
        return sendJson(res, 200, {
          ruleVersion: RULE_VERSION,
          profiles: DEVICE_PROFILES.map(serializeProfile)
        });
      }

      if (pathname === '/api/presets' && req.method === 'GET') {
        const custom = await loadJsonArray(dataFile);
        return sendJson(res, 200, {
          ruleVersion: RULE_VERSION,
          eqBands: EQ_BANDS,
          presets: [...BUILTIN_PRESETS, ...custom]
        });
      }

      if (pathname === '/api/presets' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const validation = validatePresetInput(body);
        if (!validation.ok) {
          return sendJson(res, 400, { ok: false, error: validation.error });
        }
        const result = await presetQueue(async () => {
          const custom = await loadJsonArray(dataFile);
          if (custom.length >= MAX_CUSTOM_PRESETS) {
            return { limitExceeded: true };
          }
          const preset = {
            id: `custom-${crypto.randomUUID().slice(0, 8)}`,
            builtin: false,
            ...validation.value,
            createdAt: new Date().toISOString(),
            ruleVersion: RULE_VERSION
          };
          custom.push(preset);
          await writeJsonAtomic(dataFile, custom);
          return { preset };
        });
        if (result.limitExceeded) {
          return sendJson(res, 400, { ok: false, error: `Maximum of ${MAX_CUSTOM_PRESETS} custom presets reached.` });
        }
        return sendJson(res, 201, { ok: true, preset: result.preset });
      }

      if (pathname.startsWith('/api/presets/') && req.method === 'DELETE') {
        const id = pathname.slice('/api/presets/'.length);
        if (!id || !id.startsWith('custom-')) {
          return sendJson(res, 400, { ok: false, error: 'Only custom presets can be deleted.' });
        }
        const deleted = await presetQueue(async () => {
          const custom = await loadJsonArray(dataFile);
          const next = custom.filter((p) => p.id !== id);
          if (next.length === custom.length) return false;
          await writeJsonAtomic(dataFile, next);
          return true;
        });
        if (!deleted) {
          return sendJson(res, 404, { ok: false, error: 'Preset not found.' });
        }
        return sendJson(res, 200, { ok: true, deletedId: id });
      }

      if (pathname === '/api/diagnose' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const report = diagnoseSession(body);
        if (report.score === null) return sendJson(res, 200, { ...report, changesSinceLastRun: [] });
        const diff = await historyQueue(async () => {
          const history = await loadJsonArray(historyFile);
          const prevSame = history.find((h) =>
            h.deviceKey === report.deviceKey &&
            h.ruleVersion === report.ruleVersion &&
            h.metrics?.formatSource === report.metrics.formatSource
          ) || null;
          const changes = diffDiagnosticReports(prevSame, report);
          const snapshot = {
            id: `diag-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: report.timestamp,
            ruleVersion: report.ruleVersion,
            deviceKey: report.deviceKey,
            profileId: report.profile.id,
            profileName: report.profile.name,
            outputLabel: report.profile.matchedLabel,
            score: report.score,
            overall: report.overall,
            issueCount: report.issueCount,
            warnCount: report.warnCount,
            coverage: report.coverage,
            metrics: report.metrics,
            changes
          };
          const next = [snapshot, ...history].slice(0, MAX_HISTORY_ENTRIES);
          await writeJsonAtomic(historyFile, next);
          return changes;
        });
        return sendJson(res, 200, { ...report, changesSinceLastRun: diff });
      }

      if (pathname === '/api/diagnostics/history' && req.method === 'GET') {
        const history = await loadJsonArray(historyFile);
        return sendJson(res, 200, { ruleVersion: RULE_VERSION, history });
      }

      if (pathname === '/api/diagnostics/history' && req.method === 'DELETE') {
        await historyQueue(() => writeJsonAtomic(historyFile, []));
        return sendJson(res, 200, { ok: true });
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { ok: false, error: 'API route not found.' });
      }

      // --- Static files ---
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
      }

      const guide = ['/airpods-static-one-side', '/bluetooth-muffled-on-calls'].includes(pathname);
      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '') + (guide ? '.html' : '');
      const fullPath = path.resolve(PUBLIC_DIR, relPath);
      if (!fullPath.startsWith(PUBLIC_DIR + path.sep)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden.' });
      }

      let realPublic;
      let realTarget;
      let stat;
      try {
        realPublic = await fs.realpath(PUBLIC_DIR);
        realTarget = await fs.realpath(fullPath);
        if (!realTarget.startsWith(realPublic + path.sep)) {
          return sendJson(res, 403, { ok: false, error: 'Forbidden.' });
        }
        stat = await fs.stat(realTarget);
        if (stat.isDirectory()) {
          return sendJson(res, 403, { ok: false, error: 'Directory listing disabled.' });
        }
      } catch (err) {
        if (err.code === 'ENOENT') {
          return sendJson(res, 404, { ok: false, error: 'File not found.' });
        }
        throw err;
      }

      const content = await fs.readFile(realTarget);
      const ext = path.extname(realTarget).toLowerCase();
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': content.length,
        'Cache-Control': 'no-cache'
      });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(content);
      }
    } catch (err) {
      const status = err && typeof err.status === 'number' ? err.status : 500;
      if (status === 500) {
        console.error('[server error]', err);
      }
      sendJson(res, status, {
        ok: false,
        error: status === 500 ? 'Internal server error.' : err.message
      });
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rawPort = process.env.PORT === undefined ? 4173 : Number(process.env.PORT);
  const port = Number.isInteger(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 4173;
  const server = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`SoundLint running at http://localhost:${port}`);
  });
}
