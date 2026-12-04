(() => {
  const labels = {
    online: 'متصل',
    offline: 'غير متصل — العمل محفوظ على الجهاز',
    syncing: 'جارٍ مزامنة التغييرات…',
    pending: 'تغييرات معلّقة للمزامنة',
    synced: 'تمت المزامنة',
    auth: 'تحتاج المزامنة إلى تسجيل الدخول من جديد',
    error: 'تعذر مزامنة بعض التغييرات'
  };

  let badge;
  let lastPending = 0;

  function ensureBadge() {
    if (badge) return badge;
    badge = document.createElement('div');
    badge.className = 'offline-status online';
    badge.setAttribute('role', 'status');
    badge.setAttribute('aria-live', 'polite');
    badge.innerHTML = '<span class="offline-status-dot" aria-hidden="true"></span><span class="offline-status-text"></span><button type="button" class="offline-sync-button" hidden>مزامنة الآن</button>';
    document.body.appendChild(badge);
    badge.querySelector('button').addEventListener('click', requestSync);
    return badge;
  }

  function render(state = navigator.onLine ? 'online' : 'offline', pending = lastPending) {
    lastPending = Number(pending) || 0;
    const element = ensureBadge();
    let key = state;
    if (!navigator.onLine) key = 'offline';
    else if (state === 'idle' && lastPending) key = 'pending';
    element.className = `offline-status ${key}`;
    element.querySelector('.offline-status-text').textContent = lastPending
      ? `${labels[key] || labels.pending} (${lastPending})`
      : (labels[key] || labels.online);
    element.querySelector('button').hidden = !navigator.onLine || !lastPending || key === 'syncing';
  }

  function requestSync() {
    render('syncing', lastPending);
    navigator.serviceWorker?.controller?.postMessage({ type: 'SYNC_NOW' });
  }

  function registerMessageListener() {
    navigator.serviceWorker?.addEventListener('message', (event) => {
      if (event.data?.type !== 'SYNC_STATUS') return;
      const state = event.data.state === 'auth-required' ? 'auth' : event.data.state === 'server-error' ? 'error' : event.data.state;
      render(state, event.data.pending);
    });
  }

  window.addEventListener('online', requestSync);
  window.addEventListener('offline', () => render('offline', lastPending));
  window.addEventListener('load', () => {
    ensureBadge();
    render(navigator.onLine ? 'online' : 'offline');
    registerMessageListener();
    navigator.serviceWorker?.ready.then((registration) => {
      registration.active?.postMessage({ type: 'GET_SYNC_STATUS' });
      if (navigator.onLine) requestSync();
    }).catch(() => {});
  });
})();
