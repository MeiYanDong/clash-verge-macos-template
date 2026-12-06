import assert from 'node:assert/strict';
import net from 'node:net';
import { validatePorts, LANES } from './tokyo-practical-config.mjs';
import { DESKTOP_PROCESS_PATTERN } from './claude-desktop-egress.mjs';

export const VN_GROUP = 'VN-VERIFIED-CHAIN';
export const VN_PUBLIC_GROUP = 'Claude · 越南静态住宅';
export const VN_GATE = 'Claude 越南专线（受控入口）';
export const vnResidenceName = lane => `VN-RESIDENTIAL-${lane.toUpperCase()}`;
export const MINI_CHROME_PROCESS_PATTERN = DESKTOP_PROCESS_PATTERN.replace('Claude[.]app', 'Google Chrome[.]app');
const transitName = lane => `VN-TRANSIT-${lane.toUpperCase()}`;
export const MANAGEMENT_CIDRS = [
  '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16',
  '169.254.0.0/16', '100.64.0.0/10', '::1/128', 'fc00::/7', 'fe80::/10'
];
const assertHost = host => assert.ok(typeof host === 'string' && host.length && !/[\s/]/.test(host), 'VN_INVALID_HOST');
export function hongKongNodes(nodes, lane) {
  assert.ok(LANES.includes(lane));
  const pattern = lane === 'bygcloud' ? /^🇭🇰 V香港 \d+$/ : /^🇭🇰 Hong Kong \d+(?: \[Premium\])?$/;
  return nodes.map(n => ({ ...structuredClone(n), name: n.name.replace(/^\[(BG|NX)\] /, '') }))
    .filter(n => pattern.test(n.name));
}

export function makeVietnamCore({ intake, transits, ports, interfaceName, token }) {
  validatePorts(ports);
  assert.equal(intake?.protocol, 'socks5');
  assert.equal(intake?.expectedExit?.country, 'VN');
  assert.equal(net.isIP(intake.expectedExit.ipv4), 4);
  assertHost(intake.server);
  assert.ok(Number.isInteger(intake.port) && intake.port > 0 && intake.port < 65536);
  assert.equal(intake.authentication?.method, 'username-password');
  assert.ok(intake.authentication.username && intake.authentication.password);
  assert.match(interfaceName, /^en\d+$/);
  assert.match(token, /^[a-f0-9]{48}$/);
  const proxies = [], groups = [];
  for (const lane of LANES) {
    const pool = transits?.[lane];
    assert.ok(Array.isArray(pool) && pool.length > 0, 'VN_EMPTY_HONG_KONG_POOL');
    assert.equal(hongKongNodes(pool, lane).length, pool.length, 'VN_REGION_MISMATCH');
    const names = [];
    for (const [index, node] of pool.entries()) {
      assert.equal(node.type, lane === 'bygcloud' ? 'vless' : 'anytls');
      assertHost(node.server);
      assert.ok(Number.isInteger(node.port) && node.port > 0 && node.port < 65536);
      assert.ok(lane === 'bygcloud' ? node.uuid : node.password);
      for (const key of ['dialer-proxy', 'interface-name', 'routing-mark']) assert.ok(!(key in node), 'VN_INHERITED_ROUTE');
      const name = `${transitName(lane)}-${index + 1}`;
      names.push(name); proxies.push({ ...structuredClone(node), name, udp: false });
    }
    groups.push({ name: transitName(lane), type: 'url-test', proxies: names,
      url: 'https://www.gstatic.com/generate_204', interval: 60, timeout: 5000,
      tolerance: 150, lazy: false, 'expected-status': 204, 'empty-fallback': 'REJECT' });
    proxies.push({ name: vnResidenceName(lane), type: 'socks5', server: intake.server,
      port: intake.port, username: intake.authentication.username, password: intake.authentication.password,
      udp: false, 'dialer-proxy': transitName(lane) });
  }
  groups.push({ name: VN_GROUP, type: 'select', proxies: LANES.map(vnResidenceName),
    'empty-fallback': 'REJECT', 'disable-udp': true, interval: 0 });
  return {
    mode: 'rule', 'mixed-port': ports.upstream, 'allow-lan': false, 'bind-address': '127.0.0.1',
    authentication: [], 'external-controller': `127.0.0.1:${ports.controller}`, secret: token,
    'interface-name': interfaceName, ipv6: false, 'find-process-mode': 'off',
    'log-level': 'silent', 'tcp-concurrent': true, tun: { enable: false },
    profile: { 'store-selected': false, 'store-fake-ip': false }, proxies, 'proxy-groups': groups,
    listeners: LANES.map(lane => ({ name: `probe-${lane}`, type: 'http', listen: '127.0.0.1',
      port: ports[lane], proxy: vnResidenceName(lane), users: [{ username: 'probe', password: token }] })),
    dns: { enable: true, listen: '127.0.0.1:0', ipv6: false, 'enhanced-mode': 'redir-host',
      'use-hosts': false, 'use-system-hosts': false, 'default-nameserver': ['223.5.5.5', '223.6.6.6'],
      'proxy-server-nameserver': [`https://223.5.5.5/dns-query#${interfaceName}`, `https://223.6.6.6/dns-query#${interfaceName}`],
      nameserver: [`https://1.1.1.1/dns-query#${VN_GROUP}`] },
    rules: ['NETWORK,udp,REJECT', `MATCH,${VN_GROUP}`]
  };
}
export const VIETNAM_PROFILE = Object.freeze({ makeConfig: makeVietnamCore,
  groupName: VN_GROUP, residenceName: vnResidenceName, country: 'VN' });

