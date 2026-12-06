import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {renderMini} from '../src/share-config.mjs';
import {renderStage,prepareStage,validatePackage,installStage} from '../scripts/toolkit.mjs';
import {projectMiniStatus} from '../src/mini-vietnam-status-input.mjs';
import {makeVietnamCore} from '../src/mini-vietnam-config.mjs';
import {run} from '../../src/common.mjs';
const fixture=()=>JSON.parse(fs.readFileSync(new URL('../examples/config.example.json',import.meta.url)));
function temporary(t){const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'mini-share-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('shared mini example has website split, private gateway and no personal server rules',()=>{
  const {main,settings}=renderMini(fixture(),{demo:true,home:'/Users/template',uid:731});
  assert.equal(main.rules.length,152);assert.equal(settings.uid,731);
  assert.ok(main.rules.includes('DOMAIN-SUFFIX,chatgpt.com,ChatGPT · 美国静态住宅'));
  assert.ok(main.rules.includes('DOMAIN-SUFFIX,anthropic.com,Claude · 越南静态住宅'));
  assert.ok(!main.rules.some(r=>r.includes('Google Chrome')));
  assert.ok(main.rules.includes('PROCESS-PATH,/Users/template/Library/Application Support/ClaudeVietnam/bin/mihomo,DIRECT'));
  assert.ok(!main.rules.some(r=>r.includes('__HOME_')||r.includes('/32,')));
  assert.equal(main['proxy-providers'].bygcloud.type,'inline');
  assert.deepEqual(main['proxy-groups'].find(g=>g.name==='Claude · 越南静态住宅').proxies,['Claude 越南专线（受控入口）']);
});
test('sharing generation rejects examples in real mode and empty or diverted transits',()=>{
  assert.throws(()=>renderMini(fixture()),/EXAMPLE_REQUIRES_DEMO/);
  for(const change of [c=>c.providers.bygcloud.nodes=[],
    c=>c.providers.bygcloud.nodes[0]['dialer-proxy']='DIRECT',
    c=>c.residential.vietnam.expectedIp='bad',c=>c.providers.nexitally.nodes[0].name='wrong-region']){
    const c=fixture();change(c);assert.throws(()=>renderMini(c,{demo:true,home:'/Users/template'}));
  }
  const c=fixture();c.demo=false;assert.throws(()=>renderMini(c,{home:'/Users/template'}),/EXAMPLE_NODE/);
});
test('renderer writes private, non-overwriting stage and only touches chosen output',t=>{
  const dir=temporary(t),out=path.join(dir,'stage');
  const sentinel=path.join(dir,'sentinel');fs.writeFileSync(sentinel,'unchanged');
  renderStage(fixture(),out,{demo:true,home:'/Users/template',uid:731});
  for(const f of ['main.private.yaml','runtime/private/settings.private.json','target.json'])assert.equal(fs.statSync(path.join(out,f)).mode&0o077,0);
  assert.equal(fs.readFileSync(sentinel,'utf8'),'unchanged');
  assert.throws(()=>renderStage(fixture(),out,{demo:true,home:'/Users/template',uid:731}),/OUTPUT_ALREADY_EXISTS/);
});
test('status identity is parameterized and wrong user cannot yield a green input',()=>{
  const now=Date.now(),s={ok:true,uid:731,coreRunning:true,mainCheckedAt:now,mainState:'VERIFIED',blocked:false,selectedLane:'bygcloud',latch:{state:'READY'}};
  assert.ok(projectMiniStatus(s,'VERIFIED',now,731));
  assert.equal(projectMiniStatus(s,'VERIFIED',now,732),null);
});
test('full private demo package compiles offline, verifies hashes and cannot install',{
  skip:!process.env.MINI_NODE_BINARY||!process.env.MIHOMO_BINARY||!process.env.MINI_GEO_DIRECTORY
},async t=>{
  const out=path.join(temporary(t),'package');
  const result=await prepareStage(fixture(),out,{demo:true,nodeBinary:process.env.MINI_NODE_BINARY,
    mihomo:process.env.MIHOMO_BINARY,geo:process.env.MINI_GEO_DIRECTORY});
  assert.equal(result.ruleCount,152);assert.equal(result.installed,false);
  assert.equal(validatePackage(out).demo,true);
  assert.equal((await installStage(out)).plan,true);
  await assert.rejects(()=>installStage(out,{apply:true}),/DEMO_INSTALL_FORBIDDEN/);
  fs.appendFileSync(path.join(out,'main.private.yaml'),' ');
  assert.throws(()=>validatePackage(out),/PACKAGE_CHANGED/);
});
test('Mihomo accepts both real-shaped example configs without starting TUN',{
  skip:!process.env.MIHOMO_BINARY||!process.env.MINI_GEO_DIRECTORY
},t=>{
  const dir=temporary(t),{main,settings}=renderMini(fixture(),{demo:true});
  for(const name of ['geoip.dat','geosite.dat','Country.mmdb','ASN.mmdb']){
    const f=path.join(process.env.MINI_GEO_DIRECTORY,name);if(fs.existsSync(f))fs.copyFileSync(f,path.join(dir,name));
  }
  const core=makeVietnamCore({...settings,interfaceName:'en0',token:'a'.repeat(48)});
  for(const [name,config] of Object.entries({main,core})){
    const f=path.join(dir,name+'.json');fs.writeFileSync(f,JSON.stringify(config),{mode:0o600});
    run(process.env.MIHOMO_BINARY,['-t','-d',dir,'-f',f]);
  }
});
