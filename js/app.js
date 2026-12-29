/**
 * 主應用程式進入點：身分門禁、背景靜默同步與 3 頁籤互動邏輯
 */

const TAB_META = {
  todo: { kicker: 'TO-DO', title: '待辦' },
  points: { kicker: 'POINTS', title: '點數與紀錄' },
  library: { kicker: 'LIBRARY', title: '項目庫' }
};
const CATEGORIES = [
  { key: 'cleaning', label: '打掃類', shortLabel: '打掃', icon: 'fa-solid fa-broom', cardClass: 'card--cat-a', tagClass: 'tag-cat-a', progressClass: 'progress-seg--a' },
  { key: 'washing', label: '清洗類', shortLabel: '清洗', icon: 'fa-solid fa-soap', cardClass: 'card--cat-c', tagClass: 'tag-cat-c', progressClass: 'progress-seg--c' },
  { key: 'maintenance', label: '物品更換類', shortLabel: '更換', icon: 'fa-solid fa-arrows-rotate', cardClass: 'card--cat-b', tagClass: 'tag-cat-b', progressClass: 'progress-seg--b' },
  { key: 'mimi', label: '米米類', shortLabel: '米米', icon: 'fa-solid fa-dog', cardClass: 'card--cat-d', tagClass: 'tag-cat-d', progressClass: 'progress-seg--d' },
  { key: 'other', label: '其他', shortLabel: '其他', icon: 'fa-solid fa-box-open', cardClass: 'card--cat-e', tagClass: 'tag-cat-e', progressClass: 'progress-seg--e' }
];
const TODO_SECTION_KEYS = ['overdue', 'today', 'upcoming', 'unscheduled', 'editable'];
const LONG_LIST_LIMIT = 5;

function getCategoryMeta(key) {
  return CATEGORIES.find(function (c) { return c.key === key; }) || CATEGORIES[CATEGORIES.length - 1];
}

let runningRefresh = null;
let refreshQueued = false;
let modalReturnFocus = null;

(async function bootstrapApp() {
  bindStaticEvents();

  try {
    await liff.init({ liffId: APP_CONFIG.LIFF_ID });
    if (!liff.isLoggedIn()) {
      liff.login();
      return;
    }

    // 維持載入畫面，直到後端驗證通過才進入
    enterMainApp(await callGasApi('getInitData', {}));
  } catch (err) {
    if (err && err.code === 'NEED_PASSCODE') {
      byId('loadingOverlay').classList.add('hidden');
      byId('passcodeView').classList.remove('hidden');
      return;
    }
    byId('loadingOverlay').classList.remove('is-spinning');
    byId('loadingIcon').className = 'fa-solid fa-circle-exclamation';
    byId('loadingText').textContent = '身分驗證或載入失敗：' + (err.message || '請稍後重試');
  }
})();

function byId(id) {
  return document.getElementById(id);
}

function enterMainApp(data) {
  setInitData(data);
  byId('loadingOverlay').classList.add('hidden');
  byId('passcodeView').classList.add('hidden');
  byId('appShell').classList.remove('hidden');
  renderAll();
}

/**
 * 背景靜默同步。同步進行中再次呼叫時會排入下一輪，確保寫入後一定取得最新資料
 */
function refreshInBackground() {
  if (!AppState.initData) return Promise.resolve();
  refreshQueued = true;
  if (!runningRefresh) {
    runningRefresh = (async function () {
      while (refreshQueued) {
        refreshQueued = false;
        await syncOnce();
      }
    })().finally(function () { runningRefresh = null; });
  }
  return runningRefresh;
}

async function syncOnce() {
  try {
    setInitData(await callGasApi('getInitData', {}, { silent: true }));
    // 餘額可能已變動，點數明細需重新取得
    AppState.ledgerLoaded = false;
    renderAll();
    loadLedgerIfVisible();
  } catch (err) {
    // 背景同步失敗時不強制登出，僅輕提示
    showToast('背景同步暫時失敗：' + (err.message || '請稍後重試'), 'warn');
  }
}

/**
 * 執行寫入操作並以 Toast 回報錯誤；成功時回傳結果，失敗時回傳 null
 */
async function runWrite(button, action, payload, fallbackMessage) {
  let result = null;
  await withButtonLock(button, async function () {
    try {
      result = await callGasApi(action, payload);
    } catch (err) {
      showToast(err.message || fallbackMessage, 'error');
    }
  });
  return result;
}

/* ================= 事件綁定 ================= */

function bindChipGroup(containerId, onChange) {
  const container = byId(containerId);
  container.addEventListener('click', function (e) {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    container.querySelectorAll('.chip').forEach(function (c) {
      c.setAttribute('aria-pressed', String(c === chip));
    });
    onChange(chip.dataset.value);
  });
}

