/**
 * 主應用程式進入點：初始驗證門禁、背景靜默同步與 3 頁籤互動邏輯
 */

(async function bootstrapApp() {
  bindStaticEvents();

  try {
    await liff.init({ liffId: APP_CONFIG.LIFF_ID });
    if (!liff.isLoggedIn()) {
      liff.login();
      return;
    }

    // 開啟時維持轉圈 Loading，直到後端驗證通過才進入畫面
    const data = await callGasApi('getInitData', {}, { silent: false });
    enterMainApp(data);
  } catch (err) {
    if (err && err.code === 'NEED_PASSCODE') {
      document.getElementById('loadingOverlay').classList.add('hidden');
      document.getElementById('passcodeView').classList.remove('hidden');
      return;
    }
    const loadingText = document.getElementById('loadingText');
    if (loadingText) {
      loadingText.innerHTML = '身分驗證或載入失敗：' + escapeHtml(err.message || '請稍後重試');
    }
  }
})();

function enterMainApp(data) {
  setInitData(data);
  document.getElementById('loadingOverlay').classList.add('hidden');
  document.getElementById('passcodeView').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  renderAll();
}

async function refreshInBackground() {
  if (!AppState.initData || activeSilentSyncCount > 0) return;
  try {
    const data = await callGasApi('getInitData', {}, { silent: true });
    setInitData(data);
    renderAll();
    if (AppState.activeTab === 'points' && AppState.activeSubtab === 'ledger') {
      loadPointLedger({ silent: true });
    }
  } catch (err) {
    // 背景驗證／同步失敗時不強制登出，僅以 Toast 輕提示
    showToast('背景同步暫時失敗：' + (err.message || '請稍後重試'));
  }
}

function bindStaticEvents() {
  // 通關碼送出
  document.getElementById('passcodeForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = document.getElementById('passcodeSubmitBtn');
    const code = document.getElementById('passcodeInput').value.trim();
    if (!code) return;

    await withButtonLock(btn, async function () {
      try {
        const data = await callGasApi('verifyPasscode', { passcode: code });
        showToast('驗證成功，歡迎加入家庭！');
        enterMainApp(data);
      } catch (err) {
        showToast(err.message || '通關碼驗證失敗');
      }
    });
  });

  // 手動背景同步鈕
  document.getElementById('manualRefreshBtn').addEventListener('click', function () {
    refreshInBackground();
  });

  // 切回前景時於右上角背景靜默確認與同步，不跳回轉圈或重登 LINE
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && AppState.initData) {
      if (Date.now() - lastSyncAt > 15000) {
        refreshInBackground();
      }
    }
  });

  // 底部頁籤切換
  document.querySelectorAll('.bottom-nav .nav-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      switchMainTab(btn.getAttribute('data-tab'));
    });
  });

  // 獎勵橫幅跳轉
  document.getElementById('jumpToRewardsBtn').addEventListener('click', function () {
    switchMainTab('points');
  });

  // 待辦分類篩選
  document.querySelectorAll('#todoCategoryFilter .pill-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('#todoCategoryFilter .pill-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      AppState.todoCategory = btn.getAttribute('data-cat');
      renderTodoTab();
    });
  });

  // 項目庫篩選與搜尋
  document.getElementById('librarySearchInput').addEventListener('input', function (e) {
    AppState.librarySearch = e.target.value.trim().toLowerCase();
    renderLibraryTab();
  });

  document.querySelectorAll('#libraryCategoryFilter .pill-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('#libraryCategoryFilter .pill-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      AppState.libraryCategory = btn.getAttribute('data-cat');
      renderLibraryTab();
    });
  });

  document.getElementById('showInactiveToggle').addEventListener('change', function (e) {
    AppState.showInactive = Boolean(e.target.checked);
    renderLibraryTab();
  });

  document.getElementById('fabAddTaskBtn').addEventListener('click', function () {
    openTaskModal(null);
  });

  // 點數頁籤互動
  document.getElementById('redeemMimiBtn').addEventListener('click', function () {
    showToast('迷米幣兌換功能將於第二階段開放，敬請期待！');
  });

  document.getElementById('toggleFamilyBoardBtn').addEventListener('click', function () {
    const board = document.getElementById('familyBoardContainer');
    const arrow = document.getElementById('familyBoardArrow');
    const isHidden = board.classList.toggle('hidden');
    arrow.className = isHidden ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up';
  });

  document.getElementById('claimAllRewardsBtn').addEventListener('click', async function () {
    const btn = this;
    await withButtonLock(btn, async function () {
      try {
        const res = await callGasApi('claimAllRewards', {});
        showToast('已領取 ' + res.claimedCount + ' 筆獎勵（+' + res.totalClaimedPoints + ' 點）');
        await refreshInBackground();
      } catch (err) {
        showToast(err.message || '領取失敗');
      }
    });
  });

  document.querySelectorAll('.sub-tab-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.sub-tab-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      AppState.activeSubtab = btn.getAttribute('data-subtab');
      document.querySelectorAll('.subtab-panel').forEach(function (p) { p.classList.remove('active'); });
      document.getElementById('subtab-' + AppState.activeSubtab).classList.add('active');
      if (AppState.activeSubtab === 'ledger' && !AppState.ledgerLoaded) {
        loadPointLedger({ silent: true });
      }
    });
  });

  document.querySelectorAll('#ledgerFilterPills .pill-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('#ledgerFilterPills .pill-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      AppState.ledgerFilter = btn.getAttribute('data-filter');
      loadPointLedger({ silent: true });
    });
  });

  // Modal 關閉
  document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
  document.getElementById('modalBackdrop').addEventListener('click', function (e) {
    if (e.target.id === 'modalBackdrop') closeModal();
  });

  // 每分鐘更新待歸戶倒數顯示
  setInterval(function () {
    if (AppState.initData && AppState.activeTab === 'todo') {
      renderPendingLogs();
    }
  }, 60000);
}

