/**
 * 前端狀態管理與格式輔助工具
 */

const AppState = {
  initData: null,
  activeTab: 'todo',
  todoCategory: 'all',
  libraryCategory: 'all',
  librarySearch: '',
  showInactive: false,
  activeSubtab: 'ledger',
  ledgerFilter: 'ALL',
  ledgerItems: [],
  ledgerLoaded: false,
  serverTimeOffsetMs: 0
};

function setInitData(data) {
  AppState.initData = data;
  if (data && data.stats && data.stats.serverNowIso) {
    const serverMs = new Date(data.stats.serverNowIso).getTime();
    if (!isNaN(serverMs)) {
      AppState.serverTimeOffsetMs = serverMs - Date.now();
    }
  }
}

function getServerNowMs() {
  return Date.now() + AppState.serverTimeOffsetMs;
}

function formatRemainingLockText(createdAtIso) {
  const createdMs = new Date(createdAtIso).getTime();
  if (isNaN(createdMs)) return '';
  const remainMs = (createdMs + 12 * 3600 * 1000) - getServerNowMs();
  if (remainMs <= 0) return '即將自動歸戶';
  const totalMin = Math.ceil(remainMs / 60000);
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hrs > 0) return '剩餘 ' + hrs + ' 小時 ' + mins + ' 分歸戶';
  return '剩餘 ' + mins + ' 分歸戶';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTaskMap() {
  const map = {};
  const tasks = (AppState.initData && AppState.initData.tasks) || [];
  tasks.forEach(function (t) {
    map[t.taskId] = t;
  });
  return map;
}

function getUserMap() {
  const map = {};
  const members = (AppState.initData && AppState.initData.familySummary) || [];
  members.forEach(function (m) {
    map[m.userId] = m;
  });
  return map;
}