function bindStaticEvents() {
  byId('passcodeForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const code = byId('passcodeInput').value.trim();
    if (!code) return;
    const data = await runWrite(byId('passcodeSubmitBtn'), 'verifyPasscode', { passcode: code }, '通關碼驗證失敗');
    if (data) {
      showToast('驗證成功，歡迎加入家庭！', 'success');
      enterMainApp(data);
    }
  });

  byId('manualRefreshBtn').addEventListener('click', refreshInBackground);
  byId('userPill').addEventListener('click', openNicknameModal);
  byId('editNicknameBtn').addEventListener('click', openNicknameModal);
  byId('addTaskBtn').addEventListener('click', function () { openTaskModal(null); });
  byId('jumpToRewardsBtn').addEventListener('click', function () {
    setSectionOpen('rewards', true);
    switchMainTab('points');
  });
  byId('batchCheckinBtn').addEventListener('click', submitBatchCheckin);
  byId('claimAllRewardsBtn').addEventListener('click', function () {
    claimRewards(this, 'claimAllRewards', {});
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && AppState.initData && Date.now() - lastSyncAt > 15000) {
      refreshInBackground();
    }
  });

  document.querySelectorAll('.bottom-nav .nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () { switchMainTab(btn.dataset.tab); });
  });

  bindChipGroup('todoCategoryFilter', function (value) {
    AppState.todoCategory = value;
    // 切換篩選時清除選取，避免送出畫面上看不到的項目
    AppState.selectedTaskIds.clear();
    renderTodoTab();
  });
  bindChipGroup('libraryCategoryFilter', function (value) {
    AppState.libraryCategory = value;
    renderLibraryTab();
  });
  bindChipGroup('ledgerFilter', function (value) {
    AppState.ledgerFilter = value;
    AppState.ledgerLoaded = false;
    loadPointLedger(1);
  });

  byId('librarySearchInput').addEventListener('input', function (e) {
    AppState.librarySearch = e.target.value.trim().toLowerCase();
    renderLibraryTab();
  });
  byId('showInactiveToggle').addEventListener('change', function (e) {
    AppState.showInactive = e.target.checked;
    renderLibraryTab();
  });

  byId('recordViewSwitch').addEventListener('click', function (e) {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    AppState.recordView = btn.dataset.view;
    this.querySelectorAll('.seg-btn').forEach(function (b) {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-pressed', String(b === btn));
    });
    byId('view-ledger').classList.toggle('hidden', AppState.recordView !== 'ledger');
    byId('view-history').classList.toggle('hidden', AppState.recordView !== 'history');
    loadLedgerIfVisible();
  });
  byId('ledgerMoreBtn').addEventListener('click', function () {
    withButtonLock(this, function () { return loadPointLedger(AppState.ledgerPage + 1); });
  });

  byId('toggleAllSectionsBtn').addEventListener('click', function () {
    const open = !areAllTodoSectionsOpen();
    TODO_SECTION_KEYS.forEach(function (key) { setSectionOpen(key, open); });
    updateToggleAllLabel();
  });
  byId('toggleAllLibrarySectionsBtn').addEventListener('click', function () {
    const open = !areAllLibrarySectionsOpen();
    CATEGORIES.forEach(function (c) {
      if (byId('collapse-' + c.key)) setSectionOpen(c.key, open);
    });
    updateToggleAllLibraryLabel();
  });

  // 清單內容會重繪，統一由主內容區代理事件
  document.querySelector('.app-main').addEventListener('click', handleMainClick);

  byId('modalCloseBtn').addEventListener('click', closeModal);
  byId('modalBackdrop').addEventListener('click', function (e) {
    if (e.target.id === 'modalBackdrop') closeModal();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && byId('modalBackdrop').classList.contains('is-open')) closeModal();
  });

  // 每分鐘更新剩餘時數；有紀錄滿 12 小時時向後端取得結算結果
  setInterval(function () {
    if (!AppState.initData || document.visibilityState !== 'visible') return;
    renderEditableSection();
    renderCheckinHistory();
    const hasExpired = AppState.initData.recentLogs.some(function (l) {
      return l.status === 'PENDING' && !isLogEditable(l);
    });
    if (hasExpired) refreshInBackground();
  }, 60000);
}

function handleMainClick(e) {
  const collapseBtn = e.target.closest('[data-collapse]');
  if (collapseBtn) {
    const key = collapseBtn.dataset.collapse;
    setSectionOpen(key, !AppState.openSections[key]);
    updateToggleAllLabel();
    updateToggleAllLibraryLabel();
    return;
  }

  const actionBtn = e.target.closest('[data-action]');
  if (actionBtn) {
    const id = actionBtn.dataset.id;
    switch (actionBtn.dataset.action) {
      case 'task-detail': openTaskDetailModal(id); break;
      case 'view-log-note': openLogNoteModal(id); break;
      case 'checkin': openCheckinModal(id); break;
      case 'edit-task': openTaskModal(id); break;
      case 'edit-log': openEditLogModal(id); break;
      case 'delete-log': openDeleteLogModal(id); break;
      case 'skip-points': openSkipPointsModal(id); break;
      case 'restore-points': restorePoints(actionBtn, id); break;
      case 'claim': claimRewards(actionBtn, 'claimReward', { rewardId: id }); break;
      case 'show-rest':
        AppState.expandedLists[id] = !AppState.expandedLists[id];
        renderTodoTab();
        break;
    }
    return;
  }

  const row = e.target.closest('.list-item--select');
  if (row) toggleTaskSelection(row);
}

