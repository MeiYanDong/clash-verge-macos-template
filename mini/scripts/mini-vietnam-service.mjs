import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { TokyoPracticalRuntime, privateJson, writePrivateJson } from '../src/tokyo-practical-runtime.mjs';
import { VIETNAM_PROFILE, VN_PUBLIC_GROUP, VN_GATE } from '../src/mini-vietnam-config.mjs';
const [root] = process.argv.slice(2);
if (!path.isAbsolute(root || '')) throw Error('VN_ROOT_REQUIRED');
const directory=path.join(root,'private');
const settings=privateJson(path.join(directory,'settings.private.json'));
const contract=privateJson(path.join(directory,'contract.private.json'));
const intentFile=path.join(directory,'intent.json'), socketPath=path.join(directory,'control.sock');
let blocked=fs.existsSync(intentFile) ? privateJson(intentFile).blocked !== false : false;
let mainState='WAITING', mainCheckedAt=0, started=false, closing=false, polling=false, verifiedOnce=false;
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const ruleView=rules=>rules.map(({type,payload,proxy})=>({type,payload,proxy}));
function mainApi(route) {
  return new Promise((resolve,reject)=>{
    const request=http.get({socketPath:contract.socketPath,path:route,timeout:2000},response=>{
      let data='';response.setEncoding('utf8');response.on('data',chunk=>{data+=chunk;if(data.length>4*1024*1024)request.destroy();});
      response.on('end',()=>{
        if(response.statusCode!==200) {const error=Error('MAIN_API');error.httpStatus=response.statusCode;reject(error);return;}
        try {resolve(JSON.parse(data));} catch {reject(Error('MAIN_CONTRACT_INVALID'));}
      });
    });
    request.on('timeout',()=>request.destroy(Error('TIMEOUT')));request.on('error',reject);
  });
}
const runtime=new TokyoPracticalRuntime({settings,directory,binary:path.join(root,'bin/mihomo'),chainProfile:VIETNAM_PROFILE,
  readinessCheck:()=>Date.now()-mainCheckedAt>20000?'WAITING':mainState,
  onTrip:(reason,meta)=>{
    if(reason==='SHUTDOWN')return;
    if(!meta?.transient) {blocked=true;writePrivateJson(intentFile,{blocked:true,reason,at:new Date().toISOString()});}
  },onReady:()=>{blocked=false;writePrivateJson(intentFile,{blocked:false,at:new Date().toISOString()});}
});
const snapshot=()=>({...runtime.snapshot,network:'Vietnam',mainState,mainCheckedAt,blocked});
async function poll() {
  if(polling||closing)return;polling=true;
  try {
    const [config,rules,group]=await Promise.all([mainApi('/configs'),mainApi('/rules'),
      mainApi(`/proxies/${encodeURIComponent(VN_PUBLIC_GROUP)}`)]);
    mainCheckedAt=Date.now();
    mainState=hash(ruleView(rules.rules))!==contract.rulesHash ||
      group.now!==VN_GATE || JSON.stringify(group.all)!==JSON.stringify([VN_GATE])?'CHECK_ERROR':
      config.sniffing!==true?'CHECK_ERROR':
      config.mode==='rule'&&config.tun?.enable===true?'VERIFIED':'WAITING';
    // A fresh Clash install may expose its default rules before our profile
    // loads. Remain closed until the first valid contract; subsequent changes
    // are a persistent safety lock, never an automatic bypass.
    if(mainState==='CHECK_ERROR'&&verifiedOnce&&!blocked)await runtime.latch.trip('RULES_CHANGED');
    if(mainState==='VERIFIED')verifiedOnce=true;
    // Arming includes multiple complete egress checks. Do not block controller
    // polling while those run, or a healthy slow start makes its own cache stale.
    if(!started&&!blocked&&mainState==='VERIFIED') {
      started=true;void runtime.latch.armAtStartup().catch(()=>runtime.latch.trip('SERVICE_ERROR'));
    }
  } catch(error) {
    const malformed=error.message==='MAIN_CONTRACT_INVALID' ||
      (error.httpStatus>=400 && error.httpStatus<500);
    mainState=malformed?'CHECK_ERROR':'WAITING';mainCheckedAt=Date.now();
    if(malformed&&verifiedOnce&&!blocked)await runtime.latch.trip('RULES_CHANGED');
  }
  finally {polling=false;if(!closing)writePrivateJson(path.join(directory,'status.json'),snapshot());}
}
await runtime.listen();
if(fs.existsSync(socketPath)) {
  const s=fs.lstatSync(socketPath);if(!s.isSocket()||s.uid!==process.getuid())throw Error('VN_UNSAFE_SOCKET');
  fs.unlinkSync(socketPath);
}
const control=net.createServer(socket=>{
  let data='',handled=false;socket.setTimeout(45000,()=>socket.destroy());socket.on('error',()=>{});
  socket.on('data',async chunk=>{
    data+=chunk;if(data.length>1024){socket.destroy();return;}if(handled||!data.includes('\n'))return;handled=true;
    try {
      const {command}=JSON.parse(data);
      if(command==='lock')await runtime.latch.trip('MANUAL_LOCK');
      else if(command==='arm') {
        await poll();if(mainState!=='VERIFIED')throw Error('MAIN_NOT_READY');
        started=true;await runtime.latch.armManually();
      } else if(command!=='status')throw Error('UNKNOWN_COMMAND');
      socket.end(JSON.stringify({ok:true,...snapshot()})+'\n');
    } catch {socket.end(JSON.stringify({ok:false,...snapshot()})+'\n');}
  });
});
await new Promise((resolve,reject)=>{control.once('error',reject);control.listen(socketPath,resolve);});fs.chmodSync(socketPath,0o600);
const timer=setInterval(()=>{void poll();},3000);await poll();
async function close(){if(closing)return;closing=true;clearInterval(timer);control.close();await runtime.close();process.exit(0);}
process.on('SIGINT',close);process.on('SIGTERM',close);
process.on('uncaughtException',async()=>{await runtime.latch.trip('SERVICE_ERROR');await close();});
process.on('unhandledRejection',async()=>{await runtime.latch.trip('SERVICE_ERROR');await close();});
