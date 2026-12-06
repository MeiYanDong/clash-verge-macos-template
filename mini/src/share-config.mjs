// Public mini adapter. It builds from reviewed policy, never a live profile.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {isIP} from 'node:net';
import {makeMiniSplitConfig,makeVietnamCore,hongKongNodes} from './mini-vietnam-config.mjs';

const policy=JSON.parse(fs.readFileSync(new URL('./policy.json',import.meta.url)));
export const PORTS=Object.freeze({gate:43127,upstream:43128,controller:43129,bygcloud:43130,nexitally:43131});
export const lanes=['bygcloud','nexitally'];
const health={enable:true,url:'https://www.gstatic.com/generate_204',interval:60,timeout:5000,lazy:false,'expected-status':204};
const regexEscape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function nodeOK(n,lane,demo){
  assert.ok(n&&typeof n.name==='string'&&n.name.length<160,'NODE_NAME');
  assert.equal(n.type,lane==='bygcloud'?'vless':'anytls','NODE_TYPE');
  assert.ok(typeof n.server==='string'&&/^[a-zA-Z0-9.-]+$/.test(n.server),'NODE_SERVER');
  assert.ok(Number.isInteger(n.port)&&n.port>0&&n.port<65536,'NODE_PORT');
  assert.ok(lane==='bygcloud'?n.uuid:n.password,'NODE_AUTH');
  assert.ok(!['dialer-proxy','interface-name','routing-mark'].some(k=>k in n),'INHERITED_ROUTE');
  if(!demo) assert.ok(!n.server.endsWith('.invalid')&&n.password!=='EXAMPLE_ONLY'&&n.uuid!=='00000000-0000-4000-8000-000000000001','EXAMPLE_NODE');
}
export function renderMini(input,{demo=false,home=os.homedir(),uid=process.getuid()}={}){
  assert.equal(input.version,1,'INPUT_VERSION');
  assert.equal(typeof input.demo,'boolean','DEMO_REQUIRED');
  assert.ok(demo||!input.demo,'EXAMPLE_REQUIRES_DEMO');
  assert.ok(Number.isInteger(uid)&&uid>0,'NON_ROOT_USER_REQUIRED');
  assert.match(home,/^\/Users\/[a-zA-Z0-9_-]+$/,'HOME_PATH');
  const providers={},transits={};
  for(const [i,lane] of lanes.entries()){
    const p=input.providers?.[lane];
    assert.ok(p&&Array.isArray(p.nodes)&&p.nodes.length,'PROVIDER_NODES_REQUIRED');
    p.nodes.forEach(n=>nodeOK(n,lane,demo));
    assert.equal(new Set(p.nodes.map(n=>n.name)).size,p.nodes.length,'DUPLICATE_NODE');
    transits[lane]=hongKongNodes(p.nodes,lane);
    assert.ok(transits[lane].length,'HK_POOL_EMPTY');
    assert.ok(p.nodes.some(n=>/^🇺🇸 (?:V美国|USA|United States|美国)(?: |$)/.test(n.name)),'US_POOL_EMPTY');
    if(p.subscriptionUrl){
      const u=new URL(p.subscriptionUrl);
      assert.ok(u.protocol==='https:'&&!u.username&&!u.password&&!u.hash,'SUBSCRIPTION_URL');
    }
    providers[lane]={type:p.subscriptionUrl?'http':'inline',
      ...(p.subscriptionUrl?{url:p.subscriptionUrl,interval:3600,proxy:'DIRECT','size-limit':8388608}:{}),
      payload:structuredClone(p.nodes),filter:'^🇺🇸 |^🇭🇰 ',
      override:{'additional-prefix':i===0?'[BG] ':'[NX] '},'health-check':{...health}};
  }
  for(const region of ['us','vietnam']){
    const r=input.residential?.[region];
    assert.ok(r&&typeof r.server==='string'&&/^[a-zA-Z0-9.-]+$/.test(r.server),'RESIDENCE_SERVER');
    assert.ok(Number.isInteger(r.port)&&r.port>0&&r.port<65536&&r.username&&r.password,'RESIDENCE_AUTH');
    assert.equal(isIP(r.expectedIp),4,'EXPECTED_EXIT_REQUIRED');
    if(!demo)assert.ok(!r.server.endsWith('.invalid')&&!/^(192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(r.expectedIp)&&r.password!=='EXAMPLE_ONLY','EXAMPLE_RESIDENCE');
  }
  const vn=input.residential.vietnam,us=input.residential.us;
  const settings={uid,ports:{...PORTS},intake:{protocol:'socks5',server:vn.server,port:vn.port,
    authentication:{method:'username-password',username:vn.username,password:vn.password},
    expectedExit:{country:'VN',ipv4:vn.expectedIp}},transits};
  makeVietnamCore({...settings,interfaceName:'en0',token:'a'.repeat(48)});
  const base={mode:'rule','tcp-concurrent':true,'unified-delay':true,'geodata-mode':true,
    'geo-auto-update':false,'rule-providers':{},
    dns:{enable:true,ipv6:false,'enhanced-mode':'fake-ip','fake-ip-range':'198.18.0.1/16',
      'default-nameserver':['223.5.5.5','223.6.6.6'],
      'proxy-server-nameserver':['https://223.5.5.5/dns-query'],
      nameserver:['https://1.1.1.1/dns-query'],'fake-ip-filter':['*.local','localhost']},
    proxies:[{name:'US-RESIDENTIAL',type:'socks5',server:us.server,port:us.port,
      username:us.username,password:us.password,udp:false,'dialer-proxy':'✈️ 美国中转'}],
    'proxy-providers':providers,'proxy-groups':structuredClone(policy.groups),
    rules:policy.rules.map(r=>r.replaceAll('__HOME_REGEX__',regexEscape(home)))};
  const main=makeMiniSplitConfig(base,{home,controllerSecret:crypto.randomBytes(24).toString('hex')});
  return {main,settings};
}