function switchMainTab(tabName) {
  AppState.activeTab = tabName;
  document.querySelectorAll('.bottom-nav .nav-item').forEach(function (b) {
    const isActive = b.dataset.tab === tabName;
    b.classList.toggle('active', isActive);
    if (isActive) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  Object.keys(TAB_META).forEach(function (name) {
    byId('tab-' + name).classList.toggle('active', name === tabName);
  });
  byId('headerKicker').textContent = TAB_META[tabName].kicker;
  byId('headerTitle').textContent = TAB_META[tabName].title;
  window.scrollTo(0, 0);
  updateActionBars();
  loadLedgerIfVisible();
}

function updateActionBars() {
  const showTodo = AppState.activeTab === 'todo' && AppState.selectedTaskIds.size > 0;
  const showLibrary = AppState.activeTab === 'library';
  byId('selectedCount').textContent = String(AppState.selectedTaskIds.size);
  byId('todoActionBar').classList.toggle('hidden', !showTodo);
  byId('libraryActionBar').classList.toggle('hidden', !showLibrary);
  byId('appShell').classList.toggle('has-action-bar', showTodo || showLibrary);
}

function renderAll() {
  if (!AppState.initData) return;
  const nickname = AppState.initData.currentUser.displayName;
  byId('userPillName').textContent = nickname;
  byId('userPill').setAttribute('aria-label', '修改暱稱，目前為 ' + nickname);
  byId('libraryNickname').textContent = nickname;
  renderTodoTab();
  renderPointsTab();
  renderLibraryTab();
}

/* ================= 共用元件 ================= */

function setSectionOpen(key, isOpen) {
  AppState.openSections[key] = isOpen;
  const panel = byId('collapse-' + key);
  const btn = document.querySelector('[data-collapse="' + key + '"]');
  if (panel) panel.classList.toggle('is-open', isOpen);
  if (btn) btn.setAttribute('aria-expanded', String(isOpen));
}

function renderCollapsibleCard(options) {
  const isOpen = AppState.openSections[options.key];
  return '<section class="card ' + (options.cardClass || '') + '">'
    + '<h2 class="card-heading"><button type="button" class="card-head" data-collapse="' + options.key + '"'
    + ' aria-expanded="' + isOpen + '" aria-controls="collapse-' + options.key + '">'
    + '<span class="card-title"><i class="' + options.icon + '" aria-hidden="true"></i> ' + options.title
    + (options.showDot ? ' <span class="dot" role="img" aria-label="有可編輯的紀錄"></span>' : '') + '</span>'
    + '<span class="head-side"><span class="tag ' + (options.tagClass || '') + '">' + options.count + '</span>'
    + '<i class="fa-solid fa-chevron-down chevron" aria-hidden="true"></i></span>'
    + '</button></h2>'
    + '<div id="collapse-' + options.key + '" class="collapse' + (isOpen ? ' is-open' : '') + '"><div>' + options.body + '</div></div>'
    + '</section>';
}

function renderEmpty(icon, text) {
  return '<div class="empty-state"><i class="' + icon + '" aria-hidden="true"></i>' + escapeHtml(text) + '</div>';
}

function renderCategoryTag(task) {
  const cat = getCategoryMeta(task.category);
  return '<span class="tag ' + cat.tagClass + '">' + cat.shortLabel + '</span>';
}

/**
 * 累積次數進度：只顯示次數與禮物圖示，不透露獎勵點數
 */
function renderMilestoneProgress(task) {
  if (!task.hasMilestone) return '';
  const p = AppState.initData.myProgress[task.taskId] || { cycleCount: 0, pendingCount: 0 };
  const pct = Math.min(100, Math.round((p.cycleCount / task.milestoneCount) * 100));
  const cat = getCategoryMeta(task.category);
  return '<span class="item-progress">'
    + '<span class="progress" role="progressbar" aria-label="累積次數" aria-valuenow="' + p.cycleCount + '" aria-valuemin="0" aria-valuemax="' + task.milestoneCount + '">'
    + '<span class="progress-seg ' + cat.progressClass + '" style="width:' + pct + '%"></span></span>'
    + '<span>' + p.cycleCount + ' / ' + task.milestoneCount + ' 次</span><i class="fa-solid fa-gift" aria-hidden="true"></i>'
    + (p.pendingCount > 0 ? '<span>另有 ' + p.pendingCount + ' 筆確認中</span>' : '')
    + '</span>';
}

/**
 * 打卡紀錄列（12 小時內可編輯紀錄與打卡歷史共用）
 */
function renderLogItem(log, taskMap, userMap) {
  const task = taskMap[log.taskId] || { name: '已移除的項目' };
  const member = userMap[log.userId] || { displayName: '成員' };
  const admin = isAdminUser();
  const editable = isLogEditable(log);
  const isMine = log.userId === AppState.initData.currentUser.userId;
  const id = escapeHtml(log.logId);

  let status = editable ? '<span class="tag tag-accent">' + formatEditableText(log) + '</span>' : '';
  if (log.note) {
    status += '<button type="button" class="btn btn-sm" data-action="view-log-note" data-id="' + id + '"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i> 備註</button>';
  }
  if (admin && log.skipPoints) status += '<span class="tag">不計點</span>';
  if (admin && editable) {
    status += log.skipPoints
      ? '<button type="button" class="btn btn-sm" data-action="restore-points" data-id="' + id + '">復原</button>'
      : '<button type="button" class="btn btn-sm" data-action="skip-points" data-id="' + id + '">不計點</button>';
  }

  let side = '';
  if (editable && isMine) {
    side = '<button type="button" class="btn-ghost-icon" data-action="edit-log" data-id="' + id + '" aria-label="編輯「' + escapeHtml(task.name) + '」紀錄"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>'
      + '<button type="button" class="btn-ghost-icon danger" data-action="delete-log" data-id="' + id + '" aria-label="刪除「' + escapeHtml(task.name) + '」紀錄"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>';
  } else if (!editable) {
    side = '<i class="fa-regular fa-circle-check done-check" role="img" aria-label="已完成"></i>';
  }

  return '<li class="list-item"><div class="item-main">'
    + '<span class="item-title">' + escapeHtml(task.name) + '</span>'
    + '<div class="item-meta"><span>' + escapeHtml(member.displayName) + '</span><span>完成日 ' + escapeHtml(log.completedDate) + '</span></div>'
    + (admin && log.skipPointsNote ? '<div class="item-meta">內部備註：' + escapeHtml(log.skipPointsNote) + '</div>' : '')
    + (status ? '<div class="item-meta">' + status + '</div>' : '')
    + '</div>' + (side ? '<div class="item-actions">' + side + '</div>' : '') + '</li>';
}

/* ================= 頁籤 1：待辦 ================= */

function renderTodoTab() {
  const data = AppState.initData;
  const rewardCount = data.unclaimedRewards.length;
  byId('rewardNoticeBanner').classList.toggle('hidden', rewardCount === 0);
  byId('rewardBannerMsg').textContent = '你有 ' + rewardCount + ' 筆累積次數獎勵可領取';

  const todayYmd = data.stats.today;
  const doneTodayIds = new Set();
  data.recentLogs.forEach(function (l) {
    if ((l.status === 'PENDING' || l.status === 'SETTLED') && l.completedDate === todayYmd) {
      doneTodayIds.add(l.taskId);
    }
  });

  const groups = { OVERDUE: [], DUE_TODAY: [], UPCOMING: [] };
  const unscheduled = [];
  data.tasks.forEach(function (t) {
    if (!t.isActive) return;
    if (AppState.todoCategory !== 'all' && t.category !== AppState.todoCategory) return;
    if (groups[t.dueStatus]) {
      groups[t.dueStatus].push(t);
    } else if (t.dueStatus === 'UNSCHEDULED' && !doneTodayIds.has(t.taskId)) {
      unscheduled.push(t);
    }
  });
  const byDue = function (a, b) { return a.dueDiffDays - b.dueDiffDays || a.shortId - b.shortId; };
  Object.keys(groups).forEach(function (k) { groups[k].sort(byDue); });
  // 不定期項目依上次完成日期由遠到近排序（尚無紀錄排最前）
  unscheduled.sort(function (a, b) {
    if (!a.lastDoneDate && !b.lastDoneDate) return a.shortId - b.shortId;
    if (!a.lastDoneDate) return -1;
    if (!b.lastDoneDate) return 1;
    return a.lastDoneDate.localeCompare(b.lastDoneDate) || a.shortId - b.shortId;
  });

  // 移除已不在待辦清單中的選取
  const visibleIds = new Set([].concat(groups.OVERDUE, groups.DUE_TODAY, groups.UPCOMING, unscheduled).map(function (t) { return t.taskId; }));
  AppState.selectedTaskIds.forEach(function (id) {
    if (!visibleIds.has(id)) AppState.selectedTaskIds.delete(id);
  });

  let html = '';
  if (groups.OVERDUE.length > 0) {
    html += renderCollapsibleCard({
      key: 'overdue', title: '已逾期', icon: 'fa-regular fa-bell', cardClass: 'card--alert', tagClass: 'tag-danger',
      count: groups.OVERDUE.length, body: renderTodoList('overdue', groups.OVERDUE)
    });
  }
  html += renderCollapsibleCard({
    key: 'today', title: '今日到期', icon: 'fa-regular fa-calendar-check', tagClass: 'tag-accent',
    count: groups.DUE_TODAY.length,
    body: groups.DUE_TODAY.length > 0
      ? renderTodoList('today', groups.DUE_TODAY)
      : renderEmpty('fa-regular fa-circle-check', '今天沒有到期的項目')
  });
  if (groups.UPCOMING.length > 0) {
    html += renderCollapsibleCard({
      key: 'upcoming', title: '3 天內即將到期', icon: 'fa-regular fa-calendar', tagClass: 'tag-caution',
      count: groups.UPCOMING.length, body: renderTodoList('upcoming', groups.UPCOMING)
    });
  }
  if (unscheduled.length > 0) {
    html += renderCollapsibleCard({
      key: 'unscheduled', title: '不定期項目', icon: 'fa-regular fa-compass',
      count: unscheduled.length, body: renderTodoList('unscheduled', unscheduled)
    });
  }
  html += '<div id="editableSection"></div>';

  byId('todoSections').innerHTML = html;
  renderEditableSection();
  updateToggleAllLabel();
  updateActionBars();
}

function renderTodoList(key, tasks) {
  const showAll = AppState.expandedLists[key];
  const visible = showAll ? tasks : tasks.slice(0, LONG_LIST_LIMIT);
  const restCount = tasks.length - LONG_LIST_LIMIT;
  return '<ul class="item-list">' + visible.map(renderTodoItem).join('') + '</ul>'
    + (restCount > 0
      ? '<button type="button" class="btn btn-block show-rest" data-action="show-rest" data-id="' + key + '">' + (showAll ? '收起' : '顯示其餘 ' + restCount + ' 筆') + '</button>'
      : '');
}

function renderTodoItem(t) {
  const isSelected = AppState.selectedTaskIds.has(t.taskId);
  let due = '<span class="tag tag-accent">今日到期</span>';
  if (t.dueStatus === 'OVERDUE') due = '<span class="tag tag-danger">逾期 ' + Math.abs(t.dueDiffDays) + ' 天</span>';
  if (t.dueStatus === 'UPCOMING') due = '<span class="tag tag-caution">剩 ' + t.dueDiffDays + ' 天</span>';
  if (t.dueStatus === 'UNSCHEDULED') due = '<span class="tag">' + (t.lastDoneDate ? '上次 ' + escapeHtml(t.lastDoneDate) : '尚無紀錄') + '</span>';
  const id = escapeHtml(t.taskId);

  return '<li class="list-item list-item--select' + (isSelected ? ' is-selected' : '') + '" data-task-id="' + id + '">'
    + '<button type="button" class="item-select" aria-pressed="' + isSelected + '">'
    + '<span class="check-box" aria-hidden="true"><i class="fa-solid fa-check"></i></span>'
    + '<span class="item-main"><span class="item-title">' + escapeHtml(t.name) + '</span>'
    + '<span class="item-meta">' + renderCategoryTag(t) + due + '</span>'
    + renderMilestoneProgress(t) + '</span></button>'
    + '<div class="item-actions">'
    + '<button type="button" class="btn-ghost-icon" data-action="task-detail" data-id="' + id + '" aria-label="查看詳細：' + escapeHtml(t.name) + '"><i class="fa-solid fa-circle-info" aria-hidden="true"></i></button>'
    + '<button type="button" class="btn-ghost-icon" data-action="checkin" data-id="' + id + '" aria-label="補打卡與備註：' + escapeHtml(t.name) + '">'
    + '<i class="fa-regular fa-calendar-plus" aria-hidden="true"></i></button></div></li>';
}

function renderEditableSection() {
  const container = byId('editableSection');
  if (!container) return;
  const logs = AppState.initData.recentLogs.filter(isLogEditable);
  const taskMap = getTaskMap();
  const userMap = getUserMap();
  container.innerHTML = renderCollapsibleCard({
    key: 'editable', title: '12 小時內可編輯紀錄', icon: 'fa-regular fa-clock', count: logs.length, showDot: logs.length > 0,
    body: logs.length > 0
      ? '<ul class="item-list">' + logs.map(function (l) { return renderLogItem(l, taskMap, userMap); }).join('') + '</ul>'
      : renderEmpty('fa-regular fa-clock', '目前沒有可編輯的打卡紀錄')
  });
}

function areAllTodoSectionsOpen() {
  return TODO_SECTION_KEYS.every(function (key) {
    return !byId('collapse-' + key) || AppState.openSections[key];
  });
}

function updateToggleAllLabel() {
  byId('toggleAllSectionsBtn').textContent = areAllTodoSectionsOpen() ? '全部收合' : '全部展開';
}

function toggleTaskSelection(row) {
  const taskId = row.dataset.taskId;
  const isSelected = !AppState.selectedTaskIds.has(taskId);
  if (isSelected) AppState.selectedTaskIds.add(taskId);
  else AppState.selectedTaskIds.delete(taskId);
  row.classList.toggle('is-selected', isSelected);
  row.querySelector('.item-select').setAttribute('aria-pressed', String(isSelected));
  updateActionBars();
}

async function submitBatchCheckin() {
  const taskIds = Array.from(AppState.selectedTaskIds);
  if (taskIds.length === 0) return;
  // 不帶日期，由伺服器以台北時間當日為準
  const res = await runWrite(byId('batchCheckinBtn'), 'createCheckin', {
    items: taskIds.map(function (id) { return { taskId: id }; })
  }, '打卡失敗');
  if (!res) return;

  taskIds.forEach(function (id) { AppState.selectedTaskIds.delete(id); });
  renderTodoTab();
  if (res.createdLogs.length > 0) {
    showToast('已完成 ' + res.createdLogs.length + ' 項打卡，12 小時內可編輯', 'success');
  }
  if (res.skippedItems.length > 0) {
    showToast('今天已打過卡，略過：' + res.skippedItems.map(function (s) { return s.name; }).join('、'), 'warn', 4000);
  }
  await refreshInBackground();
}

/* ================= 頁籤 2：點數與紀錄 ================= */

function renderPointsTab() {
  const data = AppState.initData;
  byId('myBalanceValue').textContent = String(data.currentUser.cachedBalance);
  byId('myMonthEarnedValue').textContent = String(data.stats.monthEarnedPoints);

  byId('familyList').innerHTML = data.familySummary.map(function (m) {
    return '<li class="list-item"><span class="item-title">' + escapeHtml(m.displayName) + '</span>'
      + '<span class="item-meta"><span>本月已獲得 ' + m.monthEarnedPoints + ' 點</span><span>可用 ' + m.cachedBalance + ' 點</span></span></li>';
  }).join('');

  renderRewards();
  renderCheckinHistory();
}

function renderRewards() {
  const data = AppState.initData;
  const rewards = data.unclaimedRewards;
  byId('claimAllRewardsWrap').classList.toggle('hidden', rewards.length <= 1);
  const countTag = byId('rewardsCountTag');
  if (countTag) {
    countTag.textContent = String(rewards.length);
    countTag.classList.toggle('tag-accent', rewards.length > 0);
  }
  const dot = byId('rewardsDot');
  if (dot) dot.classList.toggle('hidden', rewards.length === 0);
  setSectionOpen('rewards', AppState.openSections.rewards);

  let html = '';
  if (rewards.length > 0) {
    html += '<ul class="item-list">' + rewards.map(function (r) {
      return '<li class="list-item is-selected"><div class="item-main"><span class="item-title">' + escapeHtml(r.taskNameSnapshot) + '</span>'
        + '<span class="item-meta">完成滿 ' + r.milestoneCountSnapshot + ' 次</span></div>'
        + '<button type="button" class="btn btn-sm" data-action="claim" data-id="' + escapeHtml(r.rewardId) + '">領取獎勵</button></li>';
    }).join('') + '</ul><h3 class="subsection-title">目前進度</h3>';
  }

  const tasks = data.tasks.filter(function (t) { return t.isActive && t.hasMilestone; });
  html += tasks.length > 0
    ? '<ul class="item-list">' + tasks.map(function (t) {
      return '<li class="list-item"><div class="item-main"><span class="item-title">' + escapeHtml(t.name) + '</span>' + renderMilestoneProgress(t) + '</div></li>';
    }).join('') + '</ul>'
    : renderEmpty('fa-solid fa-gift', '目前沒有設定次數獎勵的項目');
  byId('rewardsContainer').innerHTML = html;
}

async function claimRewards(button, action, payload) {
  const res = await runWrite(button, action, payload, '領取失敗');
  if (!res) return;
  const total = '已獲得 +' + res.totalClaimedBonus + ' 點！';
  showToast(total, 'success');
  openModal('開獎結果', '<div class="reveal"><i class="fa-solid fa-gift" aria-hidden="true"></i>'
    + '<div class="reveal-points">' + total + '</div><div class="hint">可用餘額 ' + res.newBalance + ' 點</div></div>'
    + (res.claimedItems.length > 1 ? '<ul class="item-list">' + res.claimedItems.map(function (c) {
      return '<li class="list-item"><div class="item-main"><span class="item-title">' + escapeHtml(c.taskNameSnapshot) + '</span>'
        + '<span class="item-meta">完成滿 ' + c.milestoneCountSnapshot + ' 次</span></div><span class="amount amount--plus">+' + c.bonus + '</span></li>';
    }).join('') + '</ul>' : '')
    + '<button type="button" class="btn btn-primary btn-block" data-modal-close>太好了</button>');
  await refreshInBackground();
}

function loadLedgerIfVisible() {
  if (AppState.activeTab === 'points' && AppState.recordView === 'ledger' && !AppState.ledgerLoaded) {
    loadPointLedger(1);
  }
}

async function loadPointLedger(page) {
  const requestId = ++AppState.ledgerRequestId;
  const container = byId('ledgerContainer');
  if (page === 1 && AppState.ledgerItems.length === 0) {
    container.innerHTML = '<div class="skeleton" role="status" aria-label="載入點數明細中"></div>';
  }
  try {
    const res = await callGasApi('getPointLedger', { filter: AppState.ledgerFilter, page: page }, { silent: true });
    // 快速切換篩選時只採用最後一次請求的結果
    if (requestId !== AppState.ledgerRequestId) return;
    AppState.ledgerItems = page === 1 ? res.items : AppState.ledgerItems.concat(res.items);
    AppState.ledgerPage = res.page;
    AppState.ledgerStats = res.stats;
    AppState.ledgerLoaded = true;
    byId('ledgerMoreBtn').classList.toggle('hidden', !res.hasMore);
    renderPointLedger();
  } catch (err) {
    if (requestId !== AppState.ledgerRequestId) return;
    if (page > 1) {
      showToast(err.message || '載入失敗', 'error');
      return;
    }
    AppState.ledgerItems = [];
    byId('ledgerMoreBtn').classList.add('hidden');
    container.innerHTML = renderEmpty('fa-solid fa-circle-exclamation', '無法載入點數明細：' + (err.message || '請稍後重試'));
  }
}

function getLedgerIcon(item) {
  if (item.type === 'EARN_MILESTONE') return 'fa-solid fa-gift';
  if (item.type === 'REDEEM_MIMI') return 'fa-solid fa-coins';
  if (item.type === 'ADMIN_ADJUST') return 'fa-solid fa-sliders';
  return 'fa-regular fa-square-check';
}

function renderPointLedger() {
  const stats = AppState.ledgerStats;
  const summary = '<p class="hint">本月已獲得 ' + stats.monthEarnedPoints + ' 點，已使用 ' + stats.monthSpentPoints + ' 點</p>';
  const items = AppState.ledgerItems;
  byId('ledgerContainer').innerHTML = items.length === 0
    ? summary + renderEmpty('fa-regular fa-folder-open', '沒有符合條件的點數紀錄')
    : summary + '<ul class="item-list show-rest">' + items.map(function (l) {
      const isPlus = l.amount >= 0;
      return '<li class="list-item"><i class="' + getLedgerIcon(l) + ' hint" aria-hidden="true"></i><div class="item-main"><span class="item-title">' + escapeHtml(l.title) + '</span>'
        + '<div class="item-meta"><span>' + escapeHtml(String(l.createdAt).slice(0, 16).replace('T', ' ')) + '</span><span>結餘 ' + l.balanceAfter + ' 點</span></div></div>'
        + '<span class="amount ' + (isPlus ? 'amount--plus' : 'amount--minus') + '">' + (isPlus ? '+' : '') + l.amount + '</span></li>';
    }).join('') + '</ul>';
}

function renderCheckinHistory() {
  const container = byId('view-history');
  const logs = AppState.initData.recentLogs;
  if (logs.length === 0) {
    container.innerHTML = renderEmpty('fa-regular fa-calendar', '近 30 天沒有打卡紀錄');
    return;
  }
  const taskMap = getTaskMap();
  const userMap = getUserMap();
  const groups = {};
  logs.forEach(function (l) { (groups[l.completedDate] = groups[l.completedDate] || []).push(l); });
  container.innerHTML = '<div class="timeline">' + Object.keys(groups).sort().reverse().map(function (date) {
    return '<div class="timeline-group"><h3 class="timeline-day">' + escapeHtml(date) + '</h3><ul class="item-list">'
      + groups[date].map(function (l) { return renderLogItem(l, taskMap, userMap); }).join('') + '</ul></div>';
  }).join('') + '</div>';
}

/* ================= 頁籤 3：項目庫 ================= */

function renderLibraryTab() {
  const allTasks = AppState.initData.tasks;
  byId('activeTaskCount').textContent = String(allTasks.filter(function (t) { return t.isActive; }).length);

  const tasks = allTasks.filter(function (t) {
    if (!AppState.showInactive && !t.isActive) return false;
    if (!AppState.librarySearch) return true;
    return ('#' + t.shortId + ' ' + t.name + ' ' + t.description).toLowerCase().indexOf(AppState.librarySearch) !== -1;
  }).sort(function (a, b) { return a.shortId - b.shortId; });

  byId('librarySections').innerHTML = CATEGORIES.filter(function (c) {
    return AppState.libraryCategory === 'all' || AppState.libraryCategory === c.key;
  }).map(function (c) {
    const list = tasks.filter(function (t) { return t.category === c.key; });
    return renderCollapsibleCard({
      key: c.key,
      title: c.label,
      icon: c.icon,
      cardClass: c.cardClass,
      tagClass: c.tagClass,
      count: list.length,
      body: list.length > 0
        ? '<ul class="item-list">' + list.map(renderLibraryItem).join('') + '</ul>'
        : renderEmpty('fa-regular fa-folder-open', AppState.librarySearch ? '找不到符合的項目' : '尚無項目，可由下方新增')
    });
  }).join('');
  updateToggleAllLibraryLabel();
}

function areAllLibrarySectionsOpen() {
  return CATEGORIES.every(function (c) {
    return !byId('collapse-' + c.key) || AppState.openSections[c.key];
  });
}

function updateToggleAllLibraryLabel() {
  const btn = byId('toggleAllLibrarySectionsBtn');
  if (btn) btn.textContent = areAllLibrarySectionsOpen() ? '全部收合' : '全部展開';
}

function formatNextDueRelative(t) {
  if (typeof t.dueDiffDays !== 'number') return '';
  if (t.dueDiffDays > 0) return '（' + t.dueDiffDays + ' 天後）';
  if (t.dueDiffDays === 0) return '（今日）';
  return '（已逾期 ' + Math.abs(t.dueDiffDays) + ' 天）';
}

function renderLibraryItem(t) {
  const id = escapeHtml(t.taskId);
  const name = escapeHtml(t.name);
  return '<li class="list-item' + (t.isActive ? '' : ' is-inactive') + '"><div class="item-main">'
    + '<span class="item-title">#' + t.shortId + ' ' + name + '</span>'
    + '<div class="item-meta"><span>' + (t.intervalDays > 0 ? '每 ' + t.intervalDays + ' 天' : '不定期') + '</span>'
    + (t.isActive ? '' : '<span class="tag">已停用</span>') + '</div>'
    + '<div class="item-meta"><span>上次 ' + escapeHtml(t.lastDoneDate || '尚無紀錄') + '</span>'
    + (t.isActive && t.nextDueDate ? '<span>下次 ' + escapeHtml(t.nextDueDate) + formatNextDueRelative(t) + '</span>' : '') + '</div>'
    + (t.isActive ? renderMilestoneProgress(t) : '')
    + '</div><div class="item-actions">'
    + '<button type="button" class="btn-ghost-icon" data-action="task-detail" data-id="' + id + '" aria-label="查看詳細：' + name + '"><i class="fa-solid fa-circle-info" aria-hidden="true"></i></button>'
    + (t.isActive ? '<button type="button" class="btn-ghost-icon" data-action="checkin" data-id="' + id + '" aria-label="打卡：' + name + '"><i class="fa-regular fa-calendar-plus" aria-hidden="true"></i></button>' : '')
    + '<button type="button" class="btn-ghost-icon" data-action="edit-task" data-id="' + id + '" aria-label="編輯：' + name + '"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>'
    + '</div></li>';
}

/* ================= 彈窗 ================= */

function openModal(title, bodyHtml) {
  const backdrop = byId('modalBackdrop');
  if (!backdrop.classList.contains('is-open')) modalReturnFocus = document.activeElement;
  byId('modalTitle').textContent = title;
  byId('modalBody').innerHTML = bodyHtml;
  byId('modalBody').querySelectorAll('[data-modal-close]').forEach(function (b) {
    b.addEventListener('click', closeModal);
  });
  backdrop.classList.add('is-open');
  backdrop.querySelector('.modal-sheet').scrollTop = 0;
  document.body.classList.add('modal-open');
  byId('appShell').inert = true;
  byId('modalCloseBtn').focus({ preventScroll: true });
}

function closeModal() {
  byId('modalBackdrop').classList.remove('is-open');
  document.body.classList.remove('modal-open');
  byId('appShell').inert = false;
  if (modalReturnFocus && modalReturnFocus.isConnected) modalReturnFocus.focus({ preventScroll: true });
  modalReturnFocus = null;
}

/**
 * 開啟表單彈窗；送出成功後關閉、提示並同步
 */
function openFormModal(options) {
  openModal(options.title, '<form id="modalForm" class="stack-form">' + options.fields
    + '<div class="modal-actions"><button type="button" class="btn" data-modal-close>取消</button>'
    + '<button id="modalSubmitBtn" type="submit" class="btn ' + (options.danger ? 'btn-outline-danger' : 'btn-primary') + '">' + options.submitLabel + '</button></div></form>');
  const form = byId('modalForm');
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    const payload = options.getPayload();
    if (!payload) return;
    const res = await runWrite(byId('modalSubmitBtn'), options.action, payload, '操作失敗');
    if (!res) return;
    // 等待期間使用者可能已關閉或改開其他彈窗
    if (form.isConnected) closeModal();
    showToast(options.successMessage, 'success');
    if (options.onSuccess) options.onSuccess(res);
    await refreshInBackground();
  });
}

