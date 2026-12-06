// Publish only provider endpoint metadata; credentials stay in private settings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { LANES, validateTransit } from './tokyo-practical-config.mjs';

const CACHE = path.join(os.homedir(), 'Library/Application Support/io.github.clash-verge-rev.clash-verge-rev/proxy_providers');
export const TRANSIT_SOURCES = Object.freeze({
  bygcloud: { file: CACHE + '/unified-bygcloud.yaml', name: '🇯🇵 V日本 01' },
  nexitally: { file: CACHE + '/unified-nexitally.yaml', name: '🇯🇵 Japan 01' }
});
// Cache only parsed, credential-free metadata. Every call still reopens and
// validates the source and hashes its current bytes before accepting a hit.
const parsedEndpoints = new Map();
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
export function transitIdentityDigest(node) {
  const { server, port, ...identity } = node;
  return crypto.createHash('sha256').update(JSON.stringify(canonical(identity))).digest('hex');
}
export function endpointMetadata(lane, node) {
  validateTransit(lane, node);
  return { name: node.name, type: node.type, server: node.server, port: node.port, identity: transitIdentityDigest(node) };
}
export function providerNodeBlock(text) {
  const lines = text.split('\n'), begin = lines.findIndex(s => /^proxies:\s*$/.test(s));
  if (begin < 0 || lines.filter(s => /^proxies:\s*$/.test(s)).length !== 1) throw Error('TRANSIT_SOURCE_INVALID');
  let end = begin + 1;
  // YAML permits sequence items at column zero. Do not mistake '-' for a new key.
  while (end < lines.length && !/^[A-Za-z][A-Za-z0-9_-]*\s*:/.test(lines[end])) end++;
  return lines.slice(begin, end).join('\n');
}
export function readTransitEndpoints({ uid = process.getuid(), now = Date.now(), sources = TRANSIT_SOURCES } = {}) {
  const lanes = {}, errors = {};
  for (const lane of LANES) {
    try {
      const source = sources[lane], parent = fs.lstatSync(path.dirname(source.file));
      if (!parent.isDirectory() || parent.isSymbolicLink() || parent.uid !== uid || (parent.mode & 0o022)) throw Error('UNSAFE');
      const fd = fs.openSync(source.file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      let text;
      try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.uid !== uid || (stat.mode & 0o022) || stat.size > 4 * 1024 * 1024) throw Error('UNSAFE');
        text = fs.readFileSync(fd, 'utf8');
      } finally { fs.closeSync(fd); }
      const key = JSON.stringify([lane, source.file, source.name]);
      const hash = crypto.createHash('sha256').update(text).digest('hex');
      const cached = parsedEndpoints.get(key);
      if (cached?.hash === hash) { lanes[lane] = structuredClone(cached.metadata); continue; }
      const result = spawnSync('/usr/bin/ruby', ['-rjson', '-ryaml', '-e',
        'STDOUT.write(JSON.generate(YAML.safe_load(STDIN.read, [], [], true)))'],
      { input: providerNodeBlock(text), encoding: 'utf8', timeout: 2000, maxBuffer: 4 * 1024 * 1024,
        env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } });
      if (result.status !== 0) throw Error('PARSE');
      const nodes = JSON.parse(result.stdout).proxies;
      if (!Array.isArray(nodes)) throw Error('FORMAT');
      const found = nodes.filter(n => n && (n.name === source.name ||
        (lane === 'nexitally' && n.name === source.name + ' [DIP Japan-Tokyo]')));
      if (found.length !== 1) throw Error('AMBIGUOUS');
      lanes[lane] = endpointMetadata(lane, { ...found[0], name: source.name });
      parsedEndpoints.set(key, { hash, metadata: structuredClone(lanes[lane]) });
      while (parsedEndpoints.size > 16) parsedEndpoints.delete(parsedEndpoints.keys().next().value);
    } catch { errors[lane] = 'SOURCE_UNAVAILABLE_OR_INVALID'; }
  }
  return { version: 1, at: new Date(now).toISOString(), lanes, errors };
}
function allowedServer(server, previous) {
  if (typeof server !== 'string' || typeof previous !== 'string' || net.isIP(server) || net.isIP(previous)) return false;
  const dns = s => s.length <= 253 && s.split('.').every(x => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x));
  if (!dns(server) || !dns(previous)) return false;
  const labels = previous.split('.');
  if (labels.length < 3) return server === previous;
  const suffix = '.' + labels.slice(1).join('.');
  return server.endsWith(suffix) && server.split('.').length === labels.length;
}
export function applyTransitEndpoints(transits, snapshot, { now = Date.now() } = {}) {
  const result = structuredClone(transits), changed = [], rejected = [];
  const age = now - Date.parse(snapshot?.at);
  if (snapshot?.version !== 1 || !Number.isFinite(age) || age < 0 || age > 15000)
    return { transits: result, status: 'NO_FRESH_SNAPSHOT', changed, rejected };
  for (const lane of LANES) {
    const old = transits[lane], next = snapshot.lanes?.[lane];
    if (!next) continue;
    if (next.name !== old.name || next.type !== old.type || next.identity !== transitIdentityDigest(old) ||
        !Number.isInteger(next.port) || next.port < 1 || next.port > 65535 || !allowedServer(next.server, old.server)) {
      rejected.push(lane); continue;
    }
    result[lane] = { ...old, server: next.server, port: next.port };
    validateTransit(lane, result[lane]);
    if (next.server !== old.server || next.port !== old.port) changed.push(lane);
  }
  return { transits: result, status: rejected.length ? 'REVIEW_REQUIRED' : changed.length ? 'UPDATED' : 'UNCHANGED', changed, rejected };
}