function switchMainTab(tabName) {
  AppState.activeTab = tabName;
  document.querySelectorAll('.bottom-nav .nav-btn').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-tab') === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach(function (p) {
    p.classList.toggle('active', p.id === 'tab-' + tabName);
  });
  if (tabName === 'points' && !AppState.ledgerLoaded) {
    loadPointLedger({ silent: true });
  }
}

function renderAll() {
  if (!AppState.initData) return;
  const me = AppState.initData.currentUser;
  const roleLabel = me.role === 'admin' ? '管理員' : '成員';
  document.getElementById('headerUserText').textContent = me.displayName + '（' + roleLabel + '）';
  renderTodoTab();
  renderLibraryTab();
  renderPointsTab();
}

/* ================= 頁籤 1：待辦 ================= */

function renderTodoTab() {
  const data = AppState.initData;
  const rewards = data.unclaimedRewards || [];
  const banner = document.getElementById('rewardNoticeBanner');

  if (rewards.length > 0) {
    const totalPts = rewards.reduce(function (sum, r) { return sum + Number(r.bonusSnapshot || 0); }, 0);
    document.getElementById('rewardBannerMsg').textContent =
      '你有 ' + rewards.length + ' 筆累積次數獎勵可領取（共 +' + totalPts + ' 點）';
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  const tasks = (data.tasks || []).filter(function (t) {
    if (!t.isActive) return false;
    if (AppState.todoCategory !== 'all' && t.category !== AppState.todoCategory) return false;
    return t.dueStatus === 'OVERDUE' || t.dueStatus === 'DUE_TODAY' || t.dueStatus === 'UPCOMING';
  });

  const overdue = tasks.filter(function (t) { return t.dueStatus === 'OVERDUE'; })
    .sort(function (a, b) { return a.dueDiffDays - b.dueDiffDays; });
  const dueToday = tasks.filter(function (t) { return t.dueStatus === 'DUE_TODAY'; });
  const upcoming = tasks.filter(function (t) { return t.dueStatus === 'UPCOMING'; })
    .sort(function (a, b) { return a.dueDiffDays - b.dueDiffDays; });

  const container = document.getElementById('todoListContainer');
  if (overdue.length === 0 && dueToday.length === 0 && upcoming.length === 0) {
    container.innerHTML = '<div class="empty-state"><i class="fa-solid fa-check-circle"></i> 目前沒有逾期或近期到期的待辦項目！</div>';
  } else {
    let html = '';
    if (overdue.length > 0) {
      html += renderTodoGroup('已逾期', overdue);
    }
    if (dueToday.length > 0) {
      html += renderTodoGroup('今日到期', dueToday);
    }
    if (upcoming.length > 0) {
      html += renderTodoGroup('3 天內即將到期', upcoming);
    }
    container.innerHTML = html;
    bindTodoCardEvents(container);
  }

  renderPendingLogs();
}

function renderTodoGroup(title, list) {
  const cards = list.map(function (t) {
    const isCleaning = t.category === 'cleaning';
    const catBadge = isCleaning
      ? '<span class="badge badge-sage"><i class="fa-solid fa-broom"></i> 打掃</span>'
      : '<span class="badge badge-coral"><i class="fa-solid fa-arrows-rotate"></i> 更換</span>';

    let dueBadge = '';
    if (t.dueStatus === 'OVERDUE') {
      dueBadge = '<span class="badge badge-coral">已逾期 ' + Math.abs(t.dueDiffDays) + ' 天</span>';
    } else if (t.dueStatus === 'DUE_TODAY') {
      dueBadge = '<span class="badge badge-apricot">今日到期</span>';
    } else {
      dueBadge = '<span class="badge badge-subtle">' + t.dueDiffDays + ' 天後到期</span>';
    }

    const ptsBadge = t.points > 0 ? ('<span class="badge badge-sage">+' + t.points + ' 點</span>') : '';
    const prog = (AppState.initData.myProgress || {})[t.taskId] || { cycleCount: 0, pendingCount: 0 };
    let progressHtml = '';
    if (t.milestoneCount > 0 && t.milestoneBonus > 0) {
      const pct = Math.min(100, Math.round((prog.cycleCount / t.milestoneCount) * 100));
      const pendingHint = prog.pendingCount > 0 ? ('（另有 ' + prog.pendingCount + ' 筆待歸戶）') : '';
      progressHtml = '<div class="mini-progress-wrap">'
        + '<div class="mini-progress-label"><span>累積進度：' + prog.cycleCount + '/' + t.milestoneCount + ' 次' + pendingHint + '</span>'
        + '<span>贈 ' + t.milestoneBonus + ' 點</span></div>'
        + '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div>'
        + '</div>';
    }

    return '<div class="card">'
      + '<div class="card-top">'
      + '  <div class="card-title-wrap">'
      + '    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">' + catBadge + dueBadge + ptsBadge + '</div>'
      + '    <h3 class="card-title">#' + t.shortId + ' ' + escapeHtml(t.name) + '</h3>'
      + '    <div class="card-meta">上次完成：' + (t.lastDoneDate || '尚無紀錄') + '</div>'
      + '  </div>'
      + '</div>'
      + progressHtml
      + '<div class="card-actions">'
      + '  <button type="button" class="btn btn-primary btn-sm js-quick-checkin" data-task-id="' + escapeHtml(t.taskId) + '">'
      + '    <i class="fa-solid fa-check"></i> 快速今日打卡</button>'
      + '  <button type="button" class="btn btn-subtle btn-sm js-open-checkin-modal" data-task-id="' + escapeHtml(t.taskId) + '">'
      + '    <i class="fa-solid fa-calendar-day"></i> 補打卡 / 說明</button>'
      + '</div>'
      + '</div>';
  }).join('');

  return '<div class="section-block">'
    + '<div class="section-header"><h2 class="section-title">' + escapeHtml(title) + '</h2>'
    + '<span class="count-badge">' + list.length + '</span></div>'
    + '<div class="card-list">' + cards + '</div></div>';
}

function bindTodoCardEvents(container) {
  container.querySelectorAll('.js-quick-checkin').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      const taskId = btn.getAttribute('data-task-id');
      await withButtonLock(btn, async function () {
        try {
          await callGasApi('createCheckin', {
            taskId: taskId,
            completedDate: AppState.initData.stats.today,
            note: ''
          });
          showToast('打卡完成！將於 12 小時後自動歸戶');
          await refreshInBackground();
        } catch (err) {
          showToast(err.message || '打卡失敗');
        }
      });
    });
  });

  container.querySelectorAll('.js-open-checkin-modal').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openCheckinModal(btn.getAttribute('data-task-id'));
    });
  });
}