function fieldHtml(id, label, control) {
  return '<div><label class="form-label" for="' + id + '">' + label + '</label>' + control + '</div>';
}

function dateInputHtml(id, value, isRequired) {
  return '<input id="' + id + '" type="date" class="form-input" max="' + escapeHtml(AppState.initData.stats.today) + '" value="' + escapeHtml(value) + '"' + (isRequired ? ' required' : '') + ' />';
}

function numberInputHtml(id, value) {
  return '<input id="' + id + '" type="number" inputmode="numeric" min="0" step="1" class="form-input" value="' + Number(value || 0) + '" required />';
}

function openNicknameModal() {
  openFormModal({
    title: '修改暱稱',
    action: 'updateNickname',
    submitLabel: '儲存',
    successMessage: '暱稱已更新',
    fields: '<div><label class="form-label" for="nicknameInput">暱稱</label>'
      + '<input id="nicknameInput" type="text" class="form-input" autocomplete="off" aria-describedby="nicknameHint" value="' + escapeHtml(AppState.initData.currentUser.displayName) + '" />'
      + '<div class="field-foot"><span id="nicknameHint">1～12 個字，家人都會看到</span><span id="nicknameCount"></span></div></div>',
    getPayload: function () {
      const nickname = byId('nicknameInput').value.trim();
      const length = Array.from(nickname).length;
      if (length < 1 || length > NICKNAME_MAX_LENGTH) {
        showToast('暱稱須為 1～12 個字', 'warn');
        return null;
      }
      return { nickname: nickname };
    },
    onSuccess: function (res) {
      const me = AppState.initData.currentUser;
      me.displayName = res.displayName;
      const member = getUserMap()[me.userId];
      if (member) member.displayName = res.displayName;
      renderAll();
    }
  });
  const input = byId('nicknameInput');
  const updateCount = function () {
    byId('nicknameCount').textContent = Array.from(input.value.trim()).length + ' / ' + NICKNAME_MAX_LENGTH;
  };
  input.addEventListener('input', updateCount);
  updateCount();
}

