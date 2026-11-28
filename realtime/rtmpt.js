'use strict';

// RTMPT carries RTMP frames in HTTP POSTs. Sessions and shared objects are
// deliberately ephemeral: account data remains in MongoDB.
const crypto = require('crypto');
const express = require('express');
const net = require('net');

const MAX_BODY = 1024 * 1024;
const MAX_SESSIONS = 300;
const MAX_PENDING = 2 * 1024 * 1024;
const SESSION_TTL = 90 * 1000;

function readAmf(buf, position = 0, depth = 0) {
  if (depth > 16 || position >= buf.length) throw Error('invalid AMF');
  const marker = buf[position++];
  if (marker === 0) {
    if (position + 8 > buf.length) throw Error('short number');
    return [buf.readDoubleBE(position), position + 8];
  }
  if (marker === 1) {
    if (position >= buf.length) throw Error('short boolean');
    return [!!buf[position], position + 1];
  }
  if (marker === 2 || marker === 12) {
    const width = marker === 2 ? 2 : 4;
    if (position + width > buf.length) throw Error('short string');
    const length = width === 2 ? buf.readUInt16BE(position) : buf.readUInt32BE(position);
    position += width;
    if (position + length > buf.length) throw Error('short string body');
    return [buf.toString('utf8', position, position + length), position + length];
  }
  if (marker === 5 || marker === 6) return [null, position];
  if (marker === 3 || marker === 8) {
    if (marker === 8) position += 4;
    const result = Object.create(null);
    while (true) {
      if (position + 3 > buf.length) throw Error('short object');
      const length = buf.readUInt16BE(position); position += 2;
      if (length === 0 && buf[position] === 9) return [result, position + 1];
      if (position + length > buf.length) throw Error('short key');
      const key = buf.toString('utf8', position, position + length); position += length;
      [result[key], position] = readAmf(buf, position, depth + 1);
    }
  }
  throw Error('unsupported AMF type ' + marker);
}

function amf(value) {
  if (value === null || value === undefined) return Buffer.from([5]);
  if (typeof value === 'number') { const b = Buffer.alloc(9); b[0] = 0; b.writeDoubleBE(value, 1); return b; }
  if (typeof value === 'boolean') return Buffer.from([1, value ? 1 : 0]);
  if (typeof value === 'string') {
    const str = Buffer.from(value); if (str.length > 65535) throw Error('string too large');
    const h = Buffer.alloc(3); h[0] = 2; h.writeUInt16BE(str.length, 1); return Buffer.concat([h, str]);
  }
  const parts = [Buffer.from([3])];
  for (const [key, val] of Object.entries(value)) {
    const str = Buffer.from(key); if (str.length > 65535) throw Error('key too large');
    const len = Buffer.alloc(2); len.writeUInt16BE(str.length); parts.push(len, str, amf(val));
  }
  parts.push(Buffer.from([0, 0, 9])); return Buffer.concat(parts);
}

function frame(type, body, csid = 3) {
  if (body.length > 0xffffff) throw Error('message too large');
  const header = Buffer.alloc(12); header[0] = csid; header.writeUIntBE(body.length, 4, 3); header[7] = type;
  const parts = [header, body.subarray(0, 128)];
  for (let p = 128; p < body.length; p += 128) parts.push(Buffer.from([0xc0 | csid]), body.subarray(p, p + 128));
  return Buffer.concat(parts);
}

function soEvent(type, data = Buffer.alloc(0)) {
  const h = Buffer.alloc(5); h[0] = type; h.writeUInt32BE(data.length, 1); return Buffer.concat([h, data]);
}
function soMessage(name, type, events, version = 0, flags = Buffer.alloc(8)) {
  const bytes = Buffer.from(name); const h = Buffer.alloc(2 + bytes.length + 12);
  h.writeUInt16BE(bytes.length); bytes.copy(h, 2); h.writeUInt32BE(version, 2 + bytes.length); flags.copy(h, 6 + bytes.length);
  return frame(type, Buffer.concat([...(type === 16 ? [Buffer.from([0])] : []), h, ...events]), 4);
}

