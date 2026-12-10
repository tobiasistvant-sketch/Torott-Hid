/* Anonymous reflection delivery to the teacher's Apps Script web app. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TorottHidFeedback = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const ENDPOINT = 'https://script.google.com/macros/s/AKfycbzBBzx3mz_PoUGKJDiYaylw5Y-9Rly4FiHa4cwAjqKp4Lww-RsD1RXZ6bHX3GQ1ZrE1Bg/exec';
  const TIMEOUT_MS = 15000;

  function buildPayload({ sessionId, ending, answers, rating, decisions, version }) {
    const [reflection1, reflection2, reflection3] = answers;
    const decisionPath = Object.entries(decisions).map(([scene, answer]) => 'J' + scene + '-' + answer).join(' → ');
    return { sessionId, ending, reflection1, reflection2, reflection3, rating: rating ?? '', decisionPath, version };
  }

  async function submit(payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (!response.ok) throw new Error('Reflection submission returned HTTP ' + response.status);
      const result = await response.json();
      if (result?.success !== true) throw new Error('Reflection submission was not acknowledged.');
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({ buildPayload, submit });
});