function renderPendingLogs() {
  const data = AppState.initData;
  const me = data.currentUser;
  const taskMap = getTaskMap();
  const userMap = getUserMap();
  const nowMs = getServerNowMs();

  const lockWindowLogs = (data.recentLogs || []).filter(function (l) {
    const in12h = (nowMs - new Date(l.createdAt).getTime()) < 12 * 3600 * 1000;
    return in12h && (l.status === 'PENDING' || l.status === 'REJECTED');
  });

  document.getElementById('pendingLogsCountBadge').textContent = String(lockWindowLogs.length);
  const container = document.getElementById('pendingLogsContainer');

  if (lockWindowLogs.length === 0) {
    container.innerHTML = '<div class="empty-state">目前沒有 12 小時內的待歸戶或暫駁回紀錄。</div>';
    return;
  }

  container.innerHTML = lockWindowLogs.map(function (l) {
    const task = taskMap[l.taskId] || { name: '已移除項目', shortId: '-' };
    const member = userMap[l.userId] || { displayName: '成員' };
    const isMine = l.userId === me.userId;
    const isAdmin = me.role === 'admin';

    const statusBadge = l.status === 'PENDING'
      ? '<span class="badge badge-apricot"><i class="fa-solid fa-clock"></i> ' + formatRemainingLockText(l.createdAt) + '</span>'
      : '<span class="badge badge-coral"><i class="fa-solid fa-ban"></i> 不可歸戶</span>';

    let btns = '';
    if (isMine && l.status === 'PENDING') {
      btns += '<button type="button" class="btn btn-subtle btn-sm js-edit-log" data-log-id="' + escapeHtml(l.logId) + '">編輯</button>';
      btns += '<button type="button" class="btn btn-coral-outline btn-sm js-delete-log" data-log-id="' + escapeHtml(l.logId) + '">刪除</button>';
    }
    if (isAdmin && l.status === 'PENDING') {
      btns += '<button type="button" class="btn btn-coral-outline btn-sm js-reject-log" data-log-id="' + escapeHtml(l.logId) + '"><i class="fa-solid fa-shield-halved"></i> 不可歸戶</button>';
    }
    if (isAdmin && l.status === 'REJECTED') {
      btns += '<button type="button" class="btn btn-apricot-outline btn-sm js-undo-reject-log" data-log-id="' + escapeHtml(l.logId) + '">撤銷駁回</button>';
    }

    return '<div class="card">'
      + '<div class="card-top">'
      + '  <div class="card-title-wrap">'
      + '    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">' + statusBadge
      + (l.pointsSnapshot > 0 ? '<span class="badge badge-sage">+' + l.pointsSnapshot + ' 點</span>' : '')
      + '    </div>'
      + '    <h3 class="card-title">' + escapeHtml(member.displayName) + ' 完成「' + escapeHtml(task.name) + '」</h3>'
      + '    <div class="card-meta">完成日：' + escapeHtml(l.completedDate) + (l.note ? ('｜備註：' + escapeHtml(l.note)) : '') + '</div>'
      + (l.rejectReason ? '<div class="card-meta" style="color:var(--coral-text);">原因：' + escapeHtml(l.rejectReason) + '</div>' : '')
      + '  </div>'
      + '</div>'
      + (btns ? '<div class="card-actions">' + btns + '</div>' : '')
      + '</div>';
  }).join('');

  container.querySelectorAll('.js-edit-log').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openEditLogModal(btn.getAttribute('data-log-id'));
    });
  });

  container.querySelectorAll('.js-delete-log').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openConfirmModal('刪除打卡紀錄', '確定要刪除此筆打卡紀錄嗎？刪除後將不計入點數與到期日。', async function (confirmBtn) {
        await withButtonLock(confirmBtn, async function () {
          await callGasApi('deleteCheckin', { logId: btn.getAttribute('data-log-id') });
          closeModal();
          showToast('已刪除打卡紀錄');
          await refreshInBackground();
        });
      });
    });
  });

  container.querySelectorAll('.js-reject-log').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openRejectLogModal(btn.getAttribute('data-log-id'));
    });
  });

  container.querySelectorAll('.js-undo-reject-log').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      await withButtonLock(btn, async function () {
        try {
          await callGasApi('undoRejectCheckin', { logId: btn.getAttribute('data-log-id') });
          showToast('已撤銷不可歸戶狀態');
          await refreshInBackground();
        } catch (err) {
          showToast(err.message || '撤銷失敗');
        }
      });
    });
  });
}

