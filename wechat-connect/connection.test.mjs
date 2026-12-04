import test from 'node:test';
import assert from 'node:assert/strict';
import { ConnectionService } from './service.mjs';
import { validateProfile, visibleReplies } from './model.mjs';

const marker = 'EPHONE_WECHAT_INPUT_1234';
const makeProfile = provider => ({
  format: 'ephone-wechat-profile-v1', roleId: 'sample', name: '角色甲', marker, provider,
  request: { url: 'https://model.example/chat/completions', headers: { Authorization: 'Bearer fixture' },
    body: provider === 'gemini' ? { contents: [{ role: 'user', parts: [{ text: marker }] }] } :
      { model: 'existing-model', messages: [{ role: 'system', content: '现有提示词' }, { role: 'user', content: marker }] } }
});
test('only visible replies are dispatched, with their original order', () => {
  assert.deepEqual(visibleReplies('<think>内部</think>[{"type":"text","content":"第一条"},{"type":"red_packet","amount":2},{"type":"text","content":"第二条"}]'),
    ['第一条', '第二条']);
  assert.throws(() => validateProfile({ ...makeProfile('gemini'), marker: 'missing' }));
});
test('owner saves profile, confirms QR and sends to WeChat with existing model settings', async () => {
  const password = 'random-fixture-password-1234';
  let record;
  let alarm;
  const outbound = [];
  const owner = 'owner@im.wechat';
  const service = new ConnectionService({
    page: '', password,
    read: () => structuredClone(record), write: next => { record = structuredClone(next); },
    schedule: next => { alarm = next; },
    async fetcher(url, options) {
      const uri = new URL(url);
      const body = options.body && JSON.parse(options.body);
      if (uri.pathname.includes('get_bot_qrcode')) return Response.json({ qrcode: 'fixture', qrcode_img_content: 'https://example.com/bind' });
      if (uri.pathname.includes('get_qrcode_status')) {
        if (!uri.searchParams.has('verify_code')) return Response.json({ status: 'need_verifycode' });
        return Response.json({ status: 'confirmed', bot_token: 'test-wechat', ilink_user_id: owner });
      }
      if (uri.pathname.includes('getupdates')) return Response.json({ get_updates_buf: 'saved-cursor', msgs: [
        { message_type: 1, message_id: 1, from_user_id: 'other', context_token: 'x', item_list: [{ type: 1, text_item: { text: 'ignored' } }] },
        { message_type: 1, message_id: 2, from_user_id: owner, context_token: 'reply-session', item_list: [{ type: 1, text_item: { text: '新消息' } }] }
      ] });
      outbound.push({ uri, options, body });
      if (uri.hostname === 'model.example') return Response.json({ choices: [{ message: { content: '[{"type":"text","content":"第一条"},{"type":"text","content":"第二条"}]' } }] });
      return Response.json({ ret: 0 });
    }
  });
  const call = (action, body, token = password) => service.handle(new Request('https://bridge.example/api/' + action, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body)
  }));
  assert.equal((await call('profile', makeProfile('openai-compatible'), 'wrong')).status, 401);
  assert.equal((await call('profile', makeProfile('openai-compatible'))).status, 200);
  assert.match((await (await call('qr')).json()).qr, /^data:image\/png;base64,/);
  assert.equal((await (await call('scan', {})).json()).status, 'need_verifycode');
  assert.equal((await (await call('scan', { pin: '123456' })).json()).status, 'confirmed');
  assert.ok(alarm);
  await service.tick();
  assert.equal(record.link.cursor, 'saved-cursor');
  assert.equal(outbound[0].body.messages[0].content, '现有提示词');
  assert.equal(outbound[0].body.messages.at(-1).content, '新消息');
  assert.equal(outbound[0].options.headers.Authorization, 'Bearer fixture');
  assert.deepEqual(outbound.slice(1).map(event => event.body.msg.item_list[0].text_item.text), ['第一条', '第二条']);
  assert.ok(outbound.slice(1).every(event => event.body.msg.context_token === 'reply-session'));
  await service.tick();
  assert.equal(outbound.length, 3);
  assert.equal(record.history[0].input, '新消息');
  await call('stop');
  assert.equal(record, null);
  assert.equal(alarm, null);
});
