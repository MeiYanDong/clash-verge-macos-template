import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeVietnamCore, VIETNAM_PROFILE, vnResidenceName, VN_GROUP, makeMiniSplitConfig, VN_PUBLIC_GROUP, VN_GATE,
  MINI_CHROME_PROCESS_PATTERN, miniChromeRules, withMiniChromeVietnam, withoutMiniChromeVietnam } from '../src/mini-vietnam-config.mjs';
import { inspectExit, TokyoPracticalRuntime } from '../src/tokyo-practical-runtime.mjs';
import { clientEnvironment, localDestination } from '../src/mini-vietnam-clients.mjs';
const fixture = () => ({ uid: process.getuid(),
  ports: { gate: 43127, upstream: 43128, controller: 43129, bygcloud: 43130, nexitally: 43131 },
  intake: { protocol: 'socks5', server: 'vn.example', port: 1080,
    authentication: { method: 'username-password', username: 'test', password: 'test' },
    expectedExit: { country: 'VN', ipv4: '192.0.2.20' } },
  transits: {
    bygcloud: [{ name: '🇭🇰 V香港 01', type: 'vless', server: 'bg.example', port: 443, uuid: 'fixture' }],
    nexitally: [{ name: '🇭🇰 Hong Kong 01', type: 'anytls', server: 'nx.example', port: 443, password: 'fixture' }]
  } });