function openTaskDetailModal(taskId) {
  const task = getTaskMap()[taskId];
  if (!task) return;
  const userMap = getUserMap();
  const admin = isAdminUser();
  const logs = AppState.initData.recentLogs
    .filter(function (l) { return l.taskId === taskId; })
    .slice(0, 8);

  const cycleText = task.intervalDays > 0 ? ('每 ' + task.intervalDays + ' 天') : '不定期';
  const metaHtml = '<div class="item-meta">'
    + renderCategoryTag(task)
    + '<span class="tag">' + cycleText + '</span>'
    + (task.isActive ? '' : '<span class="tag">已停用</span>')
    + '</div>'
    + '<div class="item-meta"><span>上次完成：' + escapeHtml(task.lastDoneDate || '尚無紀錄') + '</span>'
    + (task.isActive && task.nextDueDate ? '<span>下次到期：' + escapeHtml(task.nextDueDate) + '</span>' : '')
    + '</div>';

  const descHtml = '<div class="inset-box"><div><span class="hint">內容說明</span>'
    + (task.description
      ? '<p>' + escapeHtml(task.description) + '</p>'
      : '<p class="hint">尚未填寫內容說明</p>')
    + '</div></div>';

  const logsHtml = logs.length > 0
    ? '<ul class="item-list">' + logs.map(function (l) {
      const member = userMap[l.userId] || { displayName: '成員' };
      const editable = isLogEditable(l);
      const lid = escapeHtml(l.logId);
      let tags = editable ? '<span class="tag tag-accent">' + formatEditableText(l) + '</span>' : '';
      if (l.note) {
        tags += '<button type="button" class="btn btn-sm" data-toggle-note="' + lid + '" aria-expanded="false" aria-controls="detail-note-' + lid + '"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i> 備註</button>';
      }
      if (admin && l.skipPoints) tags += '<span class="tag">不計點</span>';
      return '<li class="list-item"><div class="item-main">'
        + '<div class="item-meta"><strong>' + escapeHtml(l.completedDate) + '</strong><span>' + escapeHtml(member.displayName) + '</span>' + tags + '</div>'
        + (l.note ? '<div id="detail-note-' + lid + '" class="note-bubble hidden">' + escapeHtml(l.note) + '</div>' : '')
        + '</div>'
        + (editable ? '' : '<i class="fa-regular fa-circle-check done-check" role="img" aria-label="已完成"></i>')
        + '</li>';
    }).join('') + '</ul>'
    : renderEmpty('fa-regular fa-calendar', '近 30 天尚無打卡紀錄');

  openModal('#' + task.shortId + ' ' + task.name, metaHtml + descHtml
    + '<div><h4 class="subsection-title" style="margin-top:4px;">最近打卡紀錄</h4>' + logsHtml + '</div>'
    + '<div class="modal-actions"><button type="button" class="btn btn-primary" data-modal-close>關閉</button></div>');
  byId('modalBody').querySelectorAll('[data-toggle-note]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const bubble = byId('detail-note-' + btn.dataset.toggleNote);
      if (!bubble) return;
      const isOpen = bubble.classList.toggle('hidden') === false;
      btn.setAttribute('aria-expanded', String(isOpen));
    });
  });
}

