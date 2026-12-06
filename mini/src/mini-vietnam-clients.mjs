// Scoped client conveniences, not an OS sandbox. No credentials are migrated.
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isIP} from 'node:net';
import {gitInvocation,quote} from './claude-tool-network.mjs';
export function clientEnvironment(root, original=process.env, codex=false) {
  const env={...original}, proxy=`http://127.0.0.1:${codex?7897:43127}`;
  for(const key of ['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy'])env[key]=proxy;
  env.NO_PROXY=env.no_proxy='localhost,127.0.0.1,::1,.local,.ts.net';
  env.NODE_USE_ENV_PROXY='1';
  if(!codex){env.TZ='Asia/Ho_Chi_Minh';env.LANG='C.UTF-8';env.LC_CTYPE='C.UTF-8';}
  const bin=path.join(root,'tools/bin');
  env.PATH=[...(codex?[]:[bin]),...(env.PATH||'/usr/bin:/bin:/usr/sbin:/sbin').split(':').filter(p=>p!==bin)].join(':');
  if(codex){delete env.GIT_SSH_COMMAND;delete env.GIT_SSH;}
  else env.GIT_SSH_COMMAND=quote(path.join(bin,'ssh'));
  return env;
}
export function localDestination(host) {
  if(host==='localhost'||host.endsWith('.local')||host.endsWith('.ts.net'))return true;
  if(isIP(host)===4){const [a,b]=host.split('.').map(Number);return a===10||a===127||a===169&&b===254||a===192&&b===168||a===172&&b>=16&&b<=31||a===100&&b>=64&&b<=127;}
  return isIP(host)===6&&(host==='::1'||/^(?:fc|fd|fe8|fe9|fea|feb)/i.test(host));
}
export function requireReady(root) {
  const file=path.join(root,'private/status.json'),stat=fs.statSync(file),s=JSON.parse(fs.readFileSync(file));
  if(Date.now()-stat.mtimeMs>20000||s.latch?.state!=='READY'||s.mainState!=='VERIFIED')throw Error('VN_NOT_READY');
}
function run(binary,args,env) {
  const child=spawn(binary,args,{env,stdio:'inherit'});
  child.on('error',()=>{console.error('CLIENT_NOT_INSTALLED_OR_START_FAILED');process.exitCode=125;});
  child.on('exit',(code,signal)=>{process.exitCode=code??(signal==='SIGINT'?130:143);});
  for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.on(signal,()=>child.kill(signal));
}
function findBinary(name,env) {
  for(const directory of env.PATH.split(':')) {const file=path.join(directory,name);try{fs.accessSync(file,fs.constants.X_OK);return file;}catch{}}
  throw Error('CLIENT_NOT_INSTALLED');
}
async function main() {
  const [root,kind,...args]=process.argv.slice(2);
  if(!path.isAbsolute(root||'')||process.getuid()===0)throw Error('CLIENT_ROOT_REQUIRED');
  const env=clientEnvironment(root);
  if(kind==='hook'){
    let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>1048576)throw Error('HOOK_TOO_LARGE');}
    const q=JSON.parse(input);if(q.hook_event_name!=='PreToolUse'||q.tool_name!=='Bash'||typeof q.tool_input?.command!=='string')throw Error('HOOK_INPUT');
    const prefix=`. ${quote(path.join(root,'tools/environment.sh'))} || exit 125\n`;
    console.log(JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',updatedInput:{...q.tool_input,
      command:q.tool_input.command.startsWith(prefix)?q.tool_input.command:prefix+q.tool_input.command},
      additionalContext:'此 Bash 环境的标准网络工具使用越南代理。调用 Codex 请使用 PATH 中的 codex 入口，它恢复美国分流；不要直接调用 App 内的 Codex 二进制。此入口不是系统级隔离。'}}));return;
  }
  if(kind==='codex'){
    const clean=clientEnvironment(root,process.env,true);run(findBinary('codex',clean),args,clean);return;
  }
  if(kind==='browser'){
    requireReady(root);
    run('/usr/bin/open',['-na','/Applications/Google Chrome.app','--args',
      '--user-data-dir='+path.join(root,'browser'),'--profile-directory=Default',
      '--proxy-server=http://127.0.0.1:43127','--proxy-bypass-list=localhost;127.0.0.1;[::1];*.local;*.ts.net',
      '--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--no-first-run','--no-default-browser-check',args[0]||'https://claude.ai'],env);return;
  }
  if(kind==='shell'){requireReady(root);run('/bin/zsh',['-f'],env);return;}
  if(kind==='node'){run(path.join(root,'bin/node'),args,env);return;}
  if(kind==='git'){
    run('/usr/bin/git',gitInvocation(args,{root:path.join(root,'tools'),binaries:{git:'/usr/bin/git'}},env),env);return;
  }
  if(kind==='ssh'){
    if(args.length===1&&args[0]==='-V'){run('/usr/bin/ssh',args,env);return;}
    const result=spawnSync('/usr/bin/ssh',['-G',...args],{env,encoding:'utf8',timeout:3000,maxBuffer:65536});
    if(result.status!==0)throw Error('SSH_CONFIGURATION_INVALID');
    const host=result.stdout.match(/^hostname (.+)$/m)?.[1];if(!host)throw Error('SSH_HOST_MISSING');
    if(localDestination(host)){run('/usr/bin/ssh',args,env);return;}
    if(!/^proxyjump (none)?$/m.test(result.stdout)&&/^proxyjump /m.test(result.stdout))throw Error('SSH_JUMP_REQUIRES_SCOPED_CONFIGURATION');
    run('/usr/bin/ssh',['-o','ProxyCommand=/usr/bin/nc -G 10 -X 5 -x 127.0.0.1:43127 %h %p',
      '-o','ControlMaster=no','-o','ControlPath=none','-o','ControlPersist=no',...args],env);return;
  }
  if(kind==='aws'){
    const clean=clientEnvironment(root,process.env,true);run(findBinary('aws',clean),args,env);return;
  }
  throw Error('CLIENT_KIND_INVALID');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)
  main().catch(e=>{console.error(/^[A-Z_]+$/.test(e.message)?e.message:'CLIENT_FAILED');process.exitCode=process.argv[3]==='hook'?2:125;});
