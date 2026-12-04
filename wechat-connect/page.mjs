export const page = String.raw`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>EPhone 微信连接</title>
<style>
:root { color-scheme: light dark; font: 16px/1.6 system-ui, sans-serif; color: #161616; background: #fff; }
[hidden] { display: none !important; }
body { max-width: 36rem; margin: auto; padding: 1.25rem; }
h1 { font-size: 1.45rem; }
section { border-block-start: 1px solid #9997; padding: .85rem 0; }
input, button { box-sizing: border-box; font: inherit; min-height: 44px; max-width: 100%; }
label { display: block; }
input[type=password], input[inputmode=numeric] { width: min(100%, 27rem); padding: .45rem .6rem; }
button { border: 1px solid #9999; border-radius: .7rem; padding: .4rem .8rem; color: inherit; background: transparent; }
img { display: block; max-width: 100%; }
p { overflow-wrap: anywhere; }
@media (prefers-color-scheme: dark) { :root { color: #f1f1f1; background: #191919; } }
</style>
<h1>EPhone 微信连接</h1>
<p>这是你自己安装的微信连接程序。它收取微信消息，再把 EPhone 角色的回复发回微信。</p>
<form id="access"><label>管理密码 <input id="password" required type="password" autocomplete="current-password"></label>
<p>这是你在安装程序时设的密码，或命令窗口里显示的密码。</p><button>打开连接设置</button></form>
<p id="status" role="status"></p>
<main id="settings" hidden>
<section>
<form id="upload">
<label>从 EPhone 下载的连接文件 <input id="profile" type="file" accept=".json,application/json" required></label>
<p>它包含角色的聊天设置和模型凭据，只上传到你自己安装的这个程序。</p>
<button>上传角色设置</button></form>
</section>
<section>
<button id="newQr" type="button">显示微信绑定码</button>
<p id="scanHelp" hidden>只有这一部手机时，可先截屏存到相册，再打开微信扫一扫，选择相册中的截图。</p>
<img id="qr" width="320" height="320" alt="微信绑定二维码" hidden>
<form id="verification" hidden><label>微信显示的数字 <input id="pin" inputmode="numeric" pattern="[0-9]{4,8}" required></label><button>确认数字</button></form>
</section>
<section>
<button id="stop" type="button">清除角色和微信连接</button>
</section></main>
<script>
const el = id => document.getElementById(id);
const note = message => el('status').textContent = message;
let password = '', polling = 0;
let busy = false;
async function api(action, method = 'GET', body) {
  const response = await fetch('/api/' + action, {
    method, headers: { Authorization: 'Bearer ' + password, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body, cache: 'no-store'
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || '操作失败，请稍后重试。');
  return data;
}
async function action(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (error) { note(error.message); }
  finally { busy = false; }
}
async function refresh() {
  const result = await api('status');
  const title = result.name ? '角色：' + result.name : '请先上传角色设置。';
  const reply = result.lastReplyAt ? ' · 上次回复：' + new Date(result.lastReplyAt).toLocaleString() : '';
  note(title + (result.connected ? ' · 微信已连接' : '') + reply + (result.issue ? ' · ' + result.issue : ''));
  el('newQr').disabled = !result.name || result.connected;
}
el('access').onsubmit = event => {
  event.preventDefault();
  action(async () => {
    password = el('password').value;
    await refresh();
    el('settings').hidden = false;
    el('access').hidden = true;
    el('password').value = '';
  });
};
el('upload').onsubmit = event => {
  event.preventDefault();
  action(async () => {
    const file = el('profile').files[0];
    if (!file || file.size > 1_500_000) throw Error('请选择不超过 1.5 MB 的连接文件。');
    polling++;
    resetQr();
    await api('profile', 'POST', await file.text());
    event.target.reset();
    await refresh();
  });
};
function resetQr() {
  el('qr').hidden = true;
  el('qr').removeAttribute('src');
  el('scanHelp').hidden = true;
  el('verification').hidden = true;
}
async function scan(id, pin) {
  if (id !== polling) return;
  try {
    const data = await api('scan', 'POST', JSON.stringify({ pin }));
    if (id !== polling) return;
    if (data.status === 'confirmed') {
      resetQr();
      await refresh();
    } else if (/need_verifycode/.test(data.status)) {
      el('verification').hidden = false;
      note('请输入微信显示的数字。');
    } else if (data.status === 'expired' || data.status === 'verify_code_blocked' || data.status === 'binded_redirect') {
      resetQr();
      note('这个二维码已不能继续使用。请重新显示绑定码。');
    } else {
      setTimeout(() => scan(id), 1000);
    }
  } catch (error) {
    if (id !== polling) return;
    note(error.message);
    setTimeout(() => scan(id), 3000);
  }
}
el('newQr').onclick = () => action(async () => {
  const id = ++polling;
  const data = await api('qr', 'POST');
  el('qr').src = data.qr;
  el('qr').hidden = false;
  el('scanHelp').hidden = false;
  note('等待微信扫码确认。');
  scan(id);
});
el('verification').onsubmit = event => {
  event.preventDefault();
  const pin = el('pin').value;
  event.target.reset();
  el('verification').hidden = true;
  scan(polling, pin);
};
el('stop').onclick = () => action(async () => {
  if (!confirm('清除这台程序里的角色设置、微信授权和微信对话？')) return;
  polling++;
  await api('stop', 'POST');
  resetQr();
  await refresh();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !el('qr').hidden && el('verification').hidden) scan(++polling);
});
</script></html>`;
