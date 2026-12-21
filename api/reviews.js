import { createHash } from 'node:crypto';
import { makeReview } from '../src/reviews.mjs';

// Shared serverless storage. Keep the write token server-side.
export default async function reviews(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const { KV_REST_API_URL, KV_REST_API_TOKEN, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN } = process.env;
  const [url, token] = KV_REST_API_URL && KV_REST_API_TOKEN
    ? [KV_REST_API_URL, KV_REST_API_TOKEN]
    : [UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN];
  if (!url || !token) return res.status(503).json({ error: 'Reviews are not configured.' });
  const baseUrl = url.trim().replace(/\/+$/, '');
  async function transaction(commands) {
    const response = await fetch(baseUrl + '/multi-exec', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands), signal: AbortSignal.timeout(4500)
    });
    if (!response.ok) throw new Error('Store unavailable');
    const results = await response.json();
    if (!Array.isArray(results) || results.some(item => !item || item.error)) throw new Error('Store error');
    return results.map(item => item.result);
  }
  const key = 'idiagnose:reviews';
  try {
    if (req.method === 'GET') {
      const [entries] = await transaction([['LRANGE', key, 0, 199]]);
      const parsed = Array.isArray(entries)
        ? entries.flatMap(entry => {
            if (typeof entry !== 'string') return [];
            try {
              const row = JSON.parse(entry);
              const valid = row && typeof row === 'object' && !Array.isArray(row) &&
                typeof row.guest === 'string' && typeof row.device === 'string' &&
                typeof row.body === 'string' && typeof row.created === 'string' &&
                Number.isInteger(row.rating) && row.rating >= 1 && row.rating <= 5;
              return valid ? [row] : [];
            } catch {
              return [];
            }
          })
        : [];
      return res.status(200).json(parsed);
    }
    if (req.method !== 'POST') return res.status(405).end();
    const host = typeof req.headers.host === 'string' ? req.headers.host : '';
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (!host || origin !== 'https://' + host) return res.status(403).end();
    const contentType = typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : '';
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) return res.status(415).end();
    const review = makeReview(req.body);
    if (!review) return res.status(400).end();
    const realIp = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : '';
    const forwarded = typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : '';
    const ip = realIp || forwarded || req.socket?.remoteAddress || 'unknown';
    const limit = key + ':' + createHash('sha256').update(String(ip)).digest('hex');
    const [count] = await transaction([['INCR', limit], ['EXPIRE', limit, 60, 'NX']]);
    if (count > 5) {
      res.setHeader('Retry-After', '60');
      return res.status(429).end();
    }
    await transaction([['LPUSH', key, JSON.stringify(review)], ['LTRIM', key, 0, 199]]);
    return res.status(201).json(review);
  } catch {
    return res.status(503).json({ error: 'Review storage unavailable.' });
  }
}
