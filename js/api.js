/**
 * GAS API 呼叫封裝、右上背景同步指示、Toast 與按鈕防重入鎖
 */

let activeSilentSyncCount = 0;
let lastSyncAt = 0;

function getLiffIdTokenSafe() {
  if (typeof liff === 'undefined' || !liff.getIDToken) return '';
  try {
    return liff.getIDToken() || '';
  } catch (e) {
    return '';
  }
}

function getLiffAccessTokenSafe() {
  if (typeof liff === 'undefined' || !liff.getAccessToken) return '';
  try {
    return liff.getAccessToken() || '';
  } catch (e) {
    return '';
  }
}

function showSyncPill(show, text) {
  const pill = document.getElementById('syncPill');
  const label = document.getElementById('syncPillText');
  if (!pill) return;
  if (show) {
    if (label && text) label.textContent = text;
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}

function showToast(message, durationMs) {
  const toastEl = document.getElementById('toastBox');
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastEl._hideTimer);
  toastEl._hideTimer = setTimeout(function () {
    toastEl.classList.remove('show');
  }, durationMs || 3000);
}

async function withButtonLock(buttonEl, asyncTask) {
  if (!buttonEl || buttonEl.disabled) return;
  const originalHtml = buttonEl.innerHTML;
  buttonEl.disabled = true;
  buttonEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 處理中...';
  try {
    return await asyncTask();
  } finally {
    buttonEl.disabled = false;
    buttonEl.innerHTML = originalHtml;
  }
}

async function callGasApi(action, payload, options) {
  const opts = options || {};
  const isSilent = Boolean(opts.silent);
  const refreshBtn = document.getElementById('manualRefreshBtn');

  if (isSilent) {
    activeSilentSyncCount++;
    showSyncPill(true, '狀態更新同步中...');
    if (refreshBtn) refreshBtn.querySelector('i').classList.add('fa-spin');
  }

  try {
    const res = await fetch(APP_CONFIG.GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: action,
        idToken: getLiffIdTokenSafe(),
        accessToken: getLiffAccessTokenSafe(),
        payload: payload || {}
      })
    });

    if (!res.ok) {
      throw new Error('伺服器連線異常 (HTTP ' + res.status + ')');
    }

    const json = await res.json();
    if (!json.ok) {
      const err = new Error((json.error && json.error.message) || '操作失敗');
      err.code = (json.error && json.error.code) || 'API_ERROR';
      throw err;
    }

    lastSyncAt = Date.now();
    return json.data;
  } finally {
    if (isSilent) {
      activeSilentSyncCount = Math.max(0, activeSilentSyncCount - 1);
      if (activeSilentSyncCount === 0) {
        showSyncPill(false);
        if (refreshBtn) refreshBtn.querySelector('i').classList.remove('fa-spin');
      }
    }
  }
}
