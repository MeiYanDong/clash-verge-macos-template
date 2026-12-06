import net from 'node:net';
import path from 'node:path';
const [root, command = 'status', output = 'text'] = process.argv.slice(2);
if (!path.isAbsolute(root || '') || !['status','lock','arm'].includes(command)) throw Error('VN_CONTROL_ARGUMENTS');
const response = await new Promise((resolve, reject) => {
  const socket = net.connect(path.join(root, 'private/control.sock'));
  let data = '';
  socket.setTimeout(60000, () => socket.destroy(Error('CONTROL_TIMEOUT')));
  socket.on('error', reject);
  socket.on('connect', () => socket.write(JSON.stringify({command}) + '\n'));
  socket.on('data', part => { data += part; if (data.length > 65536) socket.destroy(Error('CONTROL_RESPONSE_TOO_LARGE')); });
  socket.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
}).catch(() => ({ok:false, mainState:'UNREACHABLE', latch:{state:'LOCKED'}}));
const view = {state:response.latch?.state || 'LOCKED', main:response.mainState,
  lane:response.selectedLane || null, automaticRecovery:response.latch?.recovery?.retryAllowed || false,
  checkedAt:response.mainCheckedAt ? new Date(response.mainCheckedAt).toISOString() : null};
if (output === 'json') console.log(JSON.stringify(view));
else console.log(`${view.state === 'READY' ? '🟢' : '🔴'} Claude 越南：${view.state}\n中转：${view.lane || '等待核验'}\n主配置：${view.main}\n检查时间：${view.checkedAt || '尚未检查'}`);
process.exitCode = response.ok && view.state === 'READY' ? 0 : 1;
