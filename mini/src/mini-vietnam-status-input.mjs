// Read-only inputs for the mini's indicator. No public probes, proxy settings,
// subscriptions or credentials; the gateway's approved contract is reused.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

const root=path.join(os.homedir(),'Library/Application Support/ClaudeVietnam');
const uid=process.getuid();
const socketPath=`/var/run/clash-verge-service/users/${uid}/verge-mihomo.sock`;
const groupName='Claude · 越南静态住宅', gateName='Claude 越南专线（受控入口）';
export const rulesHash=rules=>crypto.createHash('sha256').update(JSON.stringify(
  rules.map(({type,payload,proxy})=>({type,payload,proxy})))).digest('hex');
export function classifyMiniClash(config,rules,group,gate,expected){
  if(!config||!Array.isArray(rules)||!group||!gate||!/^[a-f0-9]{64}$/.test(expected||''))return 'UNKNOWN';
  if(config.mode!=='rule'||config.tun?.enable!==true)return 'MODE_MISMATCH';
  if(config['find-process-mode']!=='always'||config.sniffing!==true||rulesHash(rules)!==expected||
    group.type!=='Selector'||group.now!==gateName||JSON.stringify(group.all)!==JSON.stringify([gateName])||
    gate.type!=='Http')return 'ROUTING_CHANGED';
  return 'VERIFIED';
}
export function projectMiniStatus(gate,clashCheck,now=Date.now(),expectedUid=uid){
  if(!gate||gate.ok!==true||gate.uid!==expectedUid||typeof gate.coreRunning!=='boolean')return null;
  const age=now-gate.mainCheckedAt;
  if(!Number.isFinite(age)||age<0||age>15000||gate.mainState!=='VERIFIED')
    clashCheck=clashCheck==='VERIFIED'?'UNKNOWN':clashCheck;
  if(gate.blocked&&gate.latch?.state==='READY')return null;
  const reason=gate.latch?.lastTrip?.reason;
  const recoveryHint=gate.latch?.state==='READY'?'':gate.latch?.recovery?.retryAllowed?'AUTO_RETRY':
    reason==='MANUAL_LOCK'?'MANUAL_LOCK':reason==='RULES_CHANGED'?'RULES_CHANGED':
    reason==='EXIT_MISMATCH'?'EXIT_MISMATCH':'';
  return {ok:true,uid:gate.uid,coreRunning:gate.coreRunning,selectedLane:gate.selectedLane,
    latch:{state:gate.latch?.state},clashCheck,recoveryHint,
    probes:Array.isArray(gate.probes)?gate.probes.filter(p=>p?.lane===gate.selectedLane)
      .slice(-1).map(({lane,at,outcome})=>({lane,at,outcome})):[]};
}
function readContract(){
  const file=path.join(root,'private/contract.private.json');
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const s=fs.fstatSync(fd);
    if(!s.isFile()||s.uid!==uid||(s.mode&0o077))throw Error('CONTRACT_OWNER');
    const c=JSON.parse(fs.readFileSync(fd));
    if(c.socketPath!==socketPath)throw Error('CONTRACT_SOCKET');
    return c;
  }finally{fs.closeSync(fd);}
}
function mainApi(route){
  return new Promise(resolve=>{
    const req=http.get({socketPath,path:route,timeout:2000},res=>{
      const chunks=[];let size=0;
      res.on('data',chunk=>{size+=chunk.length;if(size>1024*1024){req.destroy();resolve(null);}else chunks.push(chunk);});
      res.on('error',()=>resolve(null));res.on('aborted',()=>resolve(null));
      res.on('end',()=>{try{resolve(res.statusCode===200?JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))):null);}catch{resolve(null);}});
    });req.on('error',()=>resolve(null));req.on('timeout',()=>{req.destroy();resolve(null);});
  });
}
function gatewayStatus(){
  return new Promise(resolve=>{
    const file=path.join(root,'private/control.sock');
    try{const s=fs.lstatSync(file);if(!s.isSocket()||s.uid!==uid||(s.mode&0o077)){resolve(null);return;}}catch{resolve(null);return;}
    const socket=net.connect(file),chunks=[];let size=0;
    socket.setTimeout(2000,()=>{socket.destroy();resolve(null);});socket.on('error',()=>resolve(null));
    socket.on('connect',()=>socket.write('{"command":"status"}\n'));
    socket.on('data',chunk=>{size+=chunk.length;if(size>65536){socket.destroy();resolve(null);}else chunks.push(chunk);});
    socket.on('end',()=>{try{resolve(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))));}catch{resolve(null);}});
  });
}
export async function readCombinedStatus(){
  if(uid===0||process.geteuid()!==uid)return null;
  try{
    const contract=readContract();
    const [status,config,rules,group,gate]=await Promise.all([gatewayStatus(),mainApi('/configs'),mainApi('/rules'),
      mainApi('/proxies/'+encodeURIComponent(groupName)),mainApi('/proxies/'+encodeURIComponent(gateName))]);
    return projectMiniStatus(status,classifyMiniClash(config,rules?.rules,group,gate,contract.rulesHash));
  }catch{return null;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==2)process.exitCode=64;
  else console.log(JSON.stringify(await readCombinedStatus()));
}
