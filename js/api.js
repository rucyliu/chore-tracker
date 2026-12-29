/**
 * GAS API 呼叫封裝、同步指示、Toast 與按鈕防重入鎖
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

function setSyncing(isSyncing) {
  const btn = document.getElementById('manualRefreshBtn');
  if (btn) btn.classList.toggle('is-spinning', isSyncing);
  const status = document.getElementById('syncStatus');
  if (status) status.textContent = isSyncing ? '資料同步中' : '';
}

const TOAST_ICONS = {
  success: 'fa-solid fa-check',
  warn: 'fa-solid fa-circle-exclamation',
  error: 'fa-solid fa-circle-xmark',
  info: 'fa-solid fa-circle-info'
};

function showToast(message, type, durationMs) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const kind = TOAST_ICONS[type] ? type : 'info';
  const toast = document.createElement('div');
  toast.className = 'toast toast-' + kind;
  const icon = document.createElement('i');
  icon.className = TOAST_ICONS[kind];
  icon.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.textContent = message;
  toast.append(icon, text);
  container.appendChild(toast);
  // 同時最多保留 3 則
  while (container.children.length > 3) container.firstElementChild.remove();
  toast.getBoundingClientRect(); // 觸發重排，讓進場動畫生效
  toast.classList.add('show');
  setTimeout(function () {
    toast.classList.remove('show');
    setTimeout(function () { toast.remove(); }, 250);
  }, durationMs || 3000);
}

async function withButtonLock(buttonEl, asyncTask) {
  if (!buttonEl || buttonEl.disabled) return;
  const originalHtml = buttonEl.innerHTML;
  const isIconOnly = buttonEl.matches('.btn-ghost-icon, .icon-btn');
  buttonEl.disabled = true;
  buttonEl.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i>' + (isIconOnly ? '' : ' 處理中...');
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

  if (isSilent) {
    activeSilentSyncCount++;
    setSyncing(true);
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
      if (activeSilentSyncCount === 0) setSyncing(false);
    }
  }
}