/* ================= 頁籤 2：項目庫 ================= */

function renderLibraryTab() {
  const tasks = (AppState.initData.tasks || []).filter(function (t) {
    if (!AppState.showInactive && !t.isActive) return false;
    if (AppState.libraryCategory !== 'all' && t.category !== AppState.libraryCategory) return false;
    if (AppState.librarySearch) {
      const hay = ('#' + t.shortId + ' ' + t.name + ' ' + t.description).toLowerCase();
      if (hay.indexOf(AppState.librarySearch) === -1) return false;
    }
    return true;
  }).sort(function (a, b) { return a.shortId - b.shortId; });

  const container = document.getElementById('libraryListContainer');
  if (tasks.length === 0) {
    container.innerHTML = '<div class="empty-state">找不到符合條件的項目。</div>';
    return;
  }

  container.innerHTML = tasks.map(function (t) {
    const catBadge = t.category === 'cleaning'
      ? '<span class="badge badge-sage"><i class="fa-solid fa-broom"></i> 打掃</span>'
      : '<span class="badge badge-coral"><i class="fa-solid fa-arrows-rotate"></i> 更換</span>';
    const inactiveBadge = !t.isActive ? '<span class="badge badge-subtle">已停用</span>' : '';
    const cycleText = t.intervalDays > 0 ? ('每 ' + t.intervalDays + ' 天') : '不定期 / 純紀錄';
    const rewardText = (t.milestoneCount > 0 && t.milestoneBonus > 0)
      ? ('｜滿 ' + t.milestoneCount + ' 次贈 +' + t.milestoneBonus + ' 點')
      : '';

    return '<div class="card">'
      + '<div class="card-top">'
      + '  <div class="card-title-wrap">'
      + '    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">' + catBadge + inactiveBadge
      + (t.points > 0 ? '<span class="badge badge-apricot">+' + t.points + ' 點</span>' : '')
      + '    </div>'
      + '    <h3 class="card-title">#' + t.shortId + ' ' + escapeHtml(t.name) + '</h3>'
      + '    <div class="card-meta">週期：' + cycleText + rewardText + '</div>'
      + '    <div class="card-meta">上次完成：' + (t.lastDoneDate || '無') + (t.nextDueDate ? ('｜下次到期：' + t.nextDueDate) : '') + '</div>'
      + '  </div>'
      + '</div>'
      + '<div class="card-actions">'
      + (t.isActive ? '<button type="button" class="btn btn-primary btn-sm js-lib-checkin" data-task-id="' + escapeHtml(t.taskId) + '">打卡</button>' : '')
      + '  <button type="button" class="btn btn-subtle btn-sm js-lib-edit" data-task-id="' + escapeHtml(t.taskId) + '">編輯設定</button>'
      + '</div>'
      + '</div>';
  }).join('');

  container.querySelectorAll('.js-lib-checkin').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openCheckinModal(btn.getAttribute('data-task-id'));
    });
  });

  container.querySelectorAll('.js-lib-edit').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openTaskModal(btn.getAttribute('data-task-id'));
    });
  });
}

