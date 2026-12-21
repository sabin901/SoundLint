// Only the Vercel function and the operator's local moderation tool import this module.
export function reviewStore() {
  const { KV_REST_API_URL, KV_REST_API_TOKEN, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN } = process.env;
  const [url, token] = KV_REST_API_URL && KV_REST_API_TOKEN
    ? [KV_REST_API_URL, KV_REST_API_TOKEN]
    : [UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN];
  if (!url || !token) return null;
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
  async function readRows() {
    const [entries] = await transaction([['LRANGE', key, 0, 199]]);
    if (!Array.isArray(entries)) throw new Error('Invalid response');
    return entries.flatMap(raw => {
      if (typeof raw !== 'string') return [];
      try { return [{ raw, row: JSON.parse(raw) }]; } catch { return []; }
    });
  }
  return { transaction, key, readRows };
}
