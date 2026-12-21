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
  async function transaction(commands) {
    const response = await fetch(url + '/multi-exec', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands), signal: AbortSignal.timeout(4500)
    });
    if (!response.ok) throw new Error('Store unavailable');
    const results = await response.json();
    if (results.some(item => item.error)) throw new Error('Store error');
    return results.map(item => item.result);
  }
  const key = 'idiagnose:reviews';
  try {
    if (req.method === 'GET') {
      const [entries] = await transaction([['LRANGE', key, 0, 199]]);
      return res.status(200).json(entries.map(entry => JSON.parse(entry)));
    }
    if (req.method !== 'POST') return res.status(405).end();
    if (req.headers.origin !== 'https://' + req.headers.host ||
        !req.headers['content-type']?.startsWith('application/json')) return res.status(403).end();
    const review = makeReview(req.body);
    if (!review) return res.status(400).end();
    const ip = req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
    const limit = key + ':' + createHash('sha256').update(ip).digest('hex');
    const [count] = await transaction([['INCR', limit], ['EXPIRE', limit, 60, 'NX']]);
    if (count > 5) return res.status(429).end();
    await transaction([['LPUSH', key, JSON.stringify(review)], ['LTRIM', key, 0, 199]]);
    return res.status(201).json(review);
  } catch {
    return res.status(503).json({ error: 'Review storage unavailable.' });
  }
}
