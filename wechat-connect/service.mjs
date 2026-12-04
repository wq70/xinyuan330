import QRCode from 'qrcode';
import { qrStart, qrStatus, pull, send, trustedWechatOrigin } from './weixin.mjs';
import { validateProfile, generate } from './model.mjs';

const encoder = new TextEncoder();
const digest = async value => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export class ConnectionService {
  constructor({ read, write, schedule, page, password, fetcher = fetch }) {
    Object.assign(this, { read, write, schedule, page, password, fetcher });
  }
  async authorized(request) {
    const value = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
    if (!value || value.length > 300 || (this.password || '').length < 20) return false;
    const [a, b] = await Promise.all([digest(value), digest(this.password)]);
    return a.reduce((result, byte, index) => result | (byte ^ b[index]), 0) === 0;
  }
  async handle(request) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/') {
      return new Response(this.page, { headers: { 'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' } });
    }
    if (!url.pathname.startsWith('/api/')) return json({ error: '找不到这个页面。' }, 404);
    if (!await this.authorized(request)) return json({ error: '请填写部署时设置的管理密码。' }, 401);
    if (this.editing) return json({ error: '正在完成上一步，请稍等后重试。' }, 409);
    if (request.method === 'GET' && url.pathname === '/api/status') {
      const current = await this.read();
      return json({ name: current?.profile?.name, connected: Boolean(current?.link), issue: current?.issue || '',
        lastReplyAt: current?.lastReplyAt || null });
    }
    if (request.method !== 'POST') return json({ error: '这个操作不可用。' }, 405);
    this.editing = true;
    try {
      const current = await this.read();
      if (url.pathname === '/api/profile') {
        if (Number(request.headers.get('content-length')) > 1_500_000) throw new Error('连接文件超过 1.5 MB。');
        const body = await request.text();
        if (body.length > 1_500_000) throw new Error('连接文件超过 1.5 MB。');
        const profile = validateProfile(JSON.parse(body));
        const history = current?.profile?.roleId === profile.roleId ? (current?.history || []) : [];
        await this.write({ ...current, revision: crypto.randomUUID(), profile, history,
          queue: [], issue: '' });
        if (current?.link) await this.schedule(Date.now());
        return json({ name: profile.name });
      }
      if (url.pathname === '/api/stop') {
        await this.write(null);
        await this.schedule(null);
        return json({ connected: false });
      }
      if (!current?.profile) throw new Error('请先上传 EPhone 导出的连接文件。');
      if (url.pathname === '/api/qr') {
        if (current.link) throw new Error('微信已连接。要更换微信号，请先清除连接。');
        const data = await qrStart(this.fetcher);
        if (!data.qrcode || !data.qrcode_img_content) throw new Error('微信没有返回二维码，请稍后重试。');
        const qr = await QRCode.toDataURL(data.qrcode_img_content, { margin: 3, width: 320 });
        await this.write({ ...current, binding: { code: data.qrcode, base: trustedWechatOrigin(), createdAt: Date.now() } });
        return json({ qr });
      }
      if (url.pathname === '/api/scan') {
        if (current.link) return json({ status: 'confirmed' });
        if (!current.binding || Date.now() - current.binding.createdAt >= 5 * 60_000) return json({ status: 'expired' });
        const body = await request.json();
        const pin = /^\d{4,8}$/.test(body.pin || '') ? body.pin : '';
        const data = await qrStatus(current.binding, pin, this.fetcher);
        const status = data.status || 'wait';
        if (status === 'scaned_but_redirect') {
          await this.write({ ...current, binding: { ...current.binding, base: trustedWechatOrigin(data.redirect_host) } });
          return json({ status: 'wait' });
        }
        if (status === 'confirmed') {
          if (!data.bot_token || !data.ilink_user_id) throw new Error('绑定结果缺少微信凭据，请重新扫码。');
          await this.write({ ...current, binding: undefined, revision: crypto.randomUUID(),
            link: { token: data.bot_token, owner: data.ilink_user_id, base: trustedWechatOrigin(data.baseurl),
              cursor: '' }, history: current.history || [], queue: [], seen: [], issue: '' });
          await this.schedule(Date.now());
        }
        return json({ status });
      }
      return json({ error: '找不到这个操作。' }, 404);
    } catch (error) {
      return json({ error: error instanceof SyntaxError ? '文件或请求的格式不正确。' : error.message }, 400);
    } finally {
      this.editing = false;
    }
  }

  async saveIfCurrent(state) {
    const latest = await this.read();
    if (this.editing || latest?.revision !== state.revision) return false;
    await this.write(state);
    return true;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    let state;
    let delay = 800;
    try {
      state = await this.read();
      if (!state?.link || this.editing) return;
      if (!state.queue.length) {
        const response = await pull(state.link, this.fetcher);
        if (Number(response.ret || response.errcode || 0) === -14) {
          state.issue = '微信连接已过期。请清除连接后重新扫码。';
          await this.saveIfCurrent(state);
          delay = 3_600_000;
          return;
        }
        if (Number(response.ret || response.errcode || 0) !== 0) throw new Error('微信暂时无法取消息，稍后会重试。');
        const seen = new Set(state.seen || []);
        for (const message of response.msgs || []) {
          if (message.message_type !== 1 || message.from_user_id !== state.link.owner || !message.context_token) continue;
          const input = (message.item_list || []).filter(item => item.type === 1)
            .map(item => item.text_item?.text || '').join('\n').trim();
          if (!input || input.length > 20_000) continue;
          const id = String(message.message_id || message.client_id || message.seq || '');
          if (!id || seen.has(id)) continue;
          seen.add(id);
          state.queue.push({ input, peer: message.from_user_id, context: message.context_token,
            prefix: crypto.randomUUID(), sent: 0, failures: 0 });
        }
        state.seen = [...seen].slice(-200);
        if (response.get_updates_buf) state.link.cursor = response.get_updates_buf;
        if (!await this.saveIfCurrent(state)) return;
      }
      const job = state.queue[0];
      if (!job) return;
      if (!job.replies) {
        job.replies = await generate(state.profile, state.history.slice(-20), job.input, this.fetcher);
        if (!await this.saveIfCurrent(state)) return;
      }
      while (job.sent < job.replies.length) {
        if (this.editing || (await this.read())?.revision !== state.revision) return;
        await send(state.link, job, job.replies[job.sent], job.prefix + '-' + job.sent, this.fetcher);
        job.sent++;
        if (!await this.saveIfCurrent(state)) return;
      }
      state.history = [...state.history, { input: job.input, answer: job.replies.join('\n') }].slice(-40);
      state.queue.shift();
      state.lastReplyAt = Date.now();
      state.issue = '';
      await this.saveIfCurrent(state);
    } catch (error) {
      if (state?.link) {
        state.issue = error.message;
        if (state.queue[0] && ++state.queue[0].failures >= 4) state.queue.shift();
        await this.saveIfCurrent(state);
      }
      delay = 12_000;
    } finally {
      this.running = false;
      if ((await this.read())?.link) await this.schedule(Date.now() + delay);
    }
  }
}