function openLogNoteModal(logId) {
  const log = findLog(logId);
  if (!log) return;
  const task = getTaskMap()[log.taskId];
  const member = getUserMap()[log.userId] || { displayName: '成員' };
  openModal('打卡備註', '<div class="item-meta"><strong>' + escapeHtml(task ? task.name : '家事項目') + '</strong>'
    + '<span>' + escapeHtml(member.displayName) + '</span>'
    + '<span>完成日 ' + escapeHtml(log.completedDate) + '</span></div>'
    + '<div class="inset-box"><p>' + escapeHtml(log.note || '無備註內容') + '</p></div>'
    + '<div class="modal-actions"><button type="button" class="btn btn-primary" data-modal-close>關閉</button></div>');
}

function openCheckinModal(taskId) {
  const task = getTaskMap()[taskId];
  if (!task) return;
  openFormModal({
    title: task.name,
    action: 'createCheckin',
    submitLabel: '送出打卡',
    successMessage: '打卡完成，12 小時內可編輯',
    fields: (task.description ? '<div class="inset-box"><div><span class="hint">項目說明</span><p>' + escapeHtml(task.description) + '</p></div></div>' : '')
      + fieldHtml('checkinDate', '完成日期', dateInputHtml('checkinDate', AppState.initData.stats.today, true))
      + fieldHtml('checkinNote', '備註（選填）', '<textarea id="checkinNote" class="form-input" placeholder="例如：已更換濾心型號"></textarea>'),
    getPayload: function () {
      return { taskId: taskId, completedDate: byId('checkinDate').value, note: byId('checkinNote').value.trim() };
    },
    onSuccess: function () { AppState.selectedTaskIds.delete(taskId); }
  });
}

