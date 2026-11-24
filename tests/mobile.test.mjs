import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { ROOT } from '../src/common.mjs';
import { renderMobile, validateMobileConfig } from '../src/mobile.mjs';

const EXIT = '🗼 全部流量 · 东京静态住宅', FRONT = '🇯🇵 日本中转（仅中转）', NODE = '🏠 东京静态住宅';
const example = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/mobile.example.json')));
const relay = name => ({ name, type: 'ss', server: 'transit.example.invalid', port: 443,
  cipher: 'aes-128-gcm', password: 'fixture' });
const subscription = () => ({
  proxies: [relay('🇯🇵 V日本 02'), relay('🇭🇰 Hong Kong 01'), relay('🇯🇵 V日本 01'), relay('🇺🇸 USA 01')],
  'proxy-groups': [{ name: 'OLD-HK', type: 'select', proxies: ['DIRECT'] }],
  rules: ['GEOIP,CN,DIRECT', 'MATCH,OLD-HK'],
  'proxy-providers': { old: { url: 'https://old.example.invalid/nodes' } },
  'rule-providers': { old: { url: 'https://old.example.invalid/rules' } },
  hosts: { 'example.invalid': '192.0.2.44' }, listeners: [{ name: 'old' }],
  'interface-name': 'en0', 'external-controller': '127.0.0.1:9090', tun: { enable: true },
  dns: { nameserver: ['system://'], 'nameserver-policy': { '+.example.invalid': 'system://' } }
});
const evaluate = (input = subscription(), source = renderMobile(example(), { demo: true })) => {
  const context = vm.createContext({ input });
  vm.runInContext(source, context, { timeout: 1000 });
  return JSON.parse(JSON.stringify(vm.runInContext('main(input)', context, { timeout: 1000 })));
};
function temp(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'mobile-template-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function cli(args) {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts/mobile.mjs'), ...args], { encoding: 'utf8', cwd: ROOT });
}

