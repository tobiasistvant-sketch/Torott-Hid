'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Feedback = require('../js/feedback.js');

const payload = Feedback.buildPayload({
  sessionId: 'anon-session',
  ending: 'R3',
  answers: ['Első válasz', 'Második válasz', 'Harmadik válasz'],
  decisions: { 3: 'B', 1: 'C', 2: 'A', 4: 'D', 6: 'C', 5: 'B' },
  version: '1.3.0'
});

test('A reflexió pontosan a tanári adatfogadó anonim mezőit tartalmazza', () => {
  assert.deepEqual(payload, {
    sessionId: 'anon-session',
    ending: 'R3',
    reflection1: 'Első válasz',
    reflection2: 'Második válasz',
    reflection3: 'Harmadik válasz',
    rating: '',
    decisionPath: 'J1-C → J2-A → J3-B → J4-D → J5-B → J6-C',
    version: '1.3.0'
  });
});

test('A reflexió olvasható CORS-választ vár az egyszerű POST után', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true }));
  await Feedback.submit(payload);
  assert.equal(fetch.mock.callCount(), 1);
  const [endpoint, request] = fetch.mock.calls[0].arguments;
  assert.match(endpoint, /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/);
  assert.equal(request.method, 'POST');
  assert.equal(request.mode, 'cors');
  assert.equal(request.credentials, 'omit');
  assert.equal(request.redirect, 'follow');
  assert.equal(request.headers['Content-Type'], 'text/plain;charset=UTF-8');
  assert.deepEqual(JSON.parse(request.body), payload);
});

test('A HTTP-hiba, az olvashatatlan válasz és a visszautasítás hibának számít', async t => {
  const fetch = t.mock.method(globalThis, 'fetch');
  for (const response of [
    Response.error(),
    Response.json({ success: true }, { status: 500 }),
    new Response('<html>Bejelentkezés</html>'),
    Response.json({ success: false }),
    Response.json({ success: 'true' })
  ]) {
    fetch.mock.mockImplementation(async () => response);
    await assert.rejects(Feedback.submit(payload));
  }
});
