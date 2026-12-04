import http from 'node:http';
import { Buffer } from 'node:buffer';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { ConnectionService } from './service.mjs';
import { page } from './page.mjs';

const data = process.env.EPHONE_WECHAT_DATA ? pathToFileURL(resolve(process.env.EPHONE_WECHAT_DATA) + sep)
  : new URL('./.ephone-wechat/', import.meta.url);
const file = new URL('connection.json', data);
const temporary = new URL('connection.tmp', data);
const passwordFile = new URL('password', data);
await mkdir(data, { recursive: true, mode: 0o700 });
let password;
try { password = (await readFile(passwordFile, 'utf8')).trim(); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  password = crypto.randomUUID() + crypto.randomUUID();
  await writeFile(passwordFile, password, { mode: 0o600, flag: 'wx' });
}
let timer;
const read = async () => {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
};
const service = new ConnectionService({
  page, password, read,
  async write(value) {
    if (value) {
      await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
      await rename(temporary, file);
    } else {
      await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  },
  schedule(time) {
    clearTimeout(timer);
    if (time !== null) timer = setTimeout(() => void service.tick().catch(() => {
      service.schedule(Date.now() + 12_000);
    }), Math.max(0, time - Date.now()));
  }
});
const port = Number(process.env.EPHONE_WECHAT_PORT || 8789);
const server = http.createServer(async (req, res) => {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1_500_000) { res.writeHead(413).end(); return; }
      chunks.push(chunk);
    }
    const request = new Request(new URL(req.url, 'http://127.0.0.1:' + port), { method: req.method,
      headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    const response = await service.handle(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch { res.writeHead(500).end('EPhone 微信连接暂时无法处理请求。'); }
});
server.listen(port, '127.0.0.1', async () => {
  console.log('在这台设备的浏览器打开 http://127.0.0.1:' + port);
  console.log('管理密码：' + password);
  if ((await read())?.link) service.schedule(Date.now());
});
