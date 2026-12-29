'use strict';
// Minimal client for the optional AI moderation requests.
module.exports = async (system, content) => {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'claude-sonnet-5-5',
      max_tokens: 2000,
      system,
      messages: [{ role: 'user', content }],
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error?.message);
  return d.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join(' ')
    .trim();
};