test('mobile retains only Japan relays and one residence from a mixed subscription', () => {
  const input = subscription(), before = structuredClone(input), result = evaluate(input);
  assert.deepEqual(result.proxies.map(p => p.name), ['🇯🇵 V日本 01', '🇯🇵 V日本 02', NODE]);
  assert.deepEqual(input, before);
  assert.deepEqual(evaluate(result), result);
});
test('mobile works with either airport alone and with an anytls Japan relay', () => {
  for (const names of [['🇯🇵 V日本 02', '🇯🇵 V日本 01'], ['🇯🇵 Japan 02', '🇯🇵 Japan 01']]) {
    const result = evaluate({ proxies: names.map(name => ({ ...relay(name), type: 'anytls' })) });
    assert.equal(result.proxies[0].name, names[1]);
    assert.equal(result.proxies.length, 3);
    assert.equal(result['proxy-groups'].find(g => g.name === FRONT).type, 'select');
  }
});
test('mobile TCP and GLOBAL choices always reach the residence before an airport', () => {
  const c = evaluate();
  assert.deepEqual(c.rules, ['NETWORK,UDP,REJECT', 'MATCH,' + EXIT]);
  const byName = new Map([...c.proxies, ...c['proxy-groups']].map(p => [p.name, p]));
  function visit(name, residentialSeen, chain = []) {
    assert.ok(!chain.includes(name), 'route cycle');
    assert.ok(!['DIRECT', 'REJECT'].includes(name), 'unexpected TCP escape');
    const p = byName.get(name); assert.ok(p, 'missing route');
    if (p.proxies) for (const next of p.proxies) visit(next, residentialSeen, [...chain, name]);
    else if (name === NODE) {
      assert.equal(p.type, 'socks5'); assert.equal(p.udp, false);
      assert.equal(p['dialer-proxy'], FRONT);
      visit(p['dialer-proxy'], true, [...chain, name]);
    } else assert.equal(residentialSeen, true, 'raw transit is reachable');
  }
  visit(EXIT, false); visit('GLOBAL', false);
  assert.equal(c['proxy-groups'].find(g => g.name === 'GLOBAL')['disable-udp'], true);
});
test('mobile discards subscription rules, providers, listeners, hosts and desktop bindings', () => {
  const c = evaluate();
  for (const key of ['proxy-providers', 'rule-providers', 'hosts', 'listeners', 'interface-name', 'external-controller', 'tun'])
    assert.equal(c[key], undefined);
  assert.equal(c.mode, 'rule'); assert.equal(c.ipv6, false); assert.equal(c['find-process-mode'], 'off');
  assert.equal(c['geo-auto-update'], false);
  assert.ok(!JSON.stringify(c).includes('OLD-HK'));
});
test('mobile destination DNS uses the residence and does not inherit DNS fallback', () => {
  const d = evaluate().dns;
  assert.deepEqual(d.nameserver, ['https://1.1.1.1/dns-query#' + EXIT]);
  assert.equal(d['respect-rules'], true); assert.equal(d['use-system-hosts'], false);
  assert.ok(d['proxy-server-nameserver'].every(x => x.startsWith('https://')));
  assert.equal(d['nameserver-policy'], undefined); assert.equal(d.fallback, undefined);
});
test('mobile rejects empty and provider-only subscriptions without returning an old route', () => {
  for (const input of [null, {}, { proxies: [] }, { 'proxy-providers': { example: {} } },
    { proxies: [relay('🇭🇰 Hong Kong via Japan')] }])
    assert.throws(() => evaluate(input), /MOBILE_NO_JAPAN_TRANSIT/);
});
test('mobile rejects pre-chained relays and physical-interface overrides', () => {
  for (const field of ['dialer-proxy', 'interface-name', 'routing-mark'])
    assert.throws(() => evaluate({ proxies: [{ ...relay('🇯🇵 Japan 01'), [field]: 'DIRECT' }] }), /MOBILE_NO_JAPAN_TRANSIT/);
});
test('mobile normalizes duplicate names and prevents collisions with generated groups', () => {
  const c = evaluate({ proxies: [relay(FRONT), relay(' ' + FRONT + ' '), relay('🇯🇵 Japan 01'), relay(' 🇯🇵 Japan 01 ')] });
  const names = [...c.proxies, ...c['proxy-groups']].map(p => p.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(c['proxy-groups'].find(g => g.name === FRONT).proxies, ['🇯🇵 Japan 01']);
});
test('mobile rejects malformed or unsupported relay entries', () => {
  for (const change of [{ type: 'direct' }, { port: 0 }, { port: '443' }, { port: 65536 },
    { server: '' }, { server: 'bad host' }, { name: '🇯🇵 Japan\nMATCH,DIRECT' }])
    assert.throws(() => evaluate({ proxies: [{ ...relay('🇯🇵 Japan 01'), ...change }] }), /MOBILE_NO_JAPAN_TRANSIT/);
});
test('mobile rendering preserves special credential characters without evaluating code', () => {
  const c = example();
  c.residential.password = ['fixture', '$&', '$1', '"', '\\', "');throw Error('injected');//", '\u2028'].join('-');
  const source = renderMobile(c, { demo: true });
  const ctx = vm.createContext({ input: subscription() });
  vm.runInContext(source, ctx); vm.runInContext(source, ctx);
  assert.equal(vm.runInContext('main(input)', ctx).proxies.at(-1).password, c.residential.password);
  assert.equal(evaluate(subscription(), source).proxies.at(-1).password, c.residential.password);
});
test('mobile rejects placeholders outside explicit demo mode', () => {
  assert.throws(() => renderMobile(example()), /MOBILE_DEMO_REQUIRES_FLAG/);
  const c = example(); c.demo = false;
  assert.throws(() => renderMobile(c), /MOBILE_EXAMPLE_NOT_DEPLOYABLE/);
  assert.doesNotThrow(() => renderMobile(example(), { demo: true }));
});
test('mobile validates credentials, hosts, port and unsupported fields with redacted errors', () => {
  const changes = [c => c.residential.type = 'http', c => c.residential.port = '1080',
    c => c.residential.port = 65536, c => c.residential.server = 'https://host.example.invalid/path',
    c => c.residential.server = Array(4).fill(999).join('.'), c => c.residential.password = '',
    c => c.residential.password = 'a'.repeat(256), c => c.residential.username = String.fromCharCode(10),
    c => c.residential['dialer-proxy'] = 'DIRECT', c => c.extra = true];
  for (const change of changes) {
    const c = example(); change(c);
    assert.throws(() => validateMobileConfig(c, { demo: true }), /^Error: MOBILE_[A-Z_]+$/);
  }
});
test('mobile CLI creates an ignored private copy with restrictive permissions', t => {
  fs.mkdirSync(path.join(ROOT, '.private'), { recursive: true, mode: 0o700 });
  const dir = fs.mkdtempSync(path.join(ROOT, '.private/mobile-init-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'config.json'), r = cli(['init', '--out', out]);
  assert.equal(r.status, 0, r.stderr); assert.deepEqual(JSON.parse(fs.readFileSync(out)), example());
  assert.equal(fs.statSync(out).mode & 0o777, 0o600);
  assert.notEqual(cli(['init', '--out', out]).status, 0);
  assert.equal(cli(['init', '--out', path.join(ROOT, 'examples/unsafe.json')]).stderr.trim(), 'MOBILE_PRIVATE_INPUT_PATH_REQUIRED');
});
test('mobile CLI renders a private file, never overwrites it, and prints no credentials', t => {
  const dir = temp(t), out = path.join(dir, 'mobile.private.js');
  const args = ['render', '--config', 'examples/mobile.example.json', '--out', out, '--demo'];
  const r = cli(args); assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).networkAccess, false);
  assert.equal(fs.statSync(out).mode & 0o777, 0o600);
  assert.ok(!r.stdout.includes('EXAMPLE_ONLY'));
  assert.deepEqual(evaluate(subscription(), fs.readFileSync(out, 'utf8')), evaluate());
  const before = fs.readFileSync(out, 'utf8'); assert.notEqual(cli(args).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), before);
  assert.equal(cli(['render', '--config', 'examples/mobile.example.json', '--out', path.join(dir, 'public.js'), '--demo']).stderr.trim(), 'MOBILE_PRIVATE_OUTPUT_SUFFIX_REQUIRED');
});
test('mobile CLI redacts parser errors and rejects unsafe private inputs', t => {
  const dir = temp(t), input = path.join(dir, 'broken.json'), out = path.join(dir, 'out.private.js');
  fs.writeFileSync(input, '{"password":"EXAMPLE_ONLY",bad}', { mode: 0o600 });
  const args = ['render', '--config', input, '--out', out, '--demo'];
  assert.equal(cli(args).stderr.trim(), 'MOBILE_OPERATION_FAILED_REDACTED');
  fs.writeFileSync(input, JSON.stringify(example())); fs.chmodSync(input, 0o644);
  assert.equal(cli(args).stderr.trim(), 'PRIVATE_INPUT_UNSAFE');
  fs.chmodSync(input, 0o600);
  const link = path.join(dir, 'link.json'); fs.symlinkSync(input, link);
  assert.equal(cli(['render', '--config', link, '--out', out, '--demo']).stderr.trim(), 'SYMLINK_REFUSED');
  assert.ok(!fs.existsSync(out));
});
test('mobile generated configuration passes an isolated Mihomo syntax check', { skip: !process.env.MIHOMO_BINARY }, t => {
  const dir = temp(t), file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify(evaluate()), { mode: 0o600 });
  const r = spawnSync(process.env.MIHOMO_BINARY, ['-t', '-d', dir, '-f', file], {
    encoding: 'utf8', timeout: 20000, env: { PATH: '/usr/bin:/bin' }
  });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
});