/* ================= 頁籤 3：點數與紀錄 ================= */

function renderPointsTab() {
  const data = AppState.initData;
  const me = data.currentUser;
  const stats = data.stats;

  document.getElementById('myBalanceValue').textContent = String(me.cachedBalance || 0);
  document.getElementById('myPendingPointsValue').textContent = String(stats.pendingPoints || 0);
  document.getElementById('myMonthEarnedValue').textContent = String(stats.monthEarnedPoints || 0);

  // 家庭成員小榜
  const board = document.getElementById('familyBoardContainer');
  board.innerHTML = (data.familySummary || []).map(function (m) {
    return '<div class="family-member-row">'
      + '<span><strong>' + escapeHtml(m.displayName) + '</strong></span>'
      + '<span>可用 <strong>' + m.cachedBalance + '</strong> 點｜待歸戶 ' + m.pendingPoints + ' 點</span>'
      + '</div>';
  }).join('');

  // 未領取次數獎勵
  const rewards = data.unclaimedRewards || [];
  const claimAllBtn = document.getElementById('claimAllRewardsBtn');
  claimAllBtn.classList.toggle('hidden', rewards.length <= 1);

  const rewardsContainer = document.getElementById('unclaimedRewardsContainer');
  if (rewards.length === 0) {
    rewardsContainer.innerHTML = '';
  } else {
    rewardsContainer.innerHTML = rewards.map(function (r) {
      return '<div class="card" style="background-color:var(--apricot-bg);">'
        + '<div class="card-top">'
        + '  <div class="card-title-wrap">'
        + '    <h3 class="card-title">' + escapeHtml(r.taskNameSnapshot) + '</h3>'
        + '    <div class="card-meta">完成滿 ' + r.milestoneCountSnapshot + ' 次達標獎勵</div>'
        + '  </div>'
        + '  <button type="button" class="btn btn-apricot btn-sm js-claim-reward" data-reward-id="' + escapeHtml(r.rewardId) + '">'
        + '    領取 +' + r.bonusSnapshot + ' 點</button>'
        + '</div>'
        + '</div>';
    }).join('');

    rewardsContainer.querySelectorAll('.js-claim-reward').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        await withButtonLock(btn, async function () {
          try {
            const res = await callGasApi('claimReward', { rewardId: btn.getAttribute('data-reward-id') });
            showToast('成功領取 +' + res.totalClaimedPoints + ' 點！');
            await refreshInBackground();
          } catch (err) {
            showToast(err.message || '領取失敗');
          }
        });
      });
    });
  }

  // 有設定獎勵之項目累積進度
  const milestoneTasks = (data.tasks || []).filter(function (t) {
    return t.isActive && t.milestoneCount > 0 && t.milestoneBonus > 0;
  });
  const progContainer = document.getElementById('milestoneProgressContainer');
  if (milestoneTasks.length === 0) {
    progContainer.innerHTML = '<div class="empty-state">尚未設定任何累積次數獎勵項目。</div>';
  } else {
    progContainer.innerHTML = milestoneTasks.map(function (t) {
      const p = (data.myProgress || {})[t.taskId] || { cycleCount: 0, pendingCount: 0 };
      const pct = Math.min(100, Math.round((p.cycleCount / t.milestoneCount) * 100));
      const pendingText = p.pendingCount > 0 ? ('｜待歸戶 ' + p.pendingCount + ' 筆') : '';
      return '<div class="card">'
        + '<div class="mini-progress-label"><strong>' + escapeHtml(t.name) + '</strong><span>贈 +' + t.milestoneBonus + ' 點</span></div>'
        + '<div class="mini-progress-label"><span>目前累積 ' + p.cycleCount + ' / ' + t.milestoneCount + ' 次' + pendingText + '</span></div>'
        + '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div>'
        + '</div>';
    }).join('');
  }

  renderCheckinHistory();
}