class Session {
  constructor(id, authenticate, objects) {
    this.id = id; this.authenticate = authenticate; this.objects = objects;
    this.buffer = Buffer.alloc(0); this.stage = 0; this.chunks = new Map();
    this.chunkSize = 128; this.out = []; this.auth = null; this.updated = Date.now();
    this.subscriptions = new Set(); this.nextSequence = 0; this.pendingRequests = new Map();
  }
  queue(buf) { this.out.push(buf); if (this.out.reduce((n, b) => n + b.length, 0) > MAX_PENDING) throw Error('output limit'); }
  drain() { const all = Buffer.concat([Buffer.from([1]), ...this.out]); this.out = []; return all; }
  close() { for (const obj of this.subscriptions) obj.sessions.delete(this); this.subscriptions.clear(); for (const item of this.pendingRequests.values()) { clearTimeout(item.timer); if (!item.res.headersSent) item.res.status(404).end(); } this.pendingRequests.clear(); }
  feed(data) {
    this.updated = Date.now(); this.buffer = Buffer.concat([this.buffer, data]);
    if (this.buffer.length > MAX_BODY * 2) throw Error('input limit');
    if (this.stage === 0) {
      if (this.buffer.length < 1537) return;
      if (this.buffer[0] !== 3) throw Error('unsupported handshake');
      const c1 = this.buffer.subarray(1, 1537); const s1 = crypto.randomBytes(1536);
      s1.writeUInt32BE(Math.floor(Date.now() / 1000), 0); s1.writeUInt32BE(0, 4);
      this.queue(Buffer.concat([Buffer.from([3]), s1, c1])); this.buffer = this.buffer.subarray(1537); this.stage = 1;
    }
    if (this.stage === 1) { if (this.buffer.length < 1536) return; this.buffer = this.buffer.subarray(1536); this.stage = 2; }
    while (this.parseChunk()) {}
  }
  parseChunk() {
    const b = this.buffer; if (!b.length) return false;
    const fmt = b[0] >> 6; let csid = b[0] & 63; let p = 1;
    if (csid === 0) { if (b.length < 2) return false; csid = 64 + b[1]; p++; }
    else if (csid === 1) { if (b.length < 3) return false; csid = 64 + b[1] + 256 * b[2]; p += 2; }
    const old = this.chunks.get(csid); const sizes = [11, 7, 3, 0];
    if (fmt && !old) throw Error('missing chunk header');
    if (b.length < p + sizes[fmt]) return false;
    const header = old ? { ...old } : {};
    if (fmt < 3) { header.timestamp = b.readUIntBE(p, 3); p += 3; }
    if (fmt < 2) { header.length = b.readUIntBE(p, 3); header.type = b[p + 3]; p += 4; }
    if (fmt === 0) { header.stream = b.readUInt32LE(p); p += 4; }
    if (fmt < 3) header.extended = header.timestamp === 0xffffff;
    if (header.extended) { if (b.length < p + 4) return false; p += 4; }
    if (!Number.isInteger(header.length) || header.length > MAX_BODY) throw Error('bad frame length');
    const previous = old && old.received < old.length ? old : null;
    if (fmt !== 3 && previous) throw Error('interleaved chunk header');
    const received = previous ? previous.received : 0;
    const count = Math.min(this.chunkSize, header.length - received);
    if (b.length < p + count) return false;
    const parts = previous ? previous.parts.slice() : [];
    parts.push(b.subarray(p, p + count)); header.parts = parts; header.received = received + count;
    this.buffer = b.subarray(p + count); this.chunks.set(csid, header);
    if (header.received === header.length) this.handle(header.type, Buffer.concat(parts));
    return true;
  }
  handle(type, body) {
    if (type === 1) { if (body.length !== 4) throw Error('bad chunk size'); const n = body.readUInt32BE(); if (!n || n > MAX_BODY) throw Error('bad chunk size'); this.chunkSize = n; return; }
    if (type === 20 || type === 17) {
      let p = type === 17 ? 1 : 0; const args = [];
      while (p < body.length) { let v; [v, p] = readAmf(body, p); args.push(v); }
      if (args[0] !== 'connect') return;
      const id = Number(args[3]); const ticket = args[4];
      // Installed desktop clients use rtmpt://helloserver without a path.
      const app = args[2]?.app;
      const supportedApp = app === 'HelloServer' || app === '' || (args[2] && app == null);
      if (this.auth || !supportedApp || !Number.isSafeInteger(id) || id < 1 || !this.authenticate(ticket, id)) throw Error('unauthorized connection');
      this.auth = id;
      const window = Buffer.alloc(4); window.writeUInt32BE(2500000);
      this.queue(frame(5, window, 2)); this.queue(frame(6, Buffer.concat([window, Buffer.from([2])]), 2));
      this.queue(frame(4, Buffer.alloc(6), 2));
      this.queue(frame(20, Buffer.concat([amf('_result'), amf(args[1]), amf({fmsVer:'FMS/3,0,4,423',capabilities:31}), amf({level:'status',code:'NetConnection.Connect.Success',description:'Connection succeeded.',objectEncoding:Number(args[2]?.objectEncoding || 0)})])));
      this.queue(frame(20, Buffer.concat([amf('onBWDone'), amf(0), amf(null)])));
      return;
    }
    if (type === 16 || type === 19) { if (!this.auth) throw Error('unauthorized shared object'); this.shared(type, body); }
  }
  shared(type, body) {
    if (type === 16) { if (body[0] !== 0) throw Error('invalid AMF3 shared object'); body = body.subarray(1); }
    if (body.length < 14) throw Error('short shared object');
    const length = body.readUInt16BE(0); if (length > 256 || body.length < 14 + length) throw Error('bad shared object name');
    const name = body.toString('utf8', 2, 2 + length); const flags = body.subarray(6 + length, 14 + length);
    // Keep legacy shared-object traffic private until cross-player permissions
    // and message provenance have been implemented and tested.
    const objectKey = `${this.auth}:${name}`;
    let obj = this.objects.get(objectKey); if (!obj) { if (this.objects.size >= 2000) throw Error('object limit'); obj = {name, version:0, sessions:new Set(), values:new Map()}; this.objects.set(objectKey, obj); }
    let p = 14 + length;
    while (p < body.length) {
      if (p + 5 > body.length) throw Error('short event'); const event = body[p]; const n = body.readUInt32BE(p + 1); p += 5;
      if (p + n > body.length) throw Error('short event body'); const data = body.subarray(p, p+n); p += n;
      if (event === 1) {
        obj.sessions.add(this); this.subscriptions.add(obj);
        const values = []; for (const [key,value] of obj.values) { const kb = Buffer.from(key), h = Buffer.alloc(2); h.writeUInt16BE(kb.length); values.push(h,kb,value); }
        this.queue(soMessage(name, type, [soEvent(8), ...(values.length ? [soEvent(4, Buffer.concat(values))] : []), soEvent(11)], obj.version, flags));
      } else if (event === 2) { obj.sessions.delete(this); this.subscriptions.delete(obj); }
      else if (event === 3 || event === 10) {
        if (!obj.sessions.has(this) || data.length < 2) throw Error('invalid change');
        const keyLength = data.readUInt16BE(0); if (keyLength > 256 || data.length < 2 + keyLength) throw Error('invalid key');
        const key = data.toString('utf8', 2, 2 + keyLength); const value = data.subarray(2 + keyLength);
        if (event === 3) obj.values.set(key, Buffer.from(value)); else obj.values.delete(key); obj.version++;
        for (const other of obj.sessions) other.queue(soMessage(name, type, [soEvent(event === 3 ? 4 : 9, event === 3 ? data : data.subarray(0, 2 + keyLength))], obj.version, flags));
      } else if (event === 6) { if (!obj.sessions.has(this)) throw Error('not subscribed'); for (const other of obj.sessions) other.queue(soMessage(name, type, [soEvent(6, data)], obj.version, flags)); }
    }
  }
}

