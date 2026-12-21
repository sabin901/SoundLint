import { reviewStore } from '../src/review-store.mjs';
import { createHash } from 'node:crypto';
import { publicReviews, reviewAction } from '../src/reviews.mjs';

// Shared serverless storage. Keep the write token server-side.
export default async function reviews(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const store = reviewStore();
  if (!store) return res.status(503).json({ error: 'Reviews are not configured.' });
  const { transaction, key, readRows } = store;
  try {
    if (req.method === 'GET') {
      return res.status(200).json(publicReviews((await readRows()).map(entry => entry.row)));
    }
    if (req.method !== 'POST') return res.status(405).end();
    const host = typeof req.headers.host === 'string' ? req.headers.host : '';
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (!host || origin !== 'https://' + host) return res.status(403).end();
    const contentType = typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : '';
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) return res.status(415).end();
    const review = reviewAction(req.body);
    if (!review) return res.status(400).end();
    const realIp = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : '';
    const forwarded = typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : '';
    const ip = realIp || forwarded || req.socket?.remoteAddress || 'unknown';
    const limit = key + ':' + (review.action || 'post') + ':' + createHash('sha256').update(String(ip)).digest('hex');
    const [count] = await transaction([['INCR', limit], ['EXPIRE', limit, 60, 'NX']]);
    if (count > 5) {
      res.setHeader('Retry-After', '60');
      return res.status(429).end();
    }
    if (review.action) {
      const match = (await readRows()).find(entry => entry.row?.id === review.id);
      if (!match) return res.status(404).end();
      if (review.action === 'remove') {
        if (review.receipt !== match.row.receipt) return res.status(403).end();
        await transaction([['LREM', key, 1, match.raw], ['ZREM', key + ':reports', review.id]]);
      } else {
        const queue = key + ':reports';
        await transaction([['ZADD', queue, 'NX', Date.now(), review.id], ['ZREMRANGEBYRANK', queue, 0, -201]]);
      }
      return res.status(204).end();
    }
    await transaction([['LPUSH', key, JSON.stringify(review)], ['LTRIM', key, 0, 199]]);
    return res.status(201).json(review);
  } catch {
    return res.status(503).json({ error: 'Review storage unavailable.' });
  }
}