async function loadPointLedger(options) {
  const container = document.getElementById('ledgerListContainer');
  if (!AppState.ledgerLoaded) {
    container.innerHTML = '<div class="empty-state">載入點數明細中...</div>';
  }
  try {
    const res = await callGasApi('getPointLedger', { filter: AppState.ledgerFilter }, options || { silent: true });
    AppState.ledgerItems = res.items || [];
    AppState.ledgerLoaded = true;
    renderPointLedger();
  } catch (err) {
    container.innerHTML = '<div class="empty-state">無法載入明細：' + escapeHtml(err.message) + '</div>';
  }
}

function renderPointLedger() {
  const container = document.getElementById('ledgerListContainer');
  const items = AppState.ledgerItems || [];
  if (items.length === 0) {
    container.innerHTML = '<div class="empty-state">目前沒有符合條件的點數紀錄。</div>';
    return;
  }
  container.innerHTML = items.map(function (l) {
    const amt = Number(l.amount || 0);
    const amtClass = amt >= 0 ? 'text-positive' : 'text-negative';
    const amtText = amt >= 0 ? ('+' + amt) : String(amt);
    const timeText = String(l.createdAt || '').slice(0, 16).replace('T', ' ');
    return '<div class="card">'
      + '<div class="card-top">'
      + '  <div class="card-title-wrap">'
      + '    <h3 class="card-title">' + escapeHtml(l.title) + '</h3>'
      + '    <div class="card-meta">' + escapeHtml(timeText) + '｜結餘 ' + l.balanceAfter + ' 點</div>'
      + '  </div>'
      + '  <div class="' + amtClass + '" style="font-size:16px;">' + amtText + ' 點</div>'
      + '</div>'
      + '</div>';
  }).join('');
}

function renderCheckinHistory() {
  const logs = AppState.initData.recentLogs || [];
  const taskMap = getTaskMap();
  const userMap = getUserMap();
  const container = document.getElementById('historyListContainer');

  if (logs.length === 0) {
    container.innerHTML = '<div class="empty-state">近 30 天尚無打卡歷史紀錄。</div>';
    return;
  }

  container.innerHTML = logs.map(function (l) {
    const task = taskMap[l.taskId] || { name: '項目' };
    const member = userMap[l.userId] || { displayName: '成員' };
    let badge = '<span class="badge badge-apricot">待歸戶</span>';
    if (l.status === 'SETTLED') badge = '<span class="badge badge-sage">已歸戶</span>';
    if (l.status === 'REJECTED') badge = '<span class="badge badge-coral">不可歸戶</span>';

    return '<div class="card">'
      + '<div class="card-top">'
      + '  <div class="card-title-wrap">'
      + '    <div style="margin-bottom:4px;">' + badge + '</div>'
      + '    <h3 class="card-title">' + escapeHtml(member.displayName) + ' · ' + escapeHtml(task.name) + '</h3>'
      + '    <div class="card-meta">完成日：' + escapeHtml(l.completedDate) + (l.note ? ('｜' + escapeHtml(l.note)) : '') + '</div>'
      + (l.rejectReason ? '<div class="card-meta" style="color:var(--coral-text);">駁回原因：' + escapeHtml(l.rejectReason) + '</div>' : '')
      + '  </div>'
      + '</div>'
      + '</div>';
  }).join('');
}

/* ================= Modal 對話框 ================= */

function openModal(title, bodyHtml) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = bodyHtml;
  document.getElementById('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
  document.getElementById('modalBody').innerHTML = '';
}

