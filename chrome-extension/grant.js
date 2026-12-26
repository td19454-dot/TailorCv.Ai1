// The one-time Allow window (src/agent/access.js). Chrome asks for optional
// access only from a click in one of the extension's own pages, never from a
// script inside a website, which is why this is a page of its own.

(function () {
  'use strict';

  const BROAD = { origins: ['<all_urls>'] };
  const tabId = Number(new URLSearchParams(location.search).get('tab'));
  const result = document.getElementById('result');

  function tell(granted) {
    return chrome.runtime.sendMessage({ type: 'AGENT_GRANTED', tabId, granted }).catch(() => null);
  }

  document.getElementById('allow').addEventListener('click', async () => {
    let granted = false;
    try {
      // Called inside the click: the request needs the person's gesture.
      granted = await chrome.permissions.request(BROAD);
    } catch (e) {
      granted = false;
    }
    await tell(granted);
    result.className = `result ${granted ? 'ok' : 'no'}`;
    result.textContent = granted
      ? 'Allowed. Go back to the job and start the agent.'
      : 'Not allowed. Autofill still works on the major job sites.';
    if (granted) setTimeout(() => window.close(), 900);
  });

  document.getElementById('later').addEventListener('click', async () => {
    await tell(false);
    window.close();
  });
})();
