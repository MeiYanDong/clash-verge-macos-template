import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
import {classifyMiniClash,projectMiniStatus,rulesHash} from '../src/mini-vietnam-status-input.mjs';

test('mini green prerequisites reject route changes, disabled TUN and missing process attribution',()=>{
  const config={mode:'rule',tun:{enable:true},sniffing:true,'find-process-mode':'always'};
  const rules=[{type:'AND',payload:'chrome',proxy:'Claude · 越南静态住宅'}];
  const name='Claude 越南专线（受控入口）',group={type:'Selector',now:name,all:[name]},gate={type:'Http'};
  const classify=(c=config,r=rules,g=group)=>classifyMiniClash(c,r,g,gate,rulesHash(rules));
  assert.equal(classify(),'VERIFIED');
  assert.equal(classify({...config,tun:{enable:false}}),'MODE_MISMATCH');
  assert.equal(classify({...config,'find-process-mode':'off'}),'ROUTING_CHANGED');
  assert.equal(classify({...config,sniffing:false}),'ROUTING_CHANGED');
  assert.equal(classify(config,[{...rules[0],proxy:'DIRECT'}]),'ROUTING_CHANGED');
  assert.equal(classify(config,rules,{...group,all:[name,'DIRECT']}),'ROUTING_CHANGED');
  assert.equal(classify(null),'UNKNOWN');
});
test('mini indicator uses the current lane, rejects stale readiness and never exports private fields',()=>{
  const now=Date.now(),gate={ok:true,uid:process.getuid(),coreRunning:true,selectedLane:'bygcloud',mainCheckedAt:now,
    mainState:'VERIFIED',blocked:false,latch:{state:'READY',lastTrip:{reason:'MANUAL_LOCK'}},
    password:['DO','NOT','EXPORT'].join('_'),probes:[{lane:'bygcloud',at:'first',outcome:'VERIFIED',secret:'DO_NOT_EXPORT'},
      {lane:'nexitally',at:'later',outcome:'UNAVAILABLE'}]};
  const p=projectMiniStatus(gate,'VERIFIED',now);
  assert.equal(p.clashCheck,'VERIFIED');assert.equal(p.probes[0].at,'first');assert.equal(p.recoveryHint,'');
  assert.ok(!JSON.stringify(p).includes('DO_NOT_EXPORT'));
  for(const age of [-1,15001])assert.equal(projectMiniStatus({...gate,mainCheckedAt:now-age},'VERIFIED',now).clashCheck,'UNKNOWN');
  assert.equal(projectMiniStatus({...gate,blocked:true},'VERIFIED',now),null);
  assert.equal(projectMiniStatus({...gate,uid:process.getuid()+1},'VERIFIED',now),null);
  const locked={...gate,latch:{state:'LOCKED',lastTrip:{reason:'MANUAL_LOCK'}}};
  assert.equal(projectMiniStatus(locked,'VERIFIED',now).recoveryHint,'MANUAL_LOCK');
  locked.latch.recovery={retryAllowed:true};assert.equal(projectMiniStatus(locked,'VERIFIED',now).recoveryHint,'AUTO_RETRY');
});
test('Vietnam native variant retains the existing expiry and sleep safety checks',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mini-indicator-test-'));fs.chmodSync(dir,0o700);
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const binary=path.join(dir,'indicator');
  const build=spawnSync('xcrun',['clang','-DSTATUS_VIETNAM=1','-fobjc-arc','-Wall','-Werror','-framework','Cocoa',
    new URL('../src/vietnam-status-view.m',import.meta.url).pathname,'-o',binary],{encoding:'utf8',timeout:60000});
  assert.equal(build.status,0,build.stderr);
  const result=spawnSync(binary,['--self-test'],{encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/STATUS_VIEW_SELF_TESTS_PASSED 26/);
});