// This rule belongs to the mini, not to the Air's shared routing source. Put
// application ownership after local management exceptions but before website
// rules: Chrome's ChatGPT tab uses Vietnam; the Codex app still uses the US.
export function miniChromeRules() {
  return ['udp', 'tcp'].map(network =>
    `AND,((PROCESS-PATH-REGEX,${MINI_CHROME_PROCESS_PATTERN}),(NETWORK,${network})),${network === 'udp' ? 'REJECT' : VN_PUBLIC_GROUP}`);
}
export function withMiniChromeVietnam(input) {
  assert.equal(input.mode, 'rule');
  assert.equal(input['find-process-mode'], 'always');
  assert.deepEqual(input['proxy-groups'].find(g => g.name === VN_PUBLIC_GROUP)?.proxies, [VN_GATE]);
  const c = structuredClone(input), rules = miniChromeRules();
  const boundary = c.rules.indexOf('IP-CIDR6,::/0,REJECT,no-resolve');
  assert.ok(boundary >= 0, 'MINI_MANAGEMENT_BOUNDARY_MISSING');
  const management = ['DOMAIN-SUFFIX,localhost,DIRECT', 'DOMAIN-SUFFIX,local,DIRECT', 'DOMAIN-SUFFIX,ts.net,DIRECT',
    ...MANAGEMENT_CIDRS.map(cidr => `${cidr.includes(':') ? 'IP-CIDR6' : 'IP-CIDR'},${cidr},DIRECT,no-resolve`)];
  for (const rule of management) assert.ok(c.rules.indexOf(rule) >= 0 && c.rules.indexOf(rule) < boundary, 'MINI_MANAGEMENT_ORDER');
  const owned = c.rules.filter(rule => rule.includes(MINI_CHROME_PROCESS_PATTERN));
  if (owned.length) {
    assert.deepEqual(owned, rules, 'MINI_CHROME_RULES_CHANGED');
    assert.deepEqual(c.rules.slice(boundary + 1, boundary + 3), rules, 'MINI_CHROME_RULE_ORDER');
  } else c.rules.splice(boundary + 1, 0, ...rules);
  return c;
}
export function withoutMiniChromeVietnam(input) {
  const owned = input.rules.filter(rule => rule.includes(MINI_CHROME_PROCESS_PATTERN));
  if (!owned.length) return structuredClone(input);
  // Require the exact owned block in its approved position before removing it.
  // Preserve every website rule, management exception and other app policy.
  assert.deepEqual(withMiniChromeVietnam(input), input, 'MINI_CHROME_BLOCK_CHANGED');
  const c = structuredClone(input), rules = miniChromeRules();
  c.rules = c.rules.filter(rule => !rules.includes(rule));
  return c;
}

