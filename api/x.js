const R = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const RT = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const TG = process.env.TG_TOKEN;
const CHAT = process.env.TG_CHAT;

const cmd = async (...args) => {
  const r = await fetch(R, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RT, 'Content-Type': 'application/json' },
    body: JSON.stringify(args.map(String))
  });
  return (await r.json()).result;
};

const tg = async (m, body) => {
  const r = await fetch('https://api.telegram.org/bot' + TG + '/' + m, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return r.json();
};

const dec = s => Buffer.from(String(s || ''), 'base64').toString('utf8');

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');

  const a = req.query.a;
  const b = req.body || {};

  try {
    if (a === 's') {
      const payload = { chat_id: CHAT, parse_mode: 'HTML', text: dec(b.d) };
      if (b.b) {
        payload.reply_markup = { inline_keyboard: [[
          { text: '✅ Approve', callback_data: 'ok:' + b.r },
          { text: '❌ Reject', callback_data: 'bad:' + b.r }
        ]] };
      }
      const r = await tg('sendMessage', payload);
      return res.end(JSON.stringify(r.ok ? { ok: true, m: r.result.message_id } : { ok: false }));
    }

    if (a === 'u') {
      const rid = String(req.query.r || '');
      const off = Number((await cmd('GET', 'off')) || 0);

      const r = await tg('getUpdates', {
        offset: off + 1,
        timeout: 0,
        allowed_updates: ['callback_query']
      });

      if (r.ok) {
        let max = off;
        for (const u of r.result) {
          max = Math.max(max, u.update_id);
          const cq = u.callback_query;
          if (cq && cq.data) {
            const part = cq.data.split(':')[1] || '';
            await cmd('RPUSH', 'q:' + part, JSON.stringify({
              i: cq.id,
              k: cq.data.startsWith('ok') ? 1 : 0
            }));
          }
        }
        if (max !== off) await cmd('SET', 'off', max);
      }

      const raw = (await cmd('LRANGE', 'q:' + rid, 0, -1)) || [];
      await cmd('DEL', 'q:' + rid);
      return res.end(JSON.stringify(raw.map(x => JSON.parse(x))));
    }

    if (a === 'n') {
      const r = await tg('answerCallbackQuery', {
        callback_query_id: b.i,
        text: b.k ? 'Approved' : 'Rejected'
      });
      return res.end(JSON.stringify({ ok: !!r.ok }));
    }

    if (a === 'e') {
      const r = await tg('editMessageText', {
        chat_id: CHAT,
        message_id: b.m,
        parse_mode: 'HTML',
        text: dec(b.d)
      });
      return res.end(JSON.stringify({ ok: !!r.ok }));
    }

    res.end(JSON.stringify({ ok: false }));
  } catch (e) {
    res.status(200).end(JSON.stringify({ ok: false }));
  }
}
