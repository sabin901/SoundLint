import { randomUUID } from 'node:crypto';

export function makeReview(data) {
  const clean = (value, min, max) => {
    const text = typeof value === 'string' ? value.trim() : '';
    return text.length >= min && text.length <= max ? text : null;
  };
  const guest = clean(data?.guest, 2, 32);
  const device = clean(data?.device, 2, 80);
  const body = clean(data?.body, 10, 1000);
  const rating = data?.rating;
  if (!guest || !device || !body || !Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  return { id: randomUUID(), receipt: randomUUID(), guest, device, rating, body, created: new Date().toISOString() };
}

// Keep private removal receipts and report state out of public listings.
export function publicReviews(rows) {
  return rows.flatMap(row => {
    if (!row || typeof row !== 'object') return [];
    const { id, guest, device, body, rating, created } = row;
    if (![id, guest, device, body, created].every(field => typeof field === 'string') ||
        !Number.isInteger(rating) || rating < 1 || rating > 5) return [];
    return [{ id, guest, device, body, rating, created }];
  });
}

export function reviewAction(data) {
  if (data?.action === undefined) return makeReview(data);
  const { action, id, receipt } = data;
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return null;
  if (action === 'report') return { action, id };
  if (action === 'remove' && typeof receipt === 'string' && receipt.length === 36) return { action, id, receipt };
  return null;
}
