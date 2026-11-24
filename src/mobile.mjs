import fs from 'node:fs';
import path from 'node:path';
import { isIP } from 'node:net';
import { ROOT, requireThat as ok } from './common.mjs';

export function validateMobileConfig(input, { demo = false } = {}) {
  ok(input && typeof input === 'object' && !Array.isArray(input), 'MOBILE_CONFIG_INVALID');
  ok(input.version === 1 && typeof input.demo === 'boolean', 'MOBILE_CONFIG_VERSION');
  ok(Object.keys(input).every(k => ['version', 'demo', 'residential'].includes(k)), 'MOBILE_UNKNOWN_FIELD');
  ok(!input.demo || demo, 'MOBILE_DEMO_REQUIRES_FLAG');
  const r = input.residential;
  ok(r && typeof r === 'object' && !Array.isArray(r), 'MOBILE_RESIDENTIAL_INVALID');
  ok(Object.keys(r).every(k => ['type', 'server', 'port', 'username', 'password'].includes(k)), 'MOBILE_UNKNOWN_FIELD');
  ok(r.type === 'socks5', 'MOBILE_SOCKS_REQUIRED');
  const domain = typeof r.server === 'string' && r.server.length <= 253 &&
    r.server.split('.').length > 1 && r.server.split('.').every(label =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
  ok(typeof r.server === 'string' && (isIP(r.server) === 4 || (domain && !/^[\d.]+$/.test(r.server))), 'MOBILE_SERVER_INVALID');
  ok(Number.isInteger(r.port) && r.port >= 1 && r.port <= 65535, 'MOBILE_PORT_INVALID');
  for (const key of ['username', 'password']) {
    ok(typeof r[key] === 'string' && Buffer.byteLength(r[key]) >= 1 && Buffer.byteLength(r[key]) <= 255 &&
      !/[\u0000-\u001f\u007f]/.test(r[key]), 'MOBILE_AUTH_INVALID');
  }
  if (!demo) {
    ok(!/(?:^|\.)(?:invalid|localhost|example\.(?:com|net|org))$/i.test(r.server) &&
      !/^(?:0\.|127\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(r.server) &&
      ![r.username, r.password].includes('EXAMPLE_ONLY'), 'MOBILE_EXAMPLE_NOT_DEPLOYABLE');
  }
  return { version: 1, demo: input.demo, residential: { ...r } };
}

// The imported phone script is self-contained; Node is only a local generator.
export function renderMobile(input, options = {}) {
  const config = validateMobileConfig(input, options);
  const template = fs.readFileSync(path.join(ROOT, 'templates/mobile-all-tokyo.js.in'), 'utf8');
  const token = '__TOKYO_RESIDENTIAL_JSON__';
  ok(template.split(token).length === 2, 'MOBILE_TEMPLATE_TOKEN_INVALID');
  // A callback preserves literal $&, $1, quotes and backslashes in credentials.
  return template.replace(token, () => JSON.stringify(config.residential));
}
