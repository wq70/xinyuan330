export function validateProfile(profile) {
  if (profile?.format !== 'ephone-wechat-profile-v1' || typeof profile.roleId !== 'string' || !profile.roleId || typeof profile.name !== 'string' || !profile.name.trim() ||
    !['gemini','openai-compatible'].includes(profile.provider) || !profile.request?.body ||
    typeof profile.marker !== 'string' || !/^EPHONE_WECHAT_INPUT_[a-f0-9-]+$/.test(profile.marker)) {
    throw new Error('请上传从 EPhone 导出的微信连接文件。');
  }
  const url = new URL(profile.request.url);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('EPhone 模型地址格式有误。');
  }
  const rows = profile.provider === 'gemini' ? profile.request.body.contents : profile.request.body.messages;
  const count = Array.isArray(rows) ? rows.filter(row => JSON.stringify(row).includes(profile.marker)).length : 0;
  if (count !== 1) throw new Error('这个 EPhone 连接文件未包含有效的角色对话设置。');
  return profile;
}

function messagesFor(profile, history, input) {
  const gemini = profile.provider === 'gemini';
  const body = structuredClone(profile.request.body);
  const rows = gemini ? body.contents : body.messages;
  const markerIndex = rows.findIndex(row => JSON.stringify(row).includes(profile.marker));
  const tail = rows[markerIndex];
  if (gemini) {
    for (const part of tail.parts) if (typeof part.text === 'string') part.text = part.text.replaceAll(profile.marker, () => input);
  } else if (typeof tail.content === 'string') tail.content = tail.content.replaceAll(profile.marker, () => input);
  else for (const part of tail.content) if (typeof part.text === 'string') part.text = part.text.replaceAll(profile.marker, () => input);

  const turns = history.flatMap(turn => [{ role: 'user', content: turn.input }, { role: 'assistant', content: turn.answer }]);
  rows.splice(markerIndex, 0, ...turns.map(turn => gemini
    ? { role: turn.role === 'assistant' ? 'model' : 'user', parts: [{ text: turn.content }] }
    : turn));
  return body;
}

export async function generate(profile, history, input, fetcher = fetch) {
  const response = await fetcher(profile.request.url, { method: 'POST', headers: profile.request.headers,
    body: JSON.stringify(messagesFor(profile, history, input)), redirect: 'manual', signal: AbortSignal.timeout(65_000) });
  if (!response.ok) throw new Error('模型没有接受请求（HTTP ' + response.status + '）。请检查原模型配置。');
  const data = await response.json();
  const raw = profile.provider === 'gemini'
    ? data.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text || '').join('')
    : data.choices?.[0]?.message?.content;
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('模型没有返回可发送的文字。');
  return visibleReplies(raw);
}

export function visibleReplies(raw) {
  const body = raw.replace(/<(thinking|think)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').trim();
  let parsed;
  for (const candidate of [body.match(/```json\s*([\s\S]*?)```/i)?.[1], body,
    body.includes('[') && body.includes(']') ? body.slice(body.indexOf('['), body.lastIndexOf(']') + 1) : '']) {
    if (!candidate) continue;
    try { parsed = JSON.parse(candidate); break; } catch { /* try the next supported representation */ }
  }
  const parts = parsed && typeof parsed === 'object' ? (Array.isArray(parsed) ? parsed : [parsed])
    .filter(entry => ['text', 'offline_text', 'narration'].includes(entry?.type || 'text') && typeof entry?.content === 'string')
    .map(entry => entry.content.trim()).filter(Boolean) : [body];
  const messages = parts.flatMap(part => {
    const chars = Array.from(part);
    const chunks = [];
    for (let offset = 0; offset < chars.length; offset += 1800) chunks.push(chars.slice(offset, offset + 1800).join(''));
    return chunks;
  });
  if (!messages.length) throw new Error('这次回复没有能发到微信的文字。');
  return messages;
}
