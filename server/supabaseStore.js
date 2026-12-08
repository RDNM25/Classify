import dotenv from 'dotenv';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

if (!process.env.VERCEL) {
  dotenv.config({ path: '.env.local' });
  dotenv.config();
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !supabaseSecretKey) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in the server environment.');
}

export const supabase = createClient(supabaseUrl, supabaseSecretKey, {
  auth: {
    autoRefreshToken: false,
    detectSessionInUrl: false,
    persistSession: false,
  },
});

const jsonSafe = (value) => JSON.parse(JSON.stringify(value ?? {}));

function throwIfError(error) {
  if (!error) return;
  const wrapped = new Error(error.message || 'Supabase request failed.');
  wrapped.code = error.code;
  wrapped.details = error.details;
  throw wrapped;
}

function comparable(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp)) return timestamp;
  }
  return value;
}

function compare(left, right) {
  const a = comparable(left);
  const b = comparable(right);
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : 1;
  return String(a).localeCompare(String(b), 'en', { numeric: true });
}

class DocumentSnapshot {
  constructor(id, value) {
    this.id = id;
    this.exists = value !== null && value !== undefined;
    this._value = value;
  }

  data() {
    return this._value;
  }
}

class QuerySnapshot {
  constructor(docs) {
    this.docs = docs;
    this.size = docs.length;
    this.empty = docs.length === 0;
  }
}

class SchoolDocumentReference {
  constructor(id) {
    this.id = id;
    this.kind = 'school';
  }

  collection(name) {
    return new RecordCollectionReference(this.id, name);
  }

  async get() {
    const { data, error } = await supabase
      .from('schools')
      .select('data')
      .eq('id', this.id)
      .maybeSingle();
    throwIfError(error);
    return new DocumentSnapshot(this.id, data?.data ?? null);
  }

  async set(value, options = {}) {
    let next = jsonSafe(value);
    if (options.merge) {
      const current = await this.get();
      next = { ...(current.data() || {}), ...next };
    }
    const { error } = await supabase.from('schools').upsert({
      id: this.id,
      data: next,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });
    throwIfError(error);
  }

  async update(value) {
    const current = await this.get();
    if (!current.exists) throw new Error(`School ${this.id} does not exist.`);
    await this.set(value, { merge: true });
  }
}

class RecordDocumentReference {
  constructor(schoolId, collection, id = randomUUID()) {
    this.schoolId = schoolId;
    this.collectionName = collection;
    this.id = id;
    this.kind = 'record';
  }

  async get() {
    const { data, error } = await supabase
      .from('school_records')
      .select('data')
      .eq('school_id', this.schoolId)
      .eq('collection', this.collectionName)
      .eq('id', this.id)
      .maybeSingle();
    throwIfError(error);
    return new DocumentSnapshot(this.id, data?.data ?? null);
  }

  async set(value, options = {}) {
    let next = jsonSafe(value);
    if (options.merge) {
      const current = await this.get();
      next = { ...(current.data() || {}), ...next };
    }
    const now = new Date().toISOString();
    const { error } = await supabase.from('school_records').upsert({
      school_id: this.schoolId,
      collection: this.collectionName,
      id: this.id,
      data: next,
      updated_at: now,
    }, { onConflict: 'school_id,collection,id' });
    throwIfError(error);
  }

  async create(value) {
    const { error } = await supabase.from('school_records').insert({
      school_id: this.schoolId,
      collection: this.collectionName,
      id: this.id,
      data: jsonSafe(value),
    });
    throwIfError(error);
  }

  async update(value) {
    const current = await this.get();
    if (!current.exists) throw new Error(`Record ${this.id} does not exist.`);
    await this.set(value, { merge: true });
  }

  async delete() {
    const { error } = await supabase.from('school_records')
      .delete()
      .eq('school_id', this.schoolId)
      .eq('collection', this.collectionName)
      .eq('id', this.id);
    throwIfError(error);
  }
}

class RecordCollectionReference {
  constructor(schoolId, collection) {
    if (!/^[\w-]{1,100}$/.test(collection)) throw new Error('Invalid school data collection.');
    this.schoolId = schoolId;
    this.collectionName = collection;
    this.filters = [];
    this.sorts = [];
    this.rowLimit = null;
  }

  doc(id) {
    return new RecordDocumentReference(this.schoolId, this.collectionName, id || randomUUID());
  }

  async add(value) {
    const ref = this.doc();
    await ref.create(value);
    return ref;
  }

  where(field, operator, value) {
    if (!['==', '!=', '>', '>=', '<', '<='].includes(operator)) {
      throw new Error(`Unsupported filter operator: ${operator}`);
    }
    const query = this.copy();
    query.filters.push({ field, operator, value });
    return query;
  }

  orderBy(field, direction = 'asc') {
    const query = this.copy();
    query.sorts.push({ field, direction: direction === 'desc' ? 'desc' : 'asc' });
    return query;
  }

