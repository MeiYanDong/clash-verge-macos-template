// Claude Desktop's external traffic has one owner-based route, independent of
// vendor/domain lists. This is a Clash rule, NOT an OS-wide kill switch.
// Standalone CLI, child shells/tools and unidentified processes are not claimed
// to be covered by this policy; their existing protections remain unchanged.
import assert from 'node:assert/strict';
import { BlockList, isIP } from 'node:net';

export const DESKTOP_GATE = '🗼 Claude 东京专线（受控入口）';
export const DESKTOP_GROUP = 'Claude · 东京静态住宅';
// A canonical path component, excluding literal . and .. components. Do not
// broaden this to a process name, arbitrary installation, or the entire home.
const segment = '([^. /][^/]*| [^/]*|[.][^./][^/]*|[.][.][^/]+)';
export const DESKTOP_PROCESS_PATTERN = `^/Applications/Claude[.]app/Contents/${segment}(/${segment})*$`;
export const LOCAL_SUFFIXES = Object.freeze(['localhost', 'local']);
export const LOCAL_CIDRS = Object.freeze([
  '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16',
  '169.254.0.0/16', '::1/128', 'fc00::/7', 'fe80::/10'
]);
const localIPs = new BlockList();
for (const cidr of LOCAL_CIDRS) {
  const [ip, prefix] = cidr.split('/');
  localIPs.addSubnet(ip, Number(prefix), isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}
const cleanHost = value => String(value || '').toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
export function isDesktopProcess(processPath) {
  return typeof processPath === 'string' && new RegExp(DESKTOP_PROCESS_PATTERN).test(processPath);
}
export function isLocalDestination({ host, destinationIP } = {}) {
  const name = cleanHost(host);
  if (LOCAL_SUFFIXES.some(suffix => name === suffix || name.endsWith('.' + suffix))) return true;
  return [name, cleanHost(destinationIP)].some(ip => {
    const version = isIP(ip);
    return version !== 0 && localIPs.check(ip, version === 6 ? 'ipv6' : 'ipv4');
  });
}
// Explicit test oracle, not a claim that an unidentified live process is known.
export function desktopDecision(metadata = {}) {
  if (!isDesktopProcess(metadata.processPath) || isLocalDestination(metadata)) return null;
  if (metadata.network === 'udp') return 'REJECT';
  return metadata.network === 'tcp' ? DESKTOP_GROUP : null;
}
export function desktopRules() {
  const local = [
    ...LOCAL_SUFFIXES.map(host => `(DOMAIN-SUFFIX,${host})`),
    ...LOCAL_CIDRS.map(cidr => `(${cidr.includes(':') ? 'IP-CIDR6' : 'IP-CIDR'},${cidr},no-resolve)`)
  ];
  const conditions = `(PROCESS-PATH-REGEX,${DESKTOP_PROCESS_PATTERN}),(NOT,((OR,(${local.join(',')}))))`;
  return ['udp', 'tcp'].map(network =>
    `AND,(${conditions},(NETWORK,${network})),${network === 'udp' ? 'REJECT' : DESKTOP_GROUP}`);
}
function assertInput(config) {
  assert.ok(config && Array.isArray(config.rules) && Array.isArray(config.proxies) &&
    Array.isArray(config['proxy-groups']), 'DESKTOP_EGRESS_INPUT');
  assert.equal(String(config.mode).toLowerCase(), 'rule', 'DESKTOP_EGRESS_RULE_MODE');
  // Mihomo defaults to strict. Verge currently omits this key in both source
  // and rendered YAML; staging also checks the effective running value.
  assert.ok(config['find-process-mode'] === undefined ||
    ['strict', 'always'].includes(config['find-process-mode']), 'DESKTOP_EGRESS_PROCESS_LOOKUP');
  assert.deepEqual(config.proxies.filter(p => p.name === DESKTOP_GATE),
    [{ name: DESKTOP_GATE, type: 'http', server: '127.0.0.1', port: 43127 }], 'DESKTOP_EGRESS_GATE_CHANGED');
  const groups = config['proxy-groups'].filter(g => g.name === DESKTOP_GROUP);
  assert.equal(groups.length, 1, 'DESKTOP_EGRESS_GROUP');
  assert.equal(groups[0].type, 'select', 'DESKTOP_EGRESS_GROUP');
  assert.deepEqual(groups[0].proxies, [DESKTOP_GATE], 'DESKTOP_EGRESS_FALLBACK_FORBIDDEN');
  assert.ok(!groups[0].use?.length && !groups[0].filter, 'DESKTOP_EGRESS_PROVIDER_FORBIDDEN');
  assert.equal(groups[0]['empty-fallback'], 'REJECT', 'DESKTOP_EGRESS_FALLBACK_FORBIDDEN');
}
export function withDesktopEgress(input) {
  assertInput(input);
  const c = structuredClone(input), prefix = desktopRules();
  const owned = c.rules.filter(rule => String(rule).includes(DESKTOP_PROCESS_PATTERN));
  if (owned.length) {
    assert.deepEqual(c.rules.slice(0, 2), prefix, 'DESKTOP_EGRESS_PREFIX_CHANGED');
    assert.deepEqual(owned, prefix, 'DESKTOP_EGRESS_DUPLICATE');
    return c;
  }
  c.rules.unshift(...prefix);
  return c;
}
export function withoutDesktopEgress(input) {
  assertInput(input);
  const c = structuredClone(input);
  assert.deepEqual(c.rules.slice(0, 2), desktopRules(), 'DESKTOP_EGRESS_PREFIX_CHANGED');
  c.rules.splice(0, 2);
  assert.ok(!c.rules.some(rule => String(rule).includes(DESKTOP_PROCESS_PATTERN)), 'DESKTOP_EGRESS_DUPLICATE');
  return c;
}
export function verifyDesktopDelta(before, after) {
  assert.deepEqual(after, withDesktopEgress(before), 'DESKTOP_EGRESS_UNRELATED_CHANGE');
  assert.deepEqual(withoutDesktopEgress(after), before, 'DESKTOP_EGRESS_UNRELATED_CHANGE');
  return true;
}