function openConfirmModal(title, message, onConfirm) {
  openModal(title, '<div class="stack-form">'
    + '<p style="margin:0;color:var(--text-secondary);">' + escapeHtml(message) + '</p>'
    + '<div style="display:flex;gap:8px;justify-content:flex-end;">'
    + '  <button type="button" class="btn btn-subtle" id="confirmCancelBtn">取消</button>'
    + '  <button type="button" class="btn btn-coral" id="confirmOkBtn">確認</button>'
    + '</div></div>');

  document.getElementById('confirmCancelBtn').addEventListener('click', closeModal);
  document.getElementById('confirmOkBtn').addEventListener('click', async function () {
    try {
      await onConfirm(this);
    } catch (err) {
      showToast(err.message || '操作失敗');
    }
  });
}

function openCheckinModal(taskId) {
  const task = getTaskMap()[taskId];
  if (!task) return;
  const today = AppState.initData.stats.today;
  openModal('打卡：' + task.name, '<form id="checkinForm" class="stack-form">'
    + (task.description ? '<div class="card" style="background:var(--bg-subtle);box-shadow:none;"><div class="card-meta" style="margin:0;"><strong>項目說明：</strong>' + escapeHtml(task.description) + '</div></div>' : '')
    + '<div><label class="form-label" for="ciDate">完成日期（不可晚於今日）</label>'
    + '<input id="ciDate" type="date" class="form-input" max="' + today + '" value="' + today + '" required /></div>'
    + '<div><label class="form-label" for="ciNote">備註（選填）</label>'
    + '<textarea id="ciNote" class="form-textarea" placeholder="例如：已更換濾心型號 / 順便擦拭外殼"></textarea></div>'
    + '<button id="ciSubmitBtn" type="submit" class="btn btn-primary btn-block">送出打卡</button>'
    + '</form>');

  document.getElementById('checkinForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = document.getElementById('ciSubmitBtn');
    await withButtonLock(btn, async function () {
      try {
        await callGasApi('createCheckin', {
          taskId: taskId,
          completedDate: document.getElementById('ciDate').value,
          note: document.getElementById('ciNote').value.trim()
        });
        closeModal();
        showToast('打卡完成！將於 12 小時後自動歸戶');
        await refreshInBackground();
      } catch (err) {
        showToast(err.message || '打卡失敗');
      }
    });
  });
}

function openEditLogModal(logId) {
  const log = (AppState.initData.recentLogs || []).find(function (l) { return l.logId === logId; });
  if (!log) return;
  const today = AppState.initData.stats.today;
  openModal('編輯打卡紀錄', '<form id="editLogForm" class="stack-form">'
    + '<div><label class="form-label" for="elDate">完成日期</label>'
    + '<input id="elDate" type="date" class="form-input" max="' + today + '" value="' + escapeHtml(log.completedDate) + '" required /></div>'
    + '<div><label class="form-label" for="elNote">備註</label>'
    + '<textarea id="elNote" class="form-textarea">' + escapeHtml(log.note) + '</textarea></div>'
    + '<button id="elSubmitBtn" type="submit" class="btn btn-primary btn-block">儲存修改</button>'
    + '</form>');

  document.getElementById('editLogForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = document.getElementById('elSubmitBtn');
    await withButtonLock(btn, async function () {
      try {
        await callGasApi('updateCheckin', {
          logId: logId,
          completedDate: document.getElementById('elDate').value,
          note: document.getElementById('elNote').value.trim()
        });
        closeModal();
        showToast('已更新打卡紀錄');
        await refreshInBackground();
      } catch (err) {
        showToast(err.message || '更新失敗');
      }
    });
  });
}

function openRejectLogModal(logId) {
  openModal('標記不可歸戶', '<form id="rejectLogForm" class="stack-form">'
    + '<div><label class="form-label" for="rlReason">原因（選填）</label>'
    + '<input id="rlReason" type="text" class="form-input" placeholder="例如：誤按或尚未完成" /></div>'
    + '<button id="rlSubmitBtn" type="submit" class="btn btn-coral btn-block">確認標記不可歸戶</button>'
    + '</form>');

  document.getElementById('rejectLogForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = document.getElementById('rlSubmitBtn');
    await withButtonLock(btn, async function () {
      try {
        await callGasApi('rejectCheckin', {
          logId: logId,
          rejectReason: document.getElementById('rlReason').value.trim()
        });
        closeModal();
        showToast('已標記為不可歸戶');
        await refreshInBackground();
      } catch (err) {
        showToast(err.message || '操作失敗');
      }
    });
  });
}

