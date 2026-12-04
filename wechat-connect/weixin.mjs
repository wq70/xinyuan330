const defaultUrl = 'https://ilinkai.weixin.qq.com';
const version = '2.4.10';

export function trustedWechatOrigin(value = defaultUrl) {
  const url = new URL(value.startsWith('https://') ? value : 'https://' + value);
  if (url.protocol !== 'https:' || !(url.hostname === 'weixin.qq.com' || url.hostname.endsWith('.weixin.qq.com')) ||
      url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('微信返回了无法验证的连接地址。');
  }
  return url.origin;
}

async function call(base, path, { token, body, timeout = 45_000, fetcher = fetch } = {}) {
  const uin = crypto.getRandomValues(new Uint32Array(1))[0];
  const headers = {
    'iLink-App-Id': 'bot',
    'iLink-App-ClientVersion': String(2 * 65536 + 4 * 256 + 10),
    'X-WECHAT-UIN': btoa(String(uin))
  };
  if (token) Object.assign(headers, { AuthorizationType: 'ilink_bot_token', Authorization: 'Bearer ' + token });
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetcher(trustedWechatOrigin(base) + path, { method: body ? 'POST' : 'GET', headers,
    body: body ? JSON.stringify(body) : undefined, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error('微信接口暂时无法访问。');
  return response.json();
}

const info = { channel_version: version, bot_agent: 'EPhone/0.1' };

export function qrStart(fetcher) {
  return call(defaultUrl, '/ilink/bot/get_bot_qrcode?bot_type=3', { body: { local_token_list: [] }, fetcher });
}
export function qrStatus(binding, pin, fetcher) {
  const query = new URLSearchParams({ qrcode: binding.code });
  if (pin) query.set('verify_code', pin);
  return call(binding.base, '/ilink/bot/get_qrcode_status?' + query, { fetcher });
}
export function pull(link, fetcher) {
  return call(link.base, '/ilink/bot/getupdates', { token: link.token,
    body: { get_updates_buf: link.cursor || '', base_info: info }, fetcher });
}
export async function send(link, job, message, clientId, fetcher) {
  const data = await call(link.base, '/ilink/bot/sendmessage', {
    token: link.token, fetcher, body: { base_info: info, msg: { from_user_id: '', to_user_id: job.peer,
      context_token: job.context, client_id: clientId, message_type: 2, message_state: 2,
      item_list: [{ type: 1, text_item: { text: message } }] } }
  });
  if (Number(data.ret || data.errcode || 0) !== 0) throw new Error('微信暂未确认已收到回复。');
}