function router(authenticate, options = {}) {
  const app = express.Router(); const sessions = new Map(); const objects = new Map(); const opens = new Map();
  const cleanup = () => { const cutoff = Date.now() - SESSION_TTL; for (const [id, s] of sessions) if (s.updated < cutoff) { s.close(); sessions.delete(id); } for (const [name,o] of objects) if (!o.sessions.size) objects.delete(name); for (const [ip,item] of opens) if (item.expires < Date.now()) opens.delete(ip); };
  app.get('/presence', (_req, res) => {
    cleanup();
    const online = new Set();
    for (const session of sessions.values()) {
      if (session.auth) online.add(session.auth);
    }
    res.set('Cache-Control', 'no-store').json({ online: online.size });
  });
  app.post(/^\/(fcs\/ident2|open\/1|(?:send|idle|close)\/[0-9]{1,10}\/\d+)$/, express.raw({type:'*/*',limit:MAX_BODY}), (req, res) => {
    cleanup(); res.set('Cache-Control', 'no-store'); res.type('application/x-fcs');
    if (req.path === '/fcs/ident2') return res.status(404).end();
    const clientKey = req.get('x-rtmpt-client-key') || '';
    if (options.requireClientKey && !/^[0-9a-f]{64}$/.test(clientKey)) return res.status(403).end();
    if (req.path === '/open/1') {
      const forwarded = String(req.get('x-forwarded-for') || '').split(',').pop().trim();
      const ip = net.isIP(forwarded) ? forwarded : req.socket.remoteAddress;
      let limit = opens.get(ip); if (!limit) { if (opens.size >= 5000) return res.status(503).end(); limit = {count:0,expires:Date.now()+60000}; opens.set(ip,limit); }
      if (++limit.count > 30) return res.status(429).end();
      if (sessions.size >= MAX_SESSIONS) return res.status(503).end();
      let id; do { id = String(crypto.randomInt(1, 0x7fffffff)); } while (sessions.has(id));
      const session = new Session(id,authenticate,objects); session.clientKey = clientKey; sessions.set(id,session); return res.send(Buffer.from(id+'\n'));
    }
    const [, op, id, number] = req.path.split('/'); const s = sessions.get(id); if (!s) return res.status(404).end();
    if (options.requireClientKey && !crypto.timingSafeEqual(Buffer.from(s.clientKey), Buffer.from(clientKey))) return res.status(403).end();
    const sequence = Number(number);
    if (!Number.isSafeInteger(sequence) || sequence < s.nextSequence || sequence > s.nextSequence + 16 || s.pendingRequests.has(sequence)) return res.status(409).end();
    const item = {op, body:Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), res};
    item.timer = setTimeout(() => { if (s.pendingRequests.delete(sequence) && !res.headersSent) res.status(408).end(); }, 5000);
    s.pendingRequests.set(sequence, item);
    while (s.pendingRequests.has(s.nextSequence)) {
      const next = s.pendingRequests.get(s.nextSequence++); s.pendingRequests.delete(s.nextSequence - 1); clearTimeout(next.timer);
      try {
        s.updated = Date.now();
        if (next.op === 'send') s.feed(next.body);
        next.res.send(s.drain());
        if (next.op === 'close') { s.close(); sessions.delete(id); return; }
      } catch (error) {
        console.log('[RTMPT] rejected frame:', String(error.message).slice(0, 100));
        if (!next.res.headersSent) next.res.status(400).end(); s.close(); sessions.delete(id); return;
      }
    }
  });
  return app;
}
module.exports = { router, Session, readAmf, amf, frame };

