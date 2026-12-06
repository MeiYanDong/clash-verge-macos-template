import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {ROOT,readPrivate,noLinks,writeNew,createPrivateDirectory,walk,hash,json,run,xml,quote,requireThat as ok} from '../../src/common.mjs';
import {checkPortableBinary} from '../../src/binaries.mjs';
import {renderMini} from '../src/share-config.mjs';
import {checkFreePorts} from '../src/tokyo-practical-runtime.mjs';
import {PORTS} from '../src/share-config.mjs';

const SOURCE=path.join(ROOT,'mini');
const MODULES=['mini-vietnam-config.mjs','mini-vietnam-clients.mjs','mini-vietnam-status-input.mjs',
  'tokyo-practical-runtime.mjs','tokyo-practical-config.mjs','tokyo-egress-latch.mjs',
  'claude-japan-chain.mjs','tokyo-transit-refresh.mjs','claude-desktop-egress.mjs','claude-tool-network.mjs'];
export const paths=(home=os.homedir())=>({root:path.join(home,'Library/Application Support/ClaudeVietnam'),
  app:path.join(home,'Applications/Claude 越南状态.app'),
  helpers:path.join(home,'Documents/网络配置/Mac-mini-越南分流'),
  agents:path.join(home,'Library/LaunchAgents')});
const agent=(label,args,extra='')=>`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${xml(label)}</string>
<key>ProgramArguments</key><array>${args.map(s=>'<string>'+xml(s)+'</string>').join('')}</array>
<key>RunAtLoad</key><true/>${extra}</dict></plist>\n`;

export function renderStage(input,out,{demo=false,home=os.homedir(),uid=process.getuid()}={}){
  const rendered=renderMini(input,{demo,home,uid});
  createPrivateDirectory(out);
  writeNew(path.join(out,'main.private.yaml'),json(rendered.main));
  writeNew(path.join(out,'runtime/private/settings.private.json'),json(rendered.settings));
  writeNew(path.join(out,'target.json'),json({format:'mini-vietnam-share-v1',demo:demo||input.demo,home,uid}));
  return rendered;
}

// Compile only rule semantics in an isolated core: no TUN, DNS, subscriptions,
// or usable outbound proxies. The result binds the exact ordered candidate.
export async function compileContract(main,out,mihomo,geo,uid){
  const dir=path.join(out,'contract-build');createPrivateDirectory(dir);
  let child;
  try{
    for(const name of ['geoip.dat','geosite.dat','Country.mmdb','ASN.mmdb']){
      const source=path.join(geo,name);if(fs.existsSync(source))fs.copyFileSync(source,path.join(dir,name));
    }
    const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));
    const port=socket.address().port;await new Promise(r=>socket.close(r));
    const c=structuredClone(main);c.tun={enable:false};c.dns={enable:false};c['mixed-port']=0;
    c['external-controller']='127.0.0.1:'+port;c['log-level']='silent';
    c.proxies=c.proxies.map(p=>({name:p.name,type:'reject'}));
    for(const [name,p] of Object.entries(c['proxy-providers'])){
      c['proxy-providers'][name]={type:'inline',payload:p.payload.map(n=>({name:n.name,type:'reject'})),
        override:p.override,filter:p.filter};
    }
    for(const g of c['proxy-groups']){g.interval=0;g.lazy=true;}
    writeNew(path.join(dir,'config.json'),json(c));
    child=spawn(mihomo,['-d',dir,'-f',path.join(dir,'config.json')],{stdio:'ignore'});
    let startupError=false;child.once('error',()=>{startupError=true;});
    for(let i=0;i<80;i++){
      ok(!startupError&&child.exitCode===null,'CONTRACT_CORE_START_FAILED');
      let response;
      try{response=await fetch('http://127.0.0.1:'+port+'/rules',{headers:{Authorization:'Bearer '+c.secret},signal:AbortSignal.timeout(500)});}catch{}
      if(response?.ok){
        const raw=await response.json(),rules=raw.rules.map(({type,payload,proxy})=>({type,payload,proxy}));
        ok(rules.length===main.rules.length,'CONTRACT_RULE_COUNT');
        return {rulesHash:hash(JSON.stringify(rules)),ruleCount:rules.length,
          socketPath:`/var/run/clash-verge-service/users/${uid}/verge-mihomo.sock`};
      }
      await delay(100);
    }
    throw Error('CONTRACT_CORE_TIMEOUT');
  } finally {
    if(child?.pid){child.kill('SIGTERM');for(let n=0;n<30&&child.exitCode===null;n++)await delay(100);if(child.exitCode===null)child.kill('SIGKILL');}
    fs.rmSync(dir,{recursive:true,force:true});
  }
}