function openTaskModal(taskId) {
  const isEdit = Boolean(taskId);
  const task = isEdit ? getTaskMap()[taskId] : {
    category: 'cleaning',
    name: '',
    description: '',
    intervalDays: 7,
    initialLastDoneDate: '',
    points: 0,
    milestoneCount: 0,
    milestoneBonus: 0,
    isActive: true
  };
  const isAdmin = AppState.initData.currentUser.role === 'admin';
  const today = AppState.initData.stats.today;
  const readonlyAttr = isAdmin ? '' : 'disabled';

  openModal(isEdit ? '編輯項目' : '新增項目', '<form id="taskForm" class="stack-form">'
    + '<div><label class="form-label" for="tfCategory">分類</label>'
    + '<select id="tfCategory" class="form-select">'
    + '  <option value="cleaning"' + (task.category === 'cleaning' ? ' selected' : '') + '>日常打掃</option>'
    + '  <option value="maintenance"' + (task.category === 'maintenance' ? ' selected' : '') + '>物品清洗 / 更換</option>'
    + '</select></div>'
    + '<div><label class="form-label" for="tfName">項目名稱</label>'
    + '<input id="tfName" type="text" class="form-input" value="' + escapeHtml(task.name) + '" required /></div>'
    + '<div><label class="form-label" for="tfDesc">內容說明 / 耗材型號</label>'
    + '<textarea id="tfDesc" class="form-textarea">' + escapeHtml(task.description) + '</textarea></div>'
    + '<div><label class="form-label" for="tfInterval">重複週期天數（0 表示不定期／純紀錄）</label>'
    + '<input id="tfInterval" type="number" min="0" class="form-input" value="' + Number(task.intervalDays || 0) + '" required /></div>'
    + '<div><label class="form-label" for="tfInitDate">上次完成日（選填）</label>'
    + '<input id="tfInitDate" type="date" class="form-input" max="' + today + '" value="' + escapeHtml(task.initialLastDoneDate || '') + '" /></div>'
    + '<div class="admin-box">'
    + '  <div style="font-size:13px;font-weight:700;color:var(--apricot-text);"><i class="fa-solid fa-shield-halved"></i> 點數與次數獎勵設定' + (isAdmin ? '（管理員可編輯）' : '（僅管理員可修改）') + '</div>'
    + '  <div><label class="form-label" for="tfPoints">單次完成點數</label>'
    + '  <input id="tfPoints" type="number" min="0" class="form-input" value="' + Number(task.points || 0) + '" ' + readonlyAttr + ' /></div>'
    + '  <div><label class="form-label" for="tfMCount">每滿幾次發放獎勵（0 表關閉）</label>'
    + '  <input id="tfMCount" type="number" min="0" class="form-input" value="' + Number(task.milestoneCount || 0) + '" ' + readonlyAttr + ' /></div>'
    + '  <div><label class="form-label" for="tfMBonus">達標獎勵點數</label>'
    + '  <input id="tfMBonus" type="number" min="0" class="form-input" value="' + Number(task.milestoneBonus || 0) + '" ' + readonlyAttr + ' /></div>'
    + '</div>'
    + '<button id="tfSubmitBtn" type="submit" class="btn btn-primary btn-block">' + (isEdit ? '儲存變更' : '新增項目') + '</button>'
    + (isEdit && task.isActive ? '<button id="tfDeactivateBtn" type="button" class="btn btn-coral-outline btn-block">停用此項目</button>' : '')
    + '</form>');

  document.getElementById('taskForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = document.getElementById('tfSubmitBtn');
    await withButtonLock(btn, async function () {
      const payload = {
        taskId: taskId || undefined,
        category: document.getElementById('tfCategory').value,
        name: document.getElementById('tfName').value.trim(),
        description: document.getElementById('tfDesc').value.trim(),
        intervalDays: parseInt(document.getElementById('tfInterval').value, 10) || 0,
        initialLastDoneDate: document.getElementById('tfInitDate').value
      };
      if (isAdmin) {
        payload.points = parseInt(document.getElementById('tfPoints').value, 10) || 0;
        payload.milestoneCount = parseInt(document.getElementById('tfMCount').value, 10) || 0;
        payload.milestoneBonus = parseInt(document.getElementById('tfMBonus').value, 10) || 0;
      }
      try {
        await callGasApi(isEdit ? 'updateTask' : 'createTask', payload);
        closeModal();
        showToast(isEdit ? '項目已更新' : '項目已新增');
        await refreshInBackground();
      } catch (err) {
        showToast(err.message || '儲存失敗');
      }
    });
  });

  if (isEdit && task.isActive) {
    document.getElementById('tfDeactivateBtn').addEventListener('click', function () {
      openConfirmModal('停用項目', '確定要停用「' + task.name + '」嗎？歷史打卡與獎勵紀錄仍會保留。', async function (confirmBtn) {
        await withButtonLock(confirmBtn, async function () {
          await callGasApi('deactivateTask', { taskId: taskId });
          closeModal();
          showToast('項目已停用');
          await refreshInBackground();
        });
      });
    });
  }
}