export function makeMiniSplitConfig(base, { home, controllerSecret, gatePort = 43127 }) {
  assert.equal(base.mode, 'rule'); assert.match(home, /^\/Users\/[a-zA-Z0-9_-]+$/);
  assert.match(controllerSecret, /^[a-f0-9]{48}$/);
  assert.ok(base['proxy-providers']?.bygcloud && base['proxy-providers']?.nexitally);
  const rename = s => s.replaceAll('🗼 Claude 东京专线（受控入口）', VN_GATE)
    .replaceAll('Claude · 东京静态住宅', VN_PUBLIC_GROUP);
  const c = structuredClone(base);
  delete c['external-controller-unix']; delete c['external-controller-cors']; delete c['clash-for-android'];
  c['mixed-port'] = 7897; c['external-controller'] = '127.0.0.1:9097'; c.secret = controllerSecret;
  c['bind-address'] = '127.0.0.1'; c['allow-lan'] = false; c['find-process-mode'] = 'always';
  c.ipv6 = true; c['log-level'] = 'info';
  c.profile = { 'store-selected': false, 'store-fake-ip': false };
  // Tailscale may retain the system resolver. A TUN connection can therefore
  // arrive as a real IP without a fake-IP lookup. Recover the TLS/HTTP host for
  // routing so Claude/OpenAI do not silently fall through to the HK default.
  c.sniffer = { enable: true, 'force-dns-mapping': true, 'parse-pure-ip': true,
    'override-destination': true,
    sniff: { HTTP: { ports: [80, '8080-8880'] }, TLS: { ports: [443, 8443] },
      QUIC: { ports: [443, 8443] } },
    'skip-domain': ['+.local', '+.ts.net'] };
  c.dns = { ...c.dns, listen: '127.0.0.1:1053' };
  c.dns['fake-ip-filter'] = [...new Set([...(c.dns['fake-ip-filter'] || []), '+.ts.net'])];
  // The explicit Claude proxy forwards names to the Vietnam core, whose DoH
  // is carried through the residence. Also pin system lookups of first-party
  // Claude names to that lane; bootstrap of airport servers stays separate.
  c.dns['nameserver-policy'] = { ...c.dns['nameserver-policy'],
    '+.ts.net': ['100.100.100.100'],
    '+.anthropic.com': [`https://1.1.1.1/dns-query#${VN_PUBLIC_GROUP}`],
    '+.claude.ai': [`https://1.1.1.1/dns-query#${VN_PUBLIC_GROUP}`],
    '+.claude.com': [`https://1.1.1.1/dns-query#${VN_PUBLIC_GROUP}`],
    '+.claudeusercontent.com': [`https://1.1.1.1/dns-query#${VN_PUBLIC_GROUP}`] };
  c.proxies = c.proxies.filter(p => p.name === 'US-RESIDENTIAL');
  assert.equal(c.proxies.length, 1, 'MINI_US_RESIDENCE_MISSING');
  c.proxies.push({ name: VN_GATE, type: 'http', server: '127.0.0.1', port: gatePort });
  c['proxy-providers'] = Object.fromEntries(['bygcloud', 'nexitally'].map(lane => {
    const provider = structuredClone(base['proxy-providers'][lane]);
    provider.path = `./proxy_providers/mini-${lane}.yaml`;
    if (provider.url) assert.equal(new URL(provider.url).protocol, 'https:');
    return [lane, provider];
  }));
  c['proxy-groups'] = c['proxy-groups'].filter(g => !g.name.includes('双机场日本')).map(g => {
    g.name = rename(g.name);
    if (g.proxies) g.proxies = g.proxies.map(rename);
    return g;
  });
  assert.deepEqual(c['proxy-groups'].find(g => g.name === VN_PUBLIC_GROUP)?.proxies, [VN_GATE]);
  c.tun = { enable: true, stack: 'mixed', 'auto-route': true, 'auto-detect-interface': true,
    'strict-route': true, 'dns-hijack': ['any:53', 'tcp://any:53'],
    'route-exclude-address': MANAGEMENT_CIDRS.filter(n => !n.startsWith('127.') && n !== '::1/128') };
  const gatewayBinary = `${home}/Library/Application Support/ClaudeVietnam/bin/mihomo`;
  const management = [
    'DOMAIN-SUFFIX,localhost,DIRECT', 'DOMAIN-SUFFIX,local,DIRECT', 'DOMAIN-SUFFIX,ts.net,DIRECT',
    ...MANAGEMENT_CIDRS.map(cidr => `${cidr.includes(':') ? 'IP-CIDR6' : 'IP-CIDR'},${cidr},DIRECT,no-resolve`),
    `PROCESS-PATH,${gatewayBinary},DIRECT`,
    'PROCESS-PATH-REGEX,^/Library/SystemExtensions/[A-Fa-f0-9-]+/io[.]tailscale[.]ipn[.]macsys[.]network-extension[.]systemextension/Contents/MacOS/io[.]tailscale[.]ipn[.]macsys[.]network-extension$,DIRECT',
    'PROCESS-PATH-REGEX,^/Applications/Tailscale[.]app/Contents/MacOS/Tailscale$,DIRECT',
    // Private/Tailscale IPv6 was handled above. Public IPv6 is not an untested fallback.
    'IP-CIDR6,::/0,REJECT,no-resolve'
  ];
  c.rules = [...management, ...base.rules.map(rename)];
  assert.equal(c.rules.at(-1), 'MATCH,🌐 日常上网');
  assert.ok(!JSON.stringify(c).includes('tokyo-status-readonly'));
  // Ordinary Chrome follows the same website split as other normal clients.
  // The dedicated Claude browser keeps its explicit Vietnam proxy.
  return c;
}
