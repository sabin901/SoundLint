import { reviewStore } from '../src/review-store.mjs';
import { publicReviews } from '../src/reviews.mjs';

const store = reviewStore();
if (!store) throw new Error('Set Redis REST credentials in your private shell.');
const { transaction, key, readRows } = store;
const queue = key + ':reports';
const [action, id] = process.argv.slice(2);
const [pending] = await transaction([['ZRANGE', queue, 0, -1]]);
const rows = await readRows();
if (!action) {
  const reviews = publicReviews(rows.map(entry => entry.row));
  console.log(JSON.stringify(pending.map(id => reviews.find(row => row.id === id) ?? { id, expired: true }), null, 2));
} else {
  if (!['dismiss', 'remove'].includes(action) || !pending.includes(id)) throw new Error('Select a reported ID and use dismiss or remove.');
  const match = rows.find(entry => entry.row?.id === id);
  const commands = [['ZREM', queue, id]];
  if (match && action === 'remove') commands.unshift(['LREM', key, 1, match.raw]);
  await transaction(commands);
  console.log('Resolved report', id);
}
