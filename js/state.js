/**
 * 前端狀態管理與格式輔助工具
 */

const EDITABLE_WINDOW_MS = 12 * 3600 * 1000;
const NICKNAME_MAX_LENGTH = 12;

const AppState = {
  initData: null,
  activeTab: 'todo',
  todoCategory: 'all',
  libraryCategory: 'all',
  librarySearch: '',
  showInactive: false,
  recordView: 'ledger',
  ledgerFilter: 'ALL',
  ledgerItems: [],
  ledgerPage: 0,
  ledgerStats: null,
  ledgerLoaded: false,
  ledgerRequestId: 0,
  serverTimeOffsetMs: 0,
  // 已選取的待辦項目 taskId
  selectedTaskIds: new Set(),
  // 各可收合區塊的展開狀態（背景同步重繪時沿用）
  openSections: {
    overdue: true,
    today: true,
    upcoming: false,
    unscheduled: true,
    editable: false,
    family: false,
    rewards: true,
    cleaning: true,
    washing: true,
    maintenance: true,
    mimi: true,
    other: true
  },
  // 長清單是否已顯示全部
  expandedLists: {}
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

function getRemainingEditMs(log) {
  const createdMs = new Date(log.createdAt).getTime();
  return isNaN(createdMs) ? 0 : createdMs + EDITABLE_WINDOW_MS - getServerNowMs();
}

function isLogEditable(log) {
  return log.status === 'PENDING' && getRemainingEditMs(log) > 0;
}

function formatEditableText(log) {
  return '可編輯（剩 ' + Math.min(12, Math.ceil(getRemainingEditMs(log) / 3600000)) + 'h）';
}

function escapeHtml(str) {
  return String(str === undefined || str === null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isAdminUser() {
  return AppState.initData.currentUser.role === 'admin';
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