  limit(value) {
    const query = this.copy();
    query.rowLimit = Math.max(0, Number(value) || 0);
    return query;
  }

  copy() {
    const query = new RecordCollectionReference(this.schoolId, this.collectionName);
    query.filters = [...this.filters];
    query.sorts = [...this.sorts];
    query.rowLimit = this.rowLimit;
    return query;
  }

  async get() {
    const rows = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase.from('school_records')
        .select('id,data')
        .eq('school_id', this.schoolId)
        .eq('collection', this.collectionName)
        .order('id', { ascending: true })
        .range(from, from + pageSize - 1);
      throwIfError(error);
      rows.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }

    let records = rows.map((row) => ({ id: row.id, data: row.data || {} }));
    records = records.filter((record) => this.filters.every(({ field, operator, value }) => {
      const result = compare(record.data?.[field], value);
      if (operator === '==') return result === 0;
      if (operator === '!=') return result !== 0;
      if (operator === '>') return result > 0;
      if (operator === '>=') return result >= 0;
      if (operator === '<') return result < 0;
      return result <= 0;
    }));

    for (const { field, direction } of [...this.sorts].reverse()) {
      records.sort((left, right) => compare(left.data?.[field], right.data?.[field]) * (direction === 'desc' ? -1 : 1));
    }
    if (this.rowLimit !== null) records = records.slice(0, this.rowLimit);
    return new QuerySnapshot(records.map((record) => new DocumentSnapshot(record.id, record.data)));
  }
}

class WriteBatch {
  constructor() {
    this.operations = [];
  }

  set(ref, value, options = {}) {
    this.operations.push({ kind: 'set', ref, value, merge: Boolean(options.merge) });
    return this;
  }

  create(ref, value) {
    this.operations.push({ kind: 'create', ref, value });
    return this;
  }

  delete(ref) {
    this.operations.push({ kind: 'delete', ref });
    return this;
  }

  async commit() {
    const schoolOps = this.operations.filter(({ ref }) => ref.kind === 'school');
    for (const operation of schoolOps) {
      if (operation.kind === 'delete') throw new Error('School records cannot be deleted through a batch.');
      if (operation.kind === 'create') {
        const { error } = await supabase.from('schools').insert({ id: operation.ref.id, data: jsonSafe(operation.value) });
        throwIfError(error);
      } else {
        await operation.ref.set(operation.value, { merge: operation.merge });
      }
    }

    const groups = new Map();
    for (const operation of this.operations.filter(({ ref }) => ref.kind === 'record')) {
      const key = `${operation.ref.schoolId}\u0000${operation.ref.collectionName}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(operation);
    }

    for (const operations of groups.values()) {
      const first = operations[0].ref;
      const ids = [...new Set(operations.map(({ ref }) => ref.id))];
      const needsExisting = operations.some((operation) => operation.kind === 'set' && operation.merge);
      const existing = new Map();
      if (needsExisting) {
        const { data, error } = await supabase.from('school_records')
          .select('id,data')
          .eq('school_id', first.schoolId)
          .eq('collection', first.collectionName)
          .in('id', ids);
        throwIfError(error);
        for (const row of data || []) existing.set(row.id, row.data || {});
      }

      const creates = operations.filter((operation) => operation.kind === 'create');
      if (creates.length) {
        const { error } = await supabase.from('school_records').upsert(creates.map(({ ref, value }) => ({
          school_id: ref.schoolId,
          collection: ref.collectionName,
          id: ref.id,
          data: jsonSafe(value),
        })), { onConflict: 'school_id,collection,id', ignoreDuplicates: true });
        throwIfError(error);
      }

      const sets = operations.filter((operation) => operation.kind === 'set');
      if (sets.length) {
        const { error } = await supabase.from('school_records').upsert(sets.map(({ ref, value, merge }) => ({
          school_id: ref.schoolId,
          collection: ref.collectionName,
          id: ref.id,
          data: merge ? { ...(existing.get(ref.id) || {}), ...jsonSafe(value) } : jsonSafe(value),
          updated_at: new Date().toISOString(),
        })), { onConflict: 'school_id,collection,id' });
        throwIfError(error);
      }

      const deletes = operations.filter((operation) => operation.kind === 'delete');
      if (deletes.length) {
        const { error } = await supabase.from('school_records').delete()
          .eq('school_id', first.schoolId)
          .eq('collection', first.collectionName)
          .in('id', deletes.map(({ ref }) => ref.id));
        throwIfError(error);
      }
    }
    return [];
  }
}

class Database {
  collection(name) {
    if (name !== 'schools') throw new Error(`Unsupported top-level collection: ${name}`);
    return { doc: (id) => new SchoolDocumentReference(id) };
  }

  batch() {
    return new WriteBatch();
  }

  async healthCheck() {
    const { error } = await supabase.from('schools').select('id').limit(1);
    throwIfError(error);
    return true;
  }
}

export const db = new Database();
export const FieldValue = { serverTimestamp: () => new Date() };