const config = s => makeVietnamCore({ ...s, interfaceName: 'en0', token: 'a'.repeat(48) });
test('client environments keep Codex on the main US-routed proxy', () => {
  const root='/Users/template/Library/Application Support/ClaudeVietnam';
  const claude=clientEnvironment(root,{PATH:'/usr/bin:/bin'});
  const codex=clientEnvironment(root,claude,true);
  assert.equal(claude.HTTPS_PROXY,'http://127.0.0.1:43127');
  assert.equal(codex.HTTPS_PROXY,'http://127.0.0.1:7897');
  assert.ok(!codex.PATH.includes(root));assert.equal(codex.GIT_SSH_COMMAND,undefined);
  for(const host of ['192.168.1.2','100.100.4.1','peer.tail.example.ts.net','mini.local','fd7a:115c:a1e0::1'])assert.equal(localDestination(host),true);
  for(const host of ['1.1.1.1','100.128.1.1','100.63.1.1','203.0.113.1','example.com'])assert.equal(localDestination(host),false);
});
test('both Hong Kong lanes terminate at one Vietnam residence, never a bare airport', () => {
  const c = config(fixture()), exits = c.proxies.filter(p => p.type === 'socks5');
  assert.equal(exits.length, 2);
  for (const key of ['server','port','username','password']) assert.equal(exits[0][key], exits[1][key]);
  assert.notEqual(exits[0]['dialer-proxy'], exits[1]['dialer-proxy']);
  assert.deepEqual(c['proxy-groups'].find(g => g.name === VN_GROUP).proxies, ['bygcloud','nexitally'].map(vnResidenceName));
  assert.deepEqual(c.rules, ['NETWORK,udp,REJECT', `MATCH,${VN_GROUP}`]);
  assert.equal(c.tun.enable, false); assert.equal(c['bind-address'], '127.0.0.1');
});
test('reject empty, wrong-region, wrong-country and inherited routing inputs', () => {
  for(const change of [s=>s.transits.bygcloud=[],s=>s.transits.nexitally[0].name='🇯🇵 Japan 01',
    s=>s.intake.expectedExit.country='JP',s=>s.transits.bygcloud[0]['dialer-proxy']='DIRECT']) {
    const s=fixture(); change(s); assert.throws(()=>config(s));
  }
});
test('country verifier keeps Tokyo default and verifies Vietnam only when explicit', () => {
  const r={code:0,status:200,body:'ip=192.0.2.20\nloc=VN'};
  assert.equal(inspectExit(r,'192.0.2.20',true),'EXIT_MISMATCH');
  assert.equal(inspectExit(r,'192.0.2.20',true,'VN'),'VERIFIED');
  assert.equal(inspectExit(r,'192.0.2.21',true,'VN'),'EXIT_MISMATCH');
});
test('reused runtime probes Vietnam and selects only the Vietnam selector', async t => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'mini-vn-test-'));fs.chmodSync(directory,0o700);
  t.after(()=>fs.rmSync(directory,{recursive:true}));
  const r=new TokyoPracticalRuntime({settings:fixture(),directory,binary:'/bin/false',chainProfile:VIETNAM_PROFILE,
    request:async ({url})=>({code:0,status:200,body:url.includes('trace')?'ip=192.0.2.20\nloc=VN':'192.0.2.20'})});
  r.child={exitCode:null,signalCode:null};let selected;const calls=[];
  r.api=async(route,options={})=>{calls.push(route);if(options.method==='PUT')selected=JSON.parse(options.body).name;return{now:selected};};
  assert.equal(await r.checkExit(new AbortController().signal),true);
  assert.equal(selected,vnResidenceName('bygcloud'));assert.ok(calls.every(p=>p===`/proxies/${VN_GROUP}`));
});
test('mini policy preserves US routes and isolates management and public IPv6', () => {
  const base={mode:'rule',proxies:[{name:'US-RESIDENTIAL',type:'socks5',server:'us.example',port:1080}],
    'proxy-providers':{bygcloud:{url:'https://bg.example/sub'},nexitally:{url:'https://nx.example/sub'},'tokyo-status-readonly':{}},
    'proxy-groups':[{name:'Claude · 东京静态住宅',type:'select',proxies:['🗼 Claude 东京专线（受控入口）']},
      {name:'🇯🇵 双机场日本（只读状态·勿测速）',type:'load-balance'}],
    rules:['DOMAIN-SUFFIX,anthropic.com,Claude · 东京静态住宅','DOMAIN-SUFFIX,chatgpt.com,ChatGPT · 美国静态住宅','MATCH,🌐 日常上网']};
  const before=structuredClone(base),split=makeMiniSplitConfig(base,{home:'/Users/template',controllerSecret:'b'.repeat(48)});
  assert.ok(!split.rules.some(r=>r.includes(MINI_CHROME_PROCESS_PATTERN)));
  const c=withMiniChromeVietnam(split);
  assert.deepEqual(withoutMiniChromeVietnam(c),split);
  assert.deepEqual(withoutMiniChromeVietnam(split),split);
  assert.deepEqual(base,before);assert.ok(c.rules.includes(`DOMAIN-SUFFIX,anthropic.com,${VN_PUBLIC_GROUP}`));
  assert.ok(c.rules.includes('DOMAIN-SUFFIX,chatgpt.com,ChatGPT · 美国静态住宅'));
  assert.deepEqual(c['proxy-groups'].find(g=>g.name===VN_PUBLIC_GROUP).proxies,[VN_GATE]);
  assert.ok(c.tun['route-exclude-address'].includes('100.64.0.0/10'));
  assert.ok(c.dns['fake-ip-filter'].includes('+.ts.net'));
  assert.equal(c.sniffer.enable, true);
  assert.equal(c.sniffer['parse-pure-ip'], true);
  assert.equal(c.sniffer['override-destination'], true);
  assert.deepEqual(c.dns['nameserver-policy']['+.ts.net'], ['100.100.100.100']);
  assert.ok(c.rules.indexOf('DOMAIN-SUFFIX,ts.net,DIRECT') < c.rules.indexOf('MATCH,🌐 日常上网'));
  assert.ok(c.rules.indexOf('IP-CIDR6,::/0,REJECT,no-resolve') < c.rules.indexOf('MATCH,🌐 日常上网'));
  assert.equal(JSON.stringify(c).includes('tokyo-status-readonly'),false);
  const chromeIndex=c.rules.indexOf(miniChromeRules()[0]);
  assert.ok(chromeIndex > c.rules.indexOf('IP-CIDR6,::/0,REJECT,no-resolve'));
  assert.ok(chromeIndex < c.rules.indexOf('DOMAIN-SUFFIX,chatgpt.com,ChatGPT · 美国静态住宅'));
  assert.deepEqual(withMiniChromeVietnam(c),c);
  const without=structuredClone(c);without.rules=without.rules.filter(r=>!miniChromeRules().includes(r));
  assert.deepEqual(withMiniChromeVietnam(without),c);
  const reordered=structuredClone(c);reordered.rules.push(reordered.rules.splice(chromeIndex,1)[0]);
  assert.throws(()=>withMiniChromeVietnam(reordered),/MINI_CHROME_RULE/);
  assert.throws(()=>withoutMiniChromeVietnam(reordered),/MINI_CHROME_RULE/);
  const missingManagement=structuredClone(c);missingManagement.rules=missingManagement.rules.filter(r=>r!=='DOMAIN-SUFFIX,ts.net,DIRECT');
  assert.throws(()=>withMiniChromeVietnam(missingManagement),/MINI_MANAGEMENT_ORDER/);
});
test('mini Chrome ownership includes app helpers but not other apps or paths escaping its bundle',()=>{
  const match=p=>new RegExp(MINI_CHROME_PROCESS_PATTERN).test(p);
  for(const p of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/143.0.1/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper']) assert.equal(match(p),true);
  for(const p of ['/Applications/Codex.app/Contents/MacOS/Codex','/Applications/Claude.app/Contents/MacOS/Claude',
    '/Applications/Google Chrome.app.fake/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome.app/Contents/../../Codex.app/Contents/MacOS/Codex']) assert.equal(match(p),false);
});
