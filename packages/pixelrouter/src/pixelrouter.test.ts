import assert from 'node:assert/strict';
import { test } from 'vitest';
import { PixelRouterProvider } from './index.js';
import { generate } from './media.js';

const key = 'pr_test_' + '0'.repeat(48);
const id = 'gen_00000000-0000-0000-0000-000000000000';
const input = { type: 'video', prompt: 'A lake at dawn' } as const;
const quote = { type: 'video', model: 'example/model', cost_usd: 1, sandbox: true };
const balance = { available_usd: 2, frozen: false, sandbox: true };
const pending = { ...quote, status: 'pending', id };
const done = { ...pending, status: 'completed', output: '/media/sample.mp4' };

function fixture(...rows: unknown[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const request: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const row = rows.shift();
    if (row instanceof Error) throw row;
    return Response.json(row);
  };
  return { calls, run: () => generate(input, { key, limit: 2, request, pause: async () => {} }) };
}
test('Auto pins the model and polls a single job', async () => {
  const { run, calls } = fixture(quote, quote, balance, pending, done);
  const result = await run();
  assert.equal(result.url, 'https://pixelrouter.ai/media/sample.mp4');
  assert.equal(result.costUsd, 0);
  const submit = calls[3].init!;
  assert.equal(JSON.parse(String(submit.body)).model, quote.model);
  assert.equal(JSON.parse(String(submit.body)).max_cost, 1);
  assert.ok(new Headers(submit.headers).get('Idempotency-Key'));
  assert.equal(calls[4].url, 'https://pixelrouter.ai/v1/generations/' + id);
});
test('rejects a higher price, mode mismatch or frozen balance before submission', async () => {
  for (const rows of [
    [quote, { ...quote, cost_usd: 1.1 }],
    [{ ...quote, sandbox: false }],
    [quote, quote, { ...balance, frozen: true }],
  ]) {
    const { run, calls } = fixture(...rows);
    await assert.rejects(run);
    assert.ok(!calls.some((c) => c.url.endsWith('/generations')));
  }
});
test('never repeats submission on timeout, failure or a changed receipt', async () => {
  for (const final of [
    new Error('timeout'),
    { ...pending, status: 'failed' },
    { ...done, id: id + 'a' },
    { ...done, output: 'https://example.org/file' },
  ]) {
    const { run, calls } = fixture(quote, quote, balance, pending, final);
    await assert.rejects(run);
    assert.equal(calls.filter((c) => c.url.endsWith('/generations')).length, 1);
  }
});

for (const type of ['image', 'video']) {
  test('returns a credential-free ' + type + ' stream', async () => {
    const mime = type === 'image' ? 'image/png' : 'video/mp4';
    const rows = [{ ...quote, type }, { ...quote, type }, balance, { ...done, type }];
    const provider = new PixelRouterProvider({
      apiKey: key,
      imageLimitUsd: 1,
      videoLimitUsd: 2,
      request: async (url, init) => {
        if (rows.length) return Response.json(rows.shift());
        assert.ok(String(url).startsWith('https://pixelrouter.ai/media/'));
        assert.equal(init?.headers, undefined);
        assert.equal(init?.redirect, 'error');
        return new Response('media', { headers: { 'content-type': mime } });
      },
    });
    const args = { operation: type + '.generate', params: { prompt: 'lake' }, config: {} };
    assert.equal((await provider.estimateCost(args)).costUsd, 0);
    const result = await provider.execute(args);
    assert.equal(result.mimeType, mime);
    assert.equal(await new Response(result.data as ReadableStream).text(), 'media');
    await assert.rejects(
      provider.execute({ ...args, params: { prompt: 'lake', image_data: 'ref' } })
    );
    await assert.rejects(provider.execute({ ...args, operation: 'image.edit' }));
  });
}

test('live estimates use the cap and execution needs a trusted output host', async () => {
  const provider = new PixelRouterProvider({
    apiKey: 'pr_live_' + '0'.repeat(64),
    imageLimitUsd: 0.25,
    videoLimitUsd: 2,
  });
  const input = { operation: 'image.generate', params: { prompt: 'lake' }, config: {} };
  assert.equal((await provider.estimateCost(input)).costUsd, 0.25);
  await assert.rejects(provider.execute(input), /trusted output hosts/);
  await assert.rejects(provider.execute({ ...input, params: {} }), /Missing prompt/);
});