export async function prepareStage(input,out,{demo=false,nodeBinary,mihomo,geo}={}){
  ok(process.platform==='darwin'&&process.getuid()>0,'MACOS_USER_REQUIRED');
  for(const f of [nodeBinary,mihomo,geo])ok(f&&path.isAbsolute(f),'ABSOLUTE_DEPENDENCY_PATH_REQUIRED');
  checkPortableBinary(nodeBinary);checkPortableBinary(mihomo);
  ok(Number(run(nodeBinary,['-p','process.versions.node.split(".")[0]']).trim())>=22,'NODE_22_REQUIRED');
  const {main}=renderStage(input,out,{demo});
  const p=paths(),uid=process.getuid();
  const put=(f,b,mode=0o600)=>writeNew(path.join(out,f),b,mode);
  for(const name of MODULES)put('runtime/src/'+name,fs.readFileSync(path.join(SOURCE,'src',name)));
  for(const name of ['mini-vietnam-service.mjs','mini-vietnam-control.mjs'])put('runtime/scripts/'+name,fs.readFileSync(path.join(SOURCE,'scripts',name)));
  put('runtime/bin/node',fs.readFileSync(nodeBinary),0o700);put('runtime/bin/mihomo',fs.readFileSync(mihomo),0o700);
  const contract=await compileContract(main,out,mihomo,geo,uid);
  put('runtime/private/contract.private.json',json(contract));
  put('runtime/browser/Default/Preferences',json({profile:{name:'Claude 越南'},
    webrtc:{ip_handling_policy:'disable_non_proxied_udp'},
    intl:{accept_languages:'vi-VN,vi,zh-CN,zh,en-US,en',selected_languages:'vi-VN,vi,zh-CN,zh,en-US,en'}}));
  const app=path.join(out,'app'),binary=path.join(app,'Contents/MacOS/vietnam-status-view');
  fs.mkdirSync(path.dirname(binary),{recursive:true,mode:0o700});
  run('xcrun',['clang','-fobjc-arc','-Wall','-Werror','-framework','Cocoa',path.join(SOURCE,'src/vietnam-status-view.m'),'-o',binary]);
  ok(run(binary,['--self-test']).includes('STATUS_VIEW_SELF_TESTS_PASSED 26'),'NATIVE_SELF_TEST');
  fs.chmodSync(binary,0o700);
  put('app/Contents/Resources/mini-vietnam-status-input.mjs',fs.readFileSync(path.join(SOURCE,'src/mini-vietnam-status-input.mjs')));
  put('app/Contents/Info.plist',`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleName</key><string>Claude 越南状态</string>
<key>CFBundleExecutable</key><string>vietnam-status-view</string><key>CFBundleIdentifier</key><string>local.claude-vietnam.indicator</string>
<key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>0.3.0</string>
<key>LSUIElement</key><true/></dict></plist>`);
  run('/usr/bin/codesign',['--force','--sign','-',app]);run('/usr/bin/codesign',['--verify','--deep','--strict',app]);
  const gatewayArgs=[p.root+'/bin/node',p.root+'/scripts/mini-vietnam-service.mjs',p.root];
  put('launch/local.claude-vietnam.gateway.plist',agent('local.claude-vietnam.gateway',gatewayArgs,
    '<key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>15</integer><key>Umask</key><integer>63</integer>'));
  put('launch/local.claude-vietnam.indicator.plist',agent('local.claude-vietnam.indicator',
    ['/usr/bin/open','-g',p.app,'--args','--background'],'<key>LimitLoadToSessionType</key><string>Aqua</string>'));
  put('launch/local.mini-clash.startup.plist',agent('local.mini-clash.startup',
    ['/usr/bin/open','-g','-a','/Applications/Clash Verge.app']));
  const prefix=quote(p.root+'/bin/node')+' '+quote(p.root+'/src/mini-vietnam-clients.mjs')+' '+quote(p.root);
  put('helpers/打开 Claude 越南浏览器.command','#!/bin/sh\nexec '+prefix+' browser\n',0o700);
  put('helpers/检查 Claude 越南网络.command','#!/bin/sh\n'+quote(p.root+'/bin/node')+' '+quote(p.root+'/scripts/mini-vietnam-control.mjs')+' '+quote(p.root)+' status\nprintf "\\n按回车关闭。"\nread answer\n',0o700);
  for(const f of walk(path.join(out,'launch')))run('/usr/bin/plutil',['-lint',f]);
  for(const f of walk(out))fs.chmodSync(f,f===binary||f.endsWith('/bin/node')||f.endsWith('/bin/mihomo')||f.endsWith('.command')?0o700:0o600);
  const files=Object.fromEntries(walk(out).map(f=>[path.relative(out,f),hash(fs.readFileSync(f))]));
  put('manifest.json',json({format:'mini-vietnam-share-v1',files}));
  return {prepared:true,demo:demo||input.demo,ruleCount:contract.ruleCount,installed:false};
}

