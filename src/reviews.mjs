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
  return { id: randomUUID(), guest, device, rating, body, created: new Date().toISOString() };
}