function findLog(logId) {
  return AppState.initData.recentLogs.find(function (l) { return l.logId === logId; });
}

function openEditLogModal(logId) {
  const log = findLog(logId);
  if (!log) return;
  openFormModal({
    title: '編輯打卡紀錄',
    action: 'updateCheckin',
    submitLabel: '儲存',
    successMessage: '打卡紀錄已更新',
    fields: fieldHtml('logDate', '完成日期', dateInputHtml('logDate', log.completedDate, true))
      + fieldHtml('logNote', '備註（選填）', '<textarea id="logNote" class="form-input">' + escapeHtml(log.note) + '</textarea>'),
    getPayload: function () {
      return { logId: logId, completedDate: byId('logDate').value, note: byId('logNote').value.trim() };
    }
  });
}

function openDeleteLogModal(logId) {
  const log = findLog(logId);
  if (!log) return;
  const task = getTaskMap()[log.taskId];
  openFormModal({
    title: '刪除打卡紀錄',
    action: 'deleteCheckin',
    submitLabel: '刪除',
    danger: true,
    successMessage: '打卡紀錄已刪除',
    fields: '<p class="modal-text">確定要刪除「' + escapeHtml(task ? task.name : '此項目') + '」的打卡紀錄嗎？刪除後會重新計算到期日，且無法復原。</p>',
    getPayload: function () { return { logId: logId }; }
  });
}

