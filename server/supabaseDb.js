import { randomUUID } from 'node:crypto';

const baseUrl = () => (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const secretKey = () => process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

class Timestamp extends Date {
  toDate() { return new Date(this.valueOf()); }
  toJSON() {
    const seconds = Math.floor(this.valueOf() / 1000);
    return { seconds, _seconds: seconds };
  }
}

function revive(value) {
  if (Array.isArray(value)) return value.map(revive);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    typeof item === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(item)
      ? new Timestamp(item)
      : revive(item),
  ]));
}

function serializable(value) {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serializable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializable(item)]));
  return value;
}

async function rest(table, query, options = {}) {
  if (!baseUrl() || !secretKey()) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY before using the database.');
  const response = await fetch(baseUrl() + '/rest/v1/' + table + (query ? '?' + query : ''), {
    method: options.method || 'GET',
    headers: {
      apikey: secretKey(),
      Authorization: 'Bearer ' + secretKey(),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.prefer ? { Prefer: options.prefer } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.message || payload?.details || payload?.hint || 'Penyimpanan Supabase gagal.');
    error.status = response.status;
    error.code = payload?.code;
    throw error;
  }
  return payload;
}

function idFilter(id) { return 'id=eq.' + encodeURIComponent(id); }
function comparable(value) { return value instanceof Date ? value.valueOf() : value; }

class DocumentSnapshot {
  constructor(id, data) { this.id = id; this._data = data ? revive(data) : undefined; this.exists = Boolean(data); }
  data() { return this._data; }
}

class QuerySnapshot {
  constructor(rows) { this.docs = rows.map((row) => new DocumentSnapshot(row.id, row.data)); this.size = this.docs.length; this.empty = !this.size; }
}

class CollectionReference {
  constructor(path) { this.path = path; this.filters = []; this.sort = null; this.maxResults = null; }
  doc(id = randomUUID()) { return new DocumentReference([...this.path, String(id)]); }
  async add(data) { const ref = this.doc(); await ref.set(data); return ref; }
  where(field, operator, value) { const query = this.clone(); query.filters.push({ field, operator, value }); return query; }
  orderBy(field, direction = 'asc') { const query = this.clone(); query.sort = { field, direction }; return query; }
  limit(count) { const query = this.clone(); query.maxResults = count; return query; }
  clone() {
    const query = new CollectionReference(this.path);
    query.filters = [...this.filters]; query.sort = this.sort; query.maxResults = this.maxResults;
    return query;
  }
  async get() {
    const [scope, schoolId, collectionName] = this.path;
    if (scope !== 'schools' || !schoolId || !collectionName) throw new Error('Koleksi Supabase tidak valid.');
    let rows = await listRecords(schoolId, collectionName);
    rows = rows.filter((row) => this.filters.every(({ field, operator, value }) => {
      const actual = revive(row.data)?.[field];
      if (operator === '==') return comparable(actual) === comparable(value);
      if (operator === '>=') return comparable(actual) >= comparable(value);
      if (operator === '<=') return comparable(actual) <= comparable(value);
      throw new Error('Operator Supabase tidak didukung: ' + operator);
    }));
    if (this.sort) {
      const { field, direction } = this.sort;
      rows.sort((left, right) => {
        const a = comparable(revive(left.data)?.[field]); const b = comparable(revive(right.data)?.[field]);
        return (a < b ? -1 : a > b ? 1 : 0) * (direction === 'desc' ? -1 : 1);
      });
    }
    if (this.maxResults !== null) rows = rows.slice(0, this.maxResults);
    return new QuerySnapshot(rows);
  }
}

async function listRecords(schoolId, collectionName) {
  if (!baseUrl() || !secretKey()) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY before using the database.');
  const all = [];
  for (let offset = 0; ; offset += 1000) {
    const response = await fetch(baseUrl() + '/rest/v1/school_records?select=school_id,collection,id,data&school_id=eq.' + encodeURIComponent(schoolId) + '&collection=eq.' + encodeURIComponent(collectionName) + '&order=id.asc', {
      headers: { apikey: secretKey(), Authorization: 'Bearer ' + secretKey(), Range: offset + '-' + (offset + 999), 'Range-Unit': 'items' },
    });
    const rows = await response.json().catch(() => []);
    if (!response.ok) throw new Error(rows?.message || 'Gagal membaca data Supabase.');
    all.push(...rows);
    if (rows.length < 1000) return all;
  }
}

class DocumentReference {
  constructor(path) { this.path = path; this.id = path.at(-1); }
  collection(name) { return new CollectionReference([...this.path, name]); }
  async get() {
    if (this.path.length === 2 && this.path[0] === 'schools') {
      const rows = await rest('schools', 'select=id,data,updated_at&' + idFilter(this.id));
      return new DocumentSnapshot(this.id, rows?.[0]?.data);
    }
    if (this.path.length === 4 && this.path[0] === 'schools') {
      const rows = await rest('school_records', 'select=id,data&school_id=eq.' + encodeURIComponent(this.path[1]) + '&collection=eq.' + encodeURIComponent(this.path[2]) + '&' + idFilter(this.id));
      return new DocumentSnapshot(this.id, rows?.[0]?.data);
    }
    throw new Error('Dokumen Supabase tidak valid.');
  }
  async set(value, options = {}) {
    const data = serializable(value);
    if (this.path.length === 2 && this.path[0] === 'schools') {
      const existing = options.merge ? await this.get() : null;
      const merged = options.merge && existing?.exists ? { ...existing.data(), ...data } : data;
      await rest('schools', 'on_conflict=id', { method: 'POST', body: { id: this.id, data: merged, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=minimal' });
      return;
    }
    if (this.path.length === 4 && this.path[0] === 'schools') {
      const [, schoolId, collectionName] = this.path;
      const existing = options.merge ? await this.get() : null;
      const merged = options.merge && existing?.exists ? { ...existing.data(), ...data } : data;
      await rest('school_records', 'on_conflict=school_id%2Ccollection%2Cid', {
        method: 'POST',
        body: { school_id: schoolId, collection: collectionName, id: this.id, data: merged, updated_at: new Date().toISOString() },
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
      return;
    }
    throw new Error('Dokumen Supabase tidak valid.');
  }
  async delete() {
    if (this.path.length !== 4 || this.path[0] !== 'schools') throw new Error('Dokumen Supabase tidak valid.');
    const [, schoolId, collectionName] = this.path;
    await rest('school_records', 'school_id=eq.' + encodeURIComponent(schoolId) + '&collection=eq.' + encodeURIComponent(collectionName) + '&' + idFilter(this.id), { method: 'DELETE' });
  }
}

class WriteBatch {
  constructor() { this.operations = []; }
  set(ref, value, options) { this.operations.push(() => ref.set(value, options)); return this; }
  async commit() { return Promise.all(this.operations.map((operation) => operation())); }
}

export const FieldValue = { serverTimestamp: () => new Date() };
export async function checkDatabaseConnection() {
  await rest('schools', 'select=id&limit=1');
  return true;
}
export const db = {
  collection(name) { return new CollectionReference([name]); },
  batch() { return new WriteBatch(); },
};