export function validatePackage(out,{apply=false}={}){
  const manifest=JSON.parse(readPrivate(path.join(out,'manifest.json'))),target=JSON.parse(readPrivate(path.join(out,'target.json')));
  ok(manifest.format==='mini-vietnam-share-v1'&&target.format===manifest.format,'PACKAGE_FORMAT');
  for(const [f,digest] of Object.entries(manifest.files)){
    ok(!path.isAbsolute(f)&&!f.split(path.sep).includes('..'),'PACKAGE_PATH');
    const file=path.join(out,f);let bytes;
    if(['runtime/bin/node','runtime/bin/mihomo'].includes(f)){
      noLinks(file);const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
      try{const s=fs.fstatSync(fd);ok(s.isFile()&&s.uid===process.getuid()&&!(s.mode&0o077)&&s.nlink===1&&s.size<256*1024**2,'PRIVATE_BINARY_UNSAFE');bytes=fs.readFileSync(fd);}finally{fs.closeSync(fd);}
    }else bytes=readPrivate(file);
    ok(hash(bytes)===digest,'PACKAGE_CHANGED');
  }
  ok(JSON.stringify(Object.keys(manifest.files).sort())===JSON.stringify(walk(out).map(f=>path.relative(out,f)).filter(f=>f!=='manifest.json').sort()),'PACKAGE_EXTRA_FILES');
  if(apply){ok(target.home===os.homedir()&&target.uid===process.getuid(),'BUILD_ON_TARGET_MAC');ok(!target.demo,'DEMO_INSTALL_FORBIDDEN');}
  return target;
}

export async function installStage(out,{apply=false}={}){
  validatePackage(out,{apply});const p=paths();
  const plists=fs.readdirSync(path.join(out,'launch')).map(n=>path.join(p.agents,n));
  if(!apply)return {plan:true,action:'install user gateway, indicator and helper files; import Clash profile manually',requiresAdminForClashTUN:true};
  ok(process.platform==='darwin'&&process.getuid()>0,'MACOS_USER_REQUIRED');
  for(const f of [p.root,p.app,p.helpers,...plists])ok(!fs.existsSync(f),'EXISTING_INSTALL_REVIEW_REQUIRED');
  ok(fs.existsSync('/Applications/Clash Verge.app'),'INSTALL_CLASH_FIRST');
  await checkFreePorts(Object.values(PORTS));
  for(const dir of [p.root,p.app,p.helpers]){createPrivateDirectory(dir);}
  fs.cpSync(path.join(out,'runtime'),p.root,{recursive:true});fs.cpSync(path.join(out,'app'),p.app,{recursive:true});
  fs.cpSync(path.join(out,'helpers'),p.helpers,{recursive:true});
  writeNew(path.join(p.helpers,'MiniVietnam.private.yaml'),readPrivate(path.join(out,'main.private.yaml')));
  for(const f of plists)writeNew(f,readPrivate(path.join(out,'launch',path.basename(f))));
  run('/usr/bin/codesign',['--verify','--deep','--strict',p.app]);
  for(const f of plists)run('/bin/launchctl',['bootstrap','gui/'+process.getuid(),f]);
  return {installed:true,ready:false,next:'Import MiniVietnam.private.yaml into Clash, enable TUN and rule mode, then verify',automaticClaudeLaunch:false};
}

function options(args){const o={};for(let i=0;i<args.length;i++){const k=args[i];ok(/^--[a-z-]+$/.test(k),'ARGUMENT');if(['--demo','--apply'].includes(k))o[k.slice(2)]=true;else{ok(args[i+1]&&!args[i+1].startsWith('--'),'ARGUMENT_VALUE');o[k.slice(2)]=args[++i];}}return o;}
async function cli(){
  const [command,...args]=process.argv.slice(2),o=options(args);
  if(command==='install'){ok(o.package,'PACKAGE_REQUIRED');console.log(json(await installStage(path.resolve(o.package),o)));return;}
  ok(['render','prepare'].includes(command)&&o.config&&o.out,'USE_RENDER_PREPARE_OR_INSTALL');
  const input=JSON.parse(o.demo?fs.readFileSync(o.config):readPrivate(path.resolve(o.config)));
  const out=path.resolve(o.out);
  const result=command==='prepare'?await prepareStage(input,out,{demo:!!o.demo,nodeBinary:o.node,mihomo:o.mihomo,geo:o.geo}):
    (renderStage(input,out,{demo:!!o.demo}),{rendered:true,installed:false});
  console.log(json(result));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)
  cli().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'MINI_OPERATION_FAILED_REDACTED');process.exitCode=1;});