function openSkipPointsModal(logId) {
  const log = findLog(logId);
  if (!log) return;
  const task = getTaskMap()[log.taskId];
  const points = Number(log.pointsSnapshot || 0);
  openFormModal({
    title: '設為不計點',
    action: 'setCheckinSkipPoints',
    submitLabel: '設為不計點',
    successMessage: '已設為不計點',
    fields: '<div class="inset-box">'
      + '<div><span class="hint">打卡項目</span><p><strong>' + escapeHtml(task ? task.name : '家事項目') + '</strong>（完成日 ' + escapeHtml(log.completedDate) + '）</p></div>'
      + '<div><span class="hint">本次完成後可得點數</span><p><strong>' + points + ' 點</strong></p></div>'
      + '</div>'
      + '<p class="modal-text">設為不計點後，這筆打卡不會發放上述單次點數，但仍計入到期日與累積次數。成員不會看到任何提示。</p>'
      + fieldHtml('skipNote', '內部備註（選填，僅管理員可見）', '<input id="skipNote" type="text" class="form-input" autocomplete="off" />'),
    getPayload: function () { return { logId: logId, skipPoints: true, note: byId('skipNote').value.trim() }; }
  });
}

async function restorePoints(button, logId) {
  const res = await runWrite(button, 'setCheckinSkipPoints', { logId: logId, skipPoints: false }, '復原失敗');
  if (!res) return;
  showToast('已恢復計點', 'success');
  await refreshInBackground();
}

function openTaskModal(taskId) {
  const isEdit = Boolean(taskId);
  const task = isEdit ? getTaskMap()[taskId] : { category: 'cleaning', name: '', description: '', intervalDays: 7, initialLastDoneDate: '' };
  if (!task) return;
  const isAdmin = isAdminUser();
  const categoryOptions = CATEGORIES.map(function (c) {
    return '<option value="' + c.key + '"' + (task.category === c.key ? ' selected' : '') + '>' + c.label + '</option>';
  }).join('');

  openFormModal({
    title: isEdit ? '編輯項目' : '新增項目',
    action: isEdit ? 'updateTask' : 'createTask',
    submitLabel: isEdit ? '儲存' : '新增項目',
    successMessage: isEdit ? '項目已更新' : '項目已新增',
    fields: fieldHtml('taskCategory', '分類', '<select id="taskCategory" class="form-input">' + categoryOptions + '</select>')
      + fieldHtml('taskName', '名稱', '<input id="taskName" type="text" class="form-input" autocomplete="off" value="' + escapeHtml(task.name) + '" required />')
      + fieldHtml('taskDesc', '內容說明（選填）', '<textarea id="taskDesc" class="form-input" placeholder="執行標準或耗材型號">' + escapeHtml(task.description) + '</textarea>')
      + fieldHtml('taskInterval', '重複天數（0 表示不定期）', numberInputHtml('taskInterval', task.intervalDays))
      + fieldHtml('taskInitDate', '初始上次完成日（選填）', dateInputHtml('taskInitDate', task.initialLastDoneDate, false))
      + (isAdmin ? '<div class="inset-box"><span class="card-title"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> 點數與獎勵（僅管理員可見）</span>'
        + fieldHtml('taskPoints', '完成單次補助點數', numberInputHtml('taskPoints', task.points))
        + fieldHtml('taskMilestoneCount', '每累積幾次觸發獎勵（0 表示關閉）', numberInputHtml('taskMilestoneCount', task.milestoneCount))
        + fieldHtml('taskMilestoneBonus', '獎勵點數', numberInputHtml('taskMilestoneBonus', task.milestoneBonus)) + '</div>' : '')
      + (isEdit && task.isActive ? '<button id="deactivateTaskBtn" type="button" class="btn btn-outline-danger btn-block">停用此項目</button>' : ''),
    getPayload: function () {
      const name = byId('taskName').value.trim();
      if (!name) {
        showToast('請輸入項目名稱', 'warn');
        return null;
      }
      const readNumber = function (id) { return parseInt(byId(id).value, 10) || 0; };
      const payload = {
        category: byId('taskCategory').value,
        name: name,
        description: byId('taskDesc').value.trim(),
        intervalDays: readNumber('taskInterval'),
        initialLastDoneDate: byId('taskInitDate').value
      };
      if (isEdit) payload.taskId = taskId;
      if (isAdmin) {
        payload.points = readNumber('taskPoints');
        payload.milestoneCount = readNumber('taskMilestoneCount');
        payload.milestoneBonus = readNumber('taskMilestoneBonus');
      }
      return payload;
    }
  });

  const deactivateBtn = byId('deactivateTaskBtn');
  if (deactivateBtn) {
    deactivateBtn.addEventListener('click', function () {
      openFormModal({
        title: '停用項目',
        action: 'deactivateTask',
        submitLabel: '停用',
        danger: true,
        successMessage: '項目已停用',
        fields: '<p class="modal-text">確定要停用「' + escapeHtml(task.name) + '」嗎？停用後不再出現於待辦，過去的打卡與獎勵紀錄仍會保留。</p>',
        getPayload: function () { return { taskId: taskId }; }
      });
    });
  }
}
