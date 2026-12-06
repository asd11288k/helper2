// ---------- v1.1.42 #5：左右滑「真跟手」平移导航（覆盖页整页 translateX 跟手，对齐列表↔对话体验） ----------
// 对话层：右滑=列表抽屉跟手拉出(width)；左滑=设置页从右侧跟手推进来。
// 列表层：左滑=抽屉跟手收回。
// 覆盖页层(user/skills/tools/plugins/prompt)：右滑=本页跟手向右滑出露出下层(拉出列表)。
// 设置层：中间三分区常驻物理并排在 #settingsTrack 上，左右滑=轨道1:1跟手平移、松手吸附切分区；边界(Models右滑/About左滑)=整页跟手滑出回对话。
// 浮层/表单/拖拽模式一律不劫持。点底栏三按钮仍无动画秒切(switchTab不带dir)，本模块只额外提供左右滑跟手。
const SIDEBAR_W = 216;
const SWIPE_THRESHOLD = 46;   // 松手吸附阈值(px)
function isPageVisible(el) { return el && el.style && (el.style.display === 'flex' || el.style.display === 'block'); }
const ALL_MODAL_IDS = [
  'notifyModal', 'imgLightbox', 'fullInputModal', 'providerModal',
  'memModal', 'wbModal', 'piModal', 'skModal', 'plgModal',
  'toolTestModal', 'backupModal', 'wsPreviewModal', 'modal', 'msgEdit',
  'modelPicker', 'chForm', 'skForm', 'mtCellModal', 'mtTableModal', 'mtModelModal', 'avatarCropModal', 'wbNewBookModal', 'htmlPreviewModal'
];
function topmostFloat() {
  for (let i = 0; i < ALL_MODAL_IDS.length; i++) {
    if (isPageVisible($(ALL_MODAL_IDS[i]))) return true;
  }
  return isPageVisible($('msgMenu')) || isPageVisible($('roleCenterPage')) || isPageVisible($('toolsPage')) ||
    (channelPicker && (channelPicker.style.display === 'flex' || channelPicker.style.display === 'block'));
}
function swipeLayer() {
  if (dragMode) return 'drag';
  if (topmostFloat()) return 'float';
  if (isPageVisible($('wbEntriesPage'))) return 'wbEntries';
  if (isPageVisible($('memTablePage'))) return 'memTable';
  if (isPageVisible($('userPage'))) return 'user';
  if (isPageVisible($('skillsPage'))) return 'skills';
  if (isPageVisible($('toolsPage'))) return 'tools';
  if (isPageVisible($('pluginsPage'))) return 'plugins';
  if (isPageVisible($('promptOverridePage'))) return 'promptOverride';
  if (isPageVisible($('logsPage'))) return 'logs';
  if (isPageVisible($('wsFilesPage'))) return 'wsFiles';
  if (isPageVisible($('promptPage'))) return 'prompt';
  if (isPageVisible(settingsPageEl)) return 'settings';
  if (sidebarEl && !sidebarEl.classList.contains('collapsed')) return 'list';
  return 'chat';
}
// v1.1.45 #1：curSettingsTab() 已删除——分区定位统一走 settingsIdx()（读 .sec.on，与轨道位移同源）
// 覆盖页 el 映射
function layerEl(lay) {
  return lay === 'wbEntries' ? $('wbEntriesPage') : lay === 'memTable' ? $('memTablePage') : lay === 'user' ? $('userPage') : lay === 'skills' ? skillsPageEl : lay === 'tools' ? $('toolsPage')
    : lay === 'plugins' ? $('pluginsPage') : lay === 'promptOverride' ? $('promptOverridePage') : lay === 'wsFiles' ? $('wsFilesPage') : lay === 'logs' ? $('logsPage') : lay === 'prompt' ? $('promptPage') : lay === 'settings' ? settingsPageEl : null;
}
// —— 跟手平移底层工具 ——
function winW() { return (document.documentElement && document.documentElement.clientWidth) || (window.innerWidth) || 360; }
function setX(el, x) { if (!el || !el.style) return; el.style.transition = 'none'; el.style.transform = 'translate3d(' + Math.round(x) + 'px, 0, 0)'; }
function settleX(el, x, done) {
  if (!el || !el.style) { if (done) done(); return; }
  el.style.transition = 'transform .22s cubic-bezier(.22, 1, .36, 1)'; el.style.transform = 'translate3d(' + Math.round(x) + 'px, 0, 0)';
  if (done) setTimeout(function () { el.style.transition = ''; if (done) done(); }, 230);
}
function clearX(el) { if (el && el.style) { el.style.transform = ''; el.style.transition = ''; } }
// —— 列表抽屉跟手(width) ——
function sidebarPreviewW(w) {
  if (!sidebarEl || !sidebarEl.style) return;
  const clamped = Math.max(0, Math.min(SIDEBAR_W, Math.round(w)));
  const tx = clamped - SIDEBAR_W;
  sidebarEl.style.transition = 'none';
  sidebarEl.classList.remove('collapsed');
  sidebarEl.style.setProperty('transform', 'translate3d(' + tx + 'px, 0, 0)', 'important');
  const sc = $('sideScrim');
  if (sc) {
    sc.classList.toggle('show', clamped > 2);
    sc.style.transition = 'none';
    sc.style.opacity = String((clamped / SIDEBAR_W).toFixed(3));
  }
}
function sidebarSetOpen(open) {
  if (!sidebarEl || !sidebarEl.style) return;
  sidebarEl.style.transition = '';
  sidebarEl.style.removeProperty('transform');
  if (open) { sidebarEl.classList.remove('collapsed'); }
  else { sidebarEl.classList.add('collapsed'); }
  const sc = $('sideScrim');
  if (sc) { sc.style.transition = ''; sc.style.opacity = ''; }
  syncSideScrim();
}
// —— 覆盖页跟手滑出回上层(列表) ——
function dragPeekPage(el) { el.style.display = 'flex'; if (el.classList) el.classList.remove('slide-r'); setX(el, winW()); } // 进入预览前放右外
function dragSettleOut(el, goOut) {   // 覆盖页：goOut=滑出关闭 / 否则滑回
  if (goOut) { settleX(el, winW(), function () { el.style.display = 'none'; clearX(el); }); }
  else settleX(el, 0, function () { clearX(el); });
}
// —— v1.1.45 #1：设置三分区改用"常驻物理并排轨道 #settingsTrack"（见 switchTab/trackPlace）。
//    v1.1.44 那套"拖起时临时把三页拼成 flex 轨道"的方案已整体删除：它建在 overflow-y:auto 的
//    容器上，会隐式开启横向滚动与 translateX 打架，且容器 padding 跟着平移 → 两页接缝漏白，
//    观感正是用户反馈的"两个页面是分开的、只是加了过渡动画"。

let swStartX = 0, swStartY = 0, swActive = false, swLayer = '', swEl = null, swKind = '', swBasePx = 0;
document.addEventListener('touchstart', (ev) => {
  const t = ev.touches && ev.touches[0]; if (!t) return;
  swStartX = t.clientX; swStartY = t.clientY; swActive = false;
  const _inCode = ev.target && ev.target.closest && ev.target.closest('.md-pre-wrap, pre.md-pre, .md-live-card, .md-live-frame, .mt-table-wrap, .mt-tabs, .mt-tabs-bar, .mt-tabs-section');
  swLayer = _inCode ? 'float' : swipeLayer();
  swEl = layerEl(swLayer); swKind = '';
  // v1.1.45 #1：记录拖起时轨道基准位移，之后按 1:1 增量跟手（无需临时拼布局，页面本来就物理并排）
  swBasePx = (swLayer === 'settings') ? (-settingsIdx() * settingsW()) : 0;
}, { passive: true });
document.addEventListener('touchmove', (ev) => {
  if (dragMode || dragActiveId) { swActive = false; return; }
  const t = ev.touches && ev.touches[0]; if (!t) return;
  const dx = t.clientX - swStartX, dy = t.clientY - swStartY;
  if (!swActive) {
    if (swLayer === 'float' || swLayer === 'drag') return;
    if (Math.abs(dx) > Math.abs(dy) * 1.3 && Math.abs(dx) > 14) swActive = true; else return;
  }
  const W = winW();
  if (swLayer === 'chat') {
    if (dx > 0) { swKind = 'list'; sidebarPreviewW(dx); }
    else { swKind = 'none'; return; }
  } else if (swLayer === 'list') {
    swKind = 'list'; sidebarPreviewW(SIDEBAR_W + dx);                           // 左滑收列表
  } else if (swLayer === 'settings') {
    const idx = settingsIdx(), TW = settingsW(), N = SETTINGS_TABS.length;
    let tgt = -1;
    if (dx < 0 && idx < N - 1) tgt = idx + 1;   // 左滑→下一分区
    else if (dx > 0 && idx > 0) tgt = idx - 1;   // 右滑→上一分区
    if (tgt >= 0) {
      // v1.1.45 #1：轨道本就物理并排，位移 = 基准 + 手指增量，1:1 跟手，两页永远首尾相接
      swKind = 'tab';
      // 单次拖拽最多跨一格：夹在 [basePx-TW, basePx+TW] 且不出首尾格
      const lo = Math.max(-(N - 1) * TW, swBasePx - TW), hi = Math.min(0, swBasePx + TW);
      trackPlace(Math.max(lo, Math.min(hi, swBasePx + dx)), false);
    } else if (idx === 0 && dx > 0) {
      swKind = 'pageOut';
      trackPlace(swBasePx, false);   // 保证轨道归位（避免半途改向留下的偏移）
      setX(settingsPageEl, Math.max(0, dx));   // 仅第一页（模型设置）允许右滑退出回主对话
    } else {
      swKind = 'edgeLock';           // 最右侧「关于」页已到边界，禁止继续左滑退出回主对话
      trackPlace(swBasePx, false);
    }
  } else if (swEl) { // 覆盖页右滑整页跟手滑出
    swKind = 'pageOut'; setX(swEl, Math.max(0, dx));
  }
  if (ev.preventDefault) ev.preventDefault();
}, { passive: false });
const swipeEnd = (ev) => {
  if (dragMode || dragActiveId) { swActive = false; return; }
  if (!swActive) return;
  const t = (ev.changedTouches && ev.changedTouches[0]) || null;
  const dx = (t ? t.clientX : swStartX) - swStartX;
  const lay = swLayer, kind = swKind, el = swEl; swActive = false;
  const TH = SWIPE_THRESHOLD;
  if (lay === 'chat') {
    if (kind === 'list') { if (dx >= TH) sidebarSetOpen(true); else sidebarSetOpen(false); }
    else sidebarSetOpen(false);
  } else if (lay === 'list') {
    if (dx <= -TH) sidebarSetOpen(false); else sidebarSetOpen(true);
  } else if (lay === 'settings') {
    if (kind === 'tab') {   // v1.1.45 #1：松手吸附——过阈值进邻格，否则弹回本格；两页始终物理相连，无收口竞态
      const idx = settingsIdx(), TW = settingsW();
      let ni = idx;
      if (dx <= -TH && idx < SETTINGS_TABS.length - 1) ni = idx + 1;
      else if (dx >= TH && idx > 0) ni = idx - 1;
      switchTab(SETTINGS_TABS[ni], true);   // 吸附(带 .22s ease)；ni===idx 时即"弹回本格"
    } else if (kind === 'pageOut') {   // 仅第一页右滑退出回主对话，关闭后确保停留在第一页
      if (dx >= TH) settleX(settingsPageEl, winW(), function () { settingsPageEl.style.display = 'none'; clearX(settingsPageEl); switchTab('Models', false); });
      else settleX(settingsPageEl, 0, function () { clearX(settingsPageEl); });
    }
  } else if (el) {
    if (kind === 'pageOut' && dx >= TH) {
      if (lay === 'user' && $('userSetting') && $('userSetting').value !== _userSettingSnap) {
        dragSettleOut(el, false);
        tryCloseUserPageGuarded();
        return;
      }
      if (lay === 'memTable' && sidebarEl) { sidebarEl.classList.add('collapsed'); syncSideScrim(); }
      dragSettleOut(el, true);
      if (lay !== 'wbEntries' && lay !== 'memTable' && lay !== 'promptOverride' && lay !== 'logs' && lay !== 'wsFiles') sidebarSetOpen(true);
    } else dragSettleOut(el, false);
  }
};
document.addEventListener('touchend', swipeEnd, { passive: true });
document.addEventListener('touchcancel', swipeEnd, { passive: true });
// ---------- v1.2.3 原生交互增强：大图预览 / 阅读字号 / 会话搜索 ----------
if ($('imgLightbox')) $('imgLightbox').addEventListener('click', () => { $('imgLightbox').style.display = 'none'; });

function applyFontSize(sz, save) {
  const map = { small: '13px', normal: '15px', large: '17px' };
  const key = map[sz] ? sz : 'normal';
  if (document.documentElement && document.documentElement.style) {
    document.documentElement.style.setProperty('--chatFontSize', map[key]);
  }
  ['Small', 'Normal', 'Large'].forEach(k => {
    const el = $('fs' + k);
    if (el) el.className = (k.toLowerCase() === key) ? 'on' : '';
  });
  try { localStorage.setItem('helper_font_size', key); } catch (e) {}
  if (save) { haptic(10); showToast('已切换为' + (key === 'small' ? '小字号' : key === 'large' ? '大字号' : '标准字号')); }
}
try { applyFontSize(localStorage.getItem('helper_font_size') || 'normal', false); } catch (e) {}
if ($('fsSmall')) $('fsSmall').addEventListener('click', () => applyFontSize('small', true));
if ($('fsNormal')) $('fsNormal').addEventListener('click', () => applyFontSize('normal', true));
if ($('fsLarge')) $('fsLarge').addEventListener('click', () => applyFontSize('large', true));

let searchHits = [], searchCursor = -1;
function runChatSearch() {
  searchHits.forEach(el => el.classList && el.classList.remove('search-hit'));
  searchHits = []; searchCursor = -1;
  const q = ($('chatSearchInput') && $('chatSearchInput').value || '').trim().toLowerCase();
  if (!q || !chatEl || !chatEl.querySelectorAll) {
    if ($('chatSearchStat')) $('chatSearchStat').textContent = '';
    return;
  }
  chatEl.querySelectorAll('.msg').forEach(m => {
    if ((m.textContent || '').toLowerCase().indexOf(q) >= 0) searchHits.push(m);
  });
  if ($('chatSearchStat')) $('chatSearchStat').textContent = searchHits.length ? ('1/' + searchHits.length) : '0 条';
  if (searchHits.length) jumpSearchHit(0);
}
function jumpSearchHit(idx) {
  searchHits.forEach(el => el.classList && el.classList.remove('search-hit'));
  if (!searchHits.length) return;
  searchCursor = ((idx % searchHits.length) + searchHits.length) % searchHits.length;
  const target = searchHits[searchCursor];
  if (target.classList) target.classList.add('search-hit');
  if (target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if ($('chatSearchStat')) $('chatSearchStat').textContent = (searchCursor + 1) + '/' + searchHits.length;
}
if ($('chatSearchBtn')) $('chatSearchBtn').addEventListener('click', () => {
  const bar = $('chatSearchBar');
  if (!bar) return;
  const show = bar.style.display !== 'flex';
  bar.style.display = show ? 'flex' : 'none';
  if (show && $('chatSearchInput')) $('chatSearchInput').focus();
  else { searchHits.forEach(el => el.classList && el.classList.remove('search-hit')); searchHits = []; }
});
if ($('chatSearchClose')) $('chatSearchClose').addEventListener('click', () => {
  if ($('chatSearchBar')) $('chatSearchBar').style.display = 'none';
  searchHits.forEach(el => el.classList && el.classList.remove('search-hit'));
  searchHits = [];
});
if ($('chatSearchInput')) $('chatSearchInput').addEventListener('input', runChatSearch);
if ($('chatSearchNext')) $('chatSearchNext').addEventListener('click', () => jumpSearchHit(searchCursor + 1));
// ---------- v1.2.4 顶栏更多菜单 + 开发者沙箱文件页 ----------
function closeChatMore() { if ($('chatMoreMenu')) $('chatMoreMenu').classList.remove('open'); if (typeof syncSheetScrim === 'function') syncSheetScrim(); }
if ($('chatMoreBtn')) $('chatMoreBtn').addEventListener('click', ev => {
  ev.stopPropagation();
  haptic(10);
  if ($('chatMoreMenu')) $('chatMoreMenu').classList.toggle('open'); if (typeof syncSheetScrim === 'function') syncSheetScrim();
});
if ($('chatMoreMenu')) {
  $('chatMoreMenu').addEventListener('click', () => closeChatMore());
  document.addEventListener('click', ev => {
    const m = $('chatMoreMenu'), b = $('chatMoreBtn');
    if (m && m.classList.contains('open') && (!m.contains || !m.contains(ev.target)) && ev.target !== b) closeChatMore();
  });
}
function openWsFilesPage() { slideOpen($('wsFilesPage')); loadWorkspaceFiles(); }
function closeWsFilesPage() { slideClose($('wsFilesPage')); }
if ($('devWsFilesBtn')) $('devWsFilesBtn').addEventListener('click', openWsFilesPage);
if ($('wsFilesBackBtn')) $('wsFilesBackBtn').addEventListener('click', closeWsFilesPage);
// ---------- v1.2.5 空会话优雅欢迎引导 + 自动管理底部提示显隐 ----------
function refreshEmptyHero() {
  if (!chatEl) return;
  const oldHero = chatEl.querySelector && chatEl.querySelector('.empty-hero');
  const hasMsgs = chatEl.querySelectorAll && chatEl.querySelectorAll('.msg').length > 0;
  if (hasMsgs) { if (oldHero) oldHero.remove(); return; }
  const agName = ($('agentName') && $('agentName').textContent) || '小助手';
  const agSub = ($('agentSetting') && $('agentSetting').textContent) || '随时为你解答、搜索实时资讯或沉淀长期记忆';
  const _curKey = (currentId || '') + '|' + agName;
  if (oldHero && oldHero.dataset && oldHero.dataset.heroKey === _curKey) return;
  if (oldHero) oldHero.remove();
  const hero = document.createElement('div');
  hero.className = 'empty-hero';
  hero.dataset.heroKey = _curKey;
  hero.innerHTML = (function(){ const _ca = agents.find(x => x.id === currentId); const _caAva = typeof effectiveAvatarOf === 'function' ? effectiveAvatarOf(_ca) : (_ca && _ca.avatar); return _caAva ? ('<img class="empty-ava-img" src="' + _caAva + '" alt="" />') : ('<div class="empty-avatar">' + escHtml(Array.from(agName)[0] || '助') + '</div>'); })() +
    '<div class="empty-title">' + escHtml(agName) + '</div>' +
    '<div class="empty-sub">' + escHtml(agSub.slice(0, 60)) + '</div>' +
    '<div class="quick-starter">' +
    '<button class="qs-pill" data-q="搜一下今天有什么值得关注的新闻">🔍 搜一下今天热点</button>' +
    '<button class="qs-pill" data-q="帮我记住：我喜欢简洁、直接、有条理的中文回答">🧠 记住我的回答偏好</button>' +
    '<button class="qs-pill" data-q="现在是北京时间几点？">⏰ 现在几点了</button>' +
    '</div>';
  hero.querySelectorAll('.qs-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      haptic(10);
      if (inputEl) { inputEl.value = btn.getAttribute('data-q') || ''; send(); }
    });
  });
  chatEl.appendChild(hero);
}
if (typeof MutationObserver !== 'undefined' && chatEl) {
  new MutationObserver(() => refreshEmptyHero()).observe(chatEl, { childList: true });
  setTimeout(refreshEmptyHero, 0);
  setTimeout(refreshEmptyHero, 300);
  setTimeout(refreshEmptyHero, 900);
}

// ---------- v1.3.0：输入框全屏编辑 ----------
function openFullInput() {
  const m = $('fullInputModal'), t = $('fiText');
  if (!m || !t) return;
  t.value = inputEl ? inputEl.value : '';
  if ($('fiCount')) $('fiCount').textContent = t.value.length + ' 字';
  m.style.display = 'flex';
  setTimeout(() => { t.focus(); }, 60);
}
function closeFullInput(syncBack) {
  const m = $('fullInputModal'), t = $('fiText');
  if (syncBack && inputEl && t) {
    inputEl.value = t.value;
    setControlRowHeight(measureInputContentHeight());
    renderInputMirror();
  }
  if (m) m.style.display = 'none';
}
if ($('expandInputBtn')) $('expandInputBtn').addEventListener('click', ev => { ev.stopPropagation(); openFullInput(); });
if ($('fiCloseBtn')) $('fiCloseBtn').addEventListener('click', () => closeFullInput(true));
if ($('fiDoneBtn')) $('fiDoneBtn').addEventListener('click', () => { closeFullInput(true); if (inputEl) inputEl.focus(); });
if ($('fiClearBtn')) $('fiClearBtn').addEventListener('click', () => { if ($('fiText')) { $('fiText').value = ''; if ($('fiCount')) $('fiCount').textContent = '0 字'; $('fiText').focus(); } });
if ($('fiText')) $('fiText').addEventListener('input', () => { if ($('fiCount')) $('fiCount').textContent = $('fiText').value.length + ' 字'; });
if ($('fiSendBtn')) $('fiSendBtn').addEventListener('click', () => {
  closeFullInput(true);
  if (inputEl && inputEl.value.trim()) send();
});


// ========== v1.3.2 核心交互与角色卡/世界书/提示词插入/工具三合一模块 ==========
// 1) 强制发送（AI 回复中插话：自动打断并保留半成品，再发送新消息）
if ($('forceSendBtn')) $('forceSendBtn').addEventListener('click', () => {
  if (!busy) return;
  const txt = inputEl ? inputEl.value.trim() : '';
  if (!txt) return;
  haptic(12);
  onSendCancel('用户在回复中途插入了新消息');
  setTimeout(() => {
    if (inputEl && !busy) send();
    else {
      const waitIv = setInterval(() => {
        if (!busy) { clearInterval(waitIv); if (inputEl && inputEl.value.trim()) send(); }
      }, 60);
      setTimeout(() => clearInterval(waitIv), 2000);
    }
  }, 80);
});

// 2) 消息长按菜单支持滑屏取消 (#9)
(function bindMsgMenuSwipeDismiss() {
  let sy = 0, sx = 0;
  document.addEventListener('touchstart', ev => {
    const m = $('msgMenu');
    if (!m || m.style.display !== 'block') return;
    const t = ev.touches && ev.touches[0];
    if (t) { sx = t.clientX; sy = t.clientY; }
  }, { passive: true });
  document.addEventListener('touchmove', ev => {
    const m = $('msgMenu');
    if (!m || m.style.display !== 'block') return;
    if (m.contains && m.contains(ev.target)) return;
    const t = ev.touches && ev.touches[0];
    if (t && (Math.abs(t.clientX - sx) > 12 || Math.abs(t.clientY - sy) > 12)) closeMsgMenu();
  }, { passive: true });
  if (chatEl) chatEl.addEventListener('scroll', () => {
    const m = $('msgMenu');
    if (m && m.style.display === 'block') closeMsgMenu();
  }, { passive: true });
})();

// 3) 备份弹窗升级：导出只读 + 保存到手机文件 + 彻底解决大备份卡死与选文件按钮隐藏 (#4)
window.__lastBackupJson = '';
window.__pendingImportJson = '';
(function upgradeBackupModal() {
  const mExp = $('bkModeExport'), mImp = $('bkModeImport'), ta = $('backupText'), tip = $('backupTip');
  const bExp = $('bkExportBtn'), bCopy = $('bkCopyBtn'), bImp = $('bkImportBtn');
  if (!mExp || !mImp || !ta) return;
  const fmtSize = (n) => n >= 1048576 ? ((n / 1048576).toFixed(2) + ' MB') : (n >= 1024 ? ((n / 1024).toFixed(1) + ' KB') : (n + ' 字节'));
  const setMode = (isExport) => {
    mExp.className = isExport ? 'btn primary small' : 'btn ghost small';
    mImp.className = isExport ? 'btn ghost small' : 'btn primary small';
    ta.readOnly = isExport;
    ta.placeholder = isExport ? '点击「导出并保存文件」生成只读备份…' : '粘贴备份 JSON 内容，或点击下方「选 JSON 文件」导入…';
    if (bExp) bExp.style.display = isExport ? '' : 'none';
    if (bCopy) bCopy.style.display = isExport ? '' : 'none';
    const curPick = $('bkPickFileBtn');
    if (curPick) curPick.style.display = isExport ? 'none' : '';
    if (bImp) bImp.style.display = isExport ? 'none' : '';
    window.__pendingImportJson = '';
    if (!isExport) { ta.value = ''; if (tip) tip.textContent = '请点击下方「选 JSON 文件」导入，或粘贴完整 JSON。'; }
    else if (window.__lastBackupJson) {
      ta.value = window.__lastBackupJson.length > 60000
        ? ('【备份已就绪：共 ' + fmtSize(window.__lastBackupJson.length) + '，为防止界面卡顿已折叠全文。文件已自动保存，点「复制」可复制完整备份】')
        : window.__lastBackupJson;
    }
  };
  ta.addEventListener('input', () => { window.__pendingImportJson = ''; });
  mExp.addEventListener('click', () => setMode(true));
  mImp.addEventListener('click', () => setMode(false));
  if (bExp) bExp.addEventListener('click', async () => {
    if (bExp.disabled) return;
    bExp.disabled = true;
    if (tip) tip.textContent = '正在打包备份数据，请稍候…';
    try {
      await new Promise(r => setTimeout(r, 30));
      const r = await fetch(API + '/backup');
      if (!r.ok) { if (tip) tip.textContent = '导出失败（HTTP ' + r.status + '）'; return; }
      const txt = await r.text();
      window.__lastBackupJson = txt;
      ta.readOnly = true;
      ta.value = txt.length > 60000
        ? ('【备份已生成：共 ' + fmtSize(txt.length) + '，为防止大文本卡死已折叠全文。文件已自动保存，点「复制」仍可复制完整备份】')
        : txt;
      if (window.AppBridge && window.AppBridge.saveBackupFile) {
        await new Promise(r => setTimeout(r, 20));
        const saved = window.AppBridge.saveBackupFile(txt);
        if (saved && !String(saved).startsWith('ERR:')) {
          if (tip) tip.textContent = '✅ 已导出（' + fmtSize(txt.length) + '）并保存到手机路径：' + saved;
          showToast('备份已保存到手机');
          return;
        }
      }
      if (tip) tip.textContent = '已生成只读备份（共 ' + fmtSize(txt.length) + '），可点「复制」妥善保存。';
    } catch (e) { if (tip) tip.textContent = '导出失败：' + e.message; }
    finally { bExp.disabled = false; }
  });
})();

// 4) 世界书 & 酒馆预设全局状态与 API
let worldbooks = [];
let presets = [];
let editingWbId = '';
let editingPresetId = '';
let editingPresetModules = [];
let editingPresetSource = 'custom';
let editingPresetRegexScripts = [];
let editingPresetHelperScripts = [];
let editingPresetHelperVars = {};
let wbAlwaysOn = true;
let wbEnabledOn = true;

let _resolveRoleResourcesReady = null;
window.__roleResourcesReady = new Promise(resolve => { _resolveRoleResourcesReady = resolve; });
async function loadRoleResources() {
  try {
    const [r1, r2] = await Promise.all([fetch(API + '/worldbooks'), fetch(API + '/presets')]);
    if (r1.ok) worldbooks = (await r1.json()).worldbooks || [];
    if (r2.ok) presets = (await r2.json()).presets || [];
    renderWorldbookList();
    renderPresetList();
    renderRoleCardManager();
    renderList();
    if (typeof currentId !== 'undefined' && currentId && typeof mountTavernHelperScripts === 'function') {
      mountTavernHelperScripts();
    }
  } catch (e) {}
  if (_resolveRoleResourcesReady) { _resolveRoleResourcesReady(true); _resolveRoleResourcesReady = null; }
}

// 5) SillyTavern 酒馆角色卡（PNG tEXt/chara + JSON V1/V2）纯前端解析导入 (#16 / #18)
function parsePngCharaJson(arrayBuf) {
  const bytes = new Uint8Array(arrayBuf);
  if (bytes.length < 8 || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) return null;
  let off = 8;
  while (off + 8 <= bytes.length) {
    const len = ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    const start = off + 8, end = start + len;
    if (end > bytes.length) break;
    if (type === 'tEXt') {
      let sep = start;
      while (sep < end && bytes[sep] !== 0) sep++;
      const kw = String.fromCharCode.apply(null, Array.from(bytes.slice(start, sep))).toLowerCase();
      if (kw === 'chara' || kw === 'ccv3') {
        const b64 = new TextDecoder('latin1').decode(bytes.slice(sep + 1, end));
        const bin = atob(b64.replace(/\s+/g, ''));
        const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const jsonStr = new TextDecoder('utf-8').decode(u8);
        return JSON.parse(jsonStr);
      }
    }
    off = end + 4;
  }
  return null;
}

function extractTavernHelperExt(ext) {
  let scripts = [], variables = {};
  if (!ext || typeof ext !== 'object') return { scripts, variables };
  if (ext.variables && typeof ext.variables === 'object' && !Array.isArray(ext.variables)) {
    variables = Object.assign({}, ext.variables);
  }
  const collectScripts = (node) => {
    if (!node) return;
    if (Array.isArray(node)) { node.forEach(collectScripts); return; }
    if (typeof node !== 'object') return;
    if (Array.isArray(node.scripts)) collectScripts(node.scripts);
    if (Array.isArray(node.children)) collectScripts(node.children);
    if (Array.isArray(node.items)) collectScripts(node.items);
    const code = node.content || node.script || '';
    if (typeof code === 'string' && code.trim()) {
      scripts.push({
        id: node.id || ('sc_' + scripts.length),
        name: node.name || '脚本',
        enabled: node.enabled !== false,
        content: code
      });
    }
  };
  const th = ext.tavern_helper;
  if (th && typeof th === 'object') {
    if (Array.isArray(th)) {
      th.forEach(item => {
        if (Array.isArray(item) && item.length >= 2) {
          if (item[0] === 'scripts') collectScripts(item[1]);
          else if (item[0] === 'variables' && item[1] && typeof item[1] === 'object') variables = Object.assign(variables, item[1]);
        } else {
          collectScripts(item);
        }
      });
    } else {
      if (th.scripts) collectScripts(th.scripts);
      if (th.variables && typeof th.variables === 'object') variables = Object.assign(variables, th.variables);
    }
  }
  return { scripts, variables };
}

function extractTavernCard(rawObj) {
  if (!rawObj || typeof rawObj !== 'object') return null;
  const d = (rawObj.data && typeof rawObj.data === 'object') ? rawObj.data : rawObj;
  const name = String(d.name || rawObj.name || '').trim();
  if (!name) return null;
  const parts = [];
  if (d.system_prompt) parts.push(String(d.system_prompt).trim());
  if (d.description) parts.push('【角色设定】\n' + String(d.description).trim());
  if (d.personality) parts.push('【性格】\n' + String(d.personality).trim());
  if (d.scenario) parts.push('【场景背景】\n' + String(d.scenario).trim());
  if (d.mes_example) parts.push('【对话示例】\n' + String(d.mes_example).trim());
  let firstMes = String(d.first_mes || '').trim();
  if (!firstMes && Array.isArray(d.alternate_greetings) && d.alternate_greetings.length) {
    firstMes = String(d.alternate_greetings[0] || '').trim();
  }
  const book = d.character_book || rawObj.character_book || null;
  let wbName = '', wbEntries = [];
  if (book && book.entries) {
    wbName = String(book.name || (name + ' · 专属世界书')).trim();
    const rawEntries = Array.isArray(book.entries) ? book.entries : Object.values(book.entries);
    wbEntries = parseTavernEntries(rawEntries);
  }
  const ext = (d.extensions && typeof d.extensions === 'object') ? d.extensions : ((rawObj.extensions && typeof rawObj.extensions === 'object') ? rawObj.extensions : {});
  const thParsed = extractTavernHelperExt(ext);
  const regexScripts = Array.isArray(ext.regex_scripts) ? ext.regex_scripts : [];
  const altGreetings = Array.isArray(d.alternate_greetings) ? d.alternate_greetings.map(x => String(x || '')) : [];
  return {
    name, setting: parts.join('\n\n'), firstMes, alternateGreetings: altGreetings, wbName, wbEntries,
    regexScripts, helperScripts: thParsed.scripts, initialVars: thParsed.variables
  };
}

function triggerImportTavernCard(onDone) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.png,.json,image/png,application/json';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    try {
      let rawObj = null;
      if (f.name.toLowerCase().endsWith('.png') || f.type === 'image/png') {
        const buf = await f.arrayBuffer();
        rawObj = parsePngCharaJson(buf);
      } else {
        const txt = await f.text();
        rawObj = JSON.parse(txt);
      }
      const card = extractTavernCard(rawObj);
      if (!card) { showToast('未识别到有效的酒馆角色卡数据'); return; }
      const r = await fetch(API + '/agents', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: card.name, setting: card.setting, firstMes: card.firstMes || '' })
      });
      const res = await r.json();
      const newAg = res.agent || res;
      if (!r.ok || !newAg || !newAg.id) { showToast(res.error || '导入角色卡失败'); return; }
      if (card.wbContent) {
        const wbr = await fetch(API + '/worldbooks', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: card.wbName, keywords: card.wbKeywords, content: card.wbContent, alwaysOn: true, boundAgentId: newAg.id })
        });
        const wbd = await wbr.json();
        if (wbr.ok && wbd.worldbook) {
          await fetch(API + '/agents/' + newAg.id + '/config', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ boundWorldbookId: wbd.worldbook.id })
          });
        }
      }
      await loadAgents();
      await loadRoleResources();
      selectAgent(newAg.id);
      showToast('已导入酒馆角色卡「' + card.name + '」' + (card.wbEntries && card.wbEntries.length ? ('（含专属世界书 ' + card.wbEntries.length + ' 条）') : ''));
      if (onDone) onDone(newAg);
    } catch (e) { showToast('酒馆卡解析失败：' + (e && e.message ? e.message : e)); }
  };
  inp.click();
}
if ($('fImportTavern')) $('fImportTavern').addEventListener('click', () => triggerImportTavernCard(() => { $('modal').style.display = 'none'; }));
if ($('rcImportTavernBtn')) $('rcImportTavernBtn').addEventListener('click', () => triggerImportTavernCard());
if ($('rcNewCardBtn')) $('rcNewCardBtn').addEventListener('click', () => { openModal(null); });

// 6) 角色卡中心 3 页渲染（角色卡 / 世界书 / 提示词插入）
function renderRoleCardManager() {
  const box = $('rcCardList'); if (!box) return;
  box.innerHTML = '';
  if (!agents.length) { box.innerHTML = '<div class="rc-empty-card">暂无角色卡，点击右上角「新建」或「导入」开始。</div>'; return; }
  agents.forEach(a => {
    const boundWbs = worldbooks.filter(w => w.boundAgentId === a.id);
    const row = document.createElement('div');
    row.className = 'rc-item-card';
    const ch = (a.name || '助').trim().slice(0, 1);
    const _rcAva = typeof effectiveAvatarOf === 'function' ? effectiveAvatarOf(a) : a.avatar;
    const avaHtml = _rcAva
      ? ('<img class="rc-ava" src="' + _rcAva + '" alt="" />')
      : ('<div class="rc-ava rc-ava-txt">' + escHtml(ch) + '</div>');
    const wbHtml = boundWbs.length
      ? ('<div class="rc-badges"><span class="rc-badge accent">世界书 · ' + escHtml(boundWbs.map(w => w.name).join('、')) + '</span></div>')
      : '';
    row.innerHTML =
      '<div class="rc-card-top">' + avaHtml +
        '<div class="rc-card-info">' +
          '<div class="rc-card-name">' + escHtml(a.name) + '</div>' +
          '<div class="rc-card-desc">' + escHtml(brief(a.setting || '暂无角色设定', 68)) + '</div>' +
        '</div>' +
      '</div>' + wbHtml;
    const foot = document.createElement('div');
    foot.className = 'rc-card-foot';
    const bEd = document.createElement('button'); bEd.className = 'pill-act'; bEd.textContent = '编辑角色卡';
    bEd.addEventListener('click', () => openModal(a));
    const bDel = document.createElement('button'); bDel.className = 'pill-act danger'; bDel.textContent = '删除';
    bDel.addEventListener('click', async () => {
      if (!(await askConfirm('确定删除角色卡「' + a.name + '」及其全部对话吗？', '删除', '取消'))) return;
      const boundWbs = (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks))
        ? worldbooks.filter(w => w && w.boundAgentId === a.id)
        : [];
      const delName = a.name || '角色卡';
      await fetch(API + '/agents/' + a.id, { method: 'DELETE' });
      if (currentId === a.id) currentId = null;
      await loadAgents(); if (typeof loadRoleResources === 'function') await loadRoleResources(); renderRoleCardManager();
      if (typeof notifyDeletedAgentWithWorldbooks === 'function') {
        notifyDeletedAgentWithWorldbooks(delName, boundWbs);
      }
    });
    foot.appendChild(bEd); foot.appendChild(bDel);
    row.appendChild(foot);
    box.appendChild(row);
  });
}

let renderWorldbookList = function() {};

function renderPresetList() {
  const box = $('piList'); if (!box) return;
  box.innerHTML = '';
  if (!presets.length) {
    box.innerHTML = '<div class="rc-empty-card">暂无预设，点击右上角「新建」或「导入」酒馆预设 JSON。</div>';
    return;
  }
  presets.forEach(ps => {
    const mods = Array.isArray(ps.prompts) ? ps.prompts : [];
    const onCnt = mods.filter(m => m && m.enabled !== false && String(m.content || '').trim()).length;
    const firstMod = mods.find(m => m && m.enabled !== false && String(m.content || '').trim()) || mods[0];
    const preview = firstMod ? (firstMod.name + '：' + brief(firstMod.content || '', 55)) : '暂无提示词模块，点击编辑添加';
    const srcLabel = ps.source === 'tavern' ? '酒馆预设' : '自建预设';
    const tempVal = ps.temperature !== undefined ? Number(ps.temperature).toFixed(2).replace(/\.00$/, '') : '1';
    const row = document.createElement('div');
    row.className = 'rc-item-card clickable';
    row.innerHTML =
      '<div class="rc-card-top">' +
        '<div class="rc-ico-box"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg></div>' +
        '<div class="rc-card-info">' +
          '<div class="rc-card-name">' + escHtml(ps.name || '未命名预设') + '</div>' +
          '<div class="rc-card-desc">' + escHtml(preview) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="rc-badges">' +
        '<span class="rc-badge accent">' + mods.length + ' 模块（开 ' + onCnt + '）</span>' +
        '<span class="rc-badge">' + (Array.isArray(ps.regexScripts) ? ps.regexScripts.length : 0) + ' 正则 · ' + (Array.isArray(ps.helperScripts) ? ps.helperScripts.length : 0) + ' 脚本</span>' +
        '<span class="rc-badge">' + escHtml(srcLabel) + ' · T=' + escHtml(tempVal) + '</span>' +
      '</div>';
    row.addEventListener('click', () => openPresetModal(ps));
    const foot = document.createElement('div');
    foot.className = 'rc-card-foot';
    const bEd = document.createElement('button'); bEd.className = 'pill-act primary'; bEd.textContent = '编辑预设';
    bEd.addEventListener('click', ev => { ev.stopPropagation(); openPresetModal(ps); });
    const bDel = document.createElement('button'); bDel.className = 'pill-act danger'; bDel.textContent = '删除';
    bDel.addEventListener('click', async ev => {
      ev.stopPropagation();
      if (!(await askConfirm('确定删除预设「' + (ps.name || '') + '」吗？', '删除', '取消'))) return;
      await fetch(API + '/presets/' + encodeURIComponent(ps.id), { method: 'DELETE' });
      loadRoleResources();
    });
    foot.appendChild(bEd); foot.appendChild(bDel);
    row.appendChild(foot);
    box.appendChild(row);
  });
}

function renderPresetModules() {
  const box = $('psModulesList'); if (!box) return;
  box.innerHTML = '';
  if (!editingPresetModules.length) {
    box.innerHTML = '<div class="rc-empty-card" style="padding:16px">暂无模块，点击上方「＋ 添加模块」添加提示词段落。</div>';
    return;
  }
  editingPresetModules.forEach((m, idx) => {
    const card = document.createElement('div');
    card.className = 'ps-mod-card' + (m.enabled === false ? ' off' : '') + (m._open ? ' open' : '');
    const isDepth = m.position === 'depth';
    const posTag = isDepth ? ('@D' + (m.depth !== undefined ? m.depth : 4)) : (m.role || 'system');
    card.innerHTML =
      '<div class="ps-mod-hd">' +
        '<span class="ps-mod-chev"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg></span>' +
        '<span class="ps-mod-title">' + escHtml(m.name || ('模块 ' + (idx + 1))) + '</span>' +
        '<span class="ps-mod-badge">' + escHtml(posTag) + '</span>' +
        '<div class="switch' + (m.enabled !== false ? ' on' : '') + '" data-pm-sw="' + idx + '" role="switch"></div>' +
      '</div>' +
      '<div class="ps-mod-body">' +
        '<input class="ps-mod-name" value="' + escHtml(m.name || '') + '" placeholder="模块名称（如：主提示词 / 文风）" />' +
        '<div class="ps-mod-meta">' +
          '<select class="ps-mod-role">' +
            '<option value="system"' + ((m.role || 'system') === 'system' ? ' selected' : '') + '>system</option>' +
            '<option value="user"' + (m.role === 'user' ? ' selected' : '') + '>user</option>' +
            '<option value="assistant"' + (m.role === 'assistant' ? ' selected' : '') + '>assistant</option>' +
          '</select>' +
          '<select class="ps-mod-pos">' +
            '<option value="main"' + (!isDepth ? ' selected' : '') + '>主提示词</option>' +
            '<option value="depth"' + (isDepth ? ' selected' : '') + '>指定深度 @D</option>' +
          '</select>' +
          '<input class="ps-mod-depth" type="number" min="0" max="20" value="' + (m.depth !== undefined ? m.depth : 4) + '" style="display:' + (isDepth ? 'block' : 'none') + '" title="插入深度" />' +
          '<button type="button" class="pill-act" data-pm-up="' + idx + '" title="上移">↑</button>' +
          '<button type="button" class="pill-act" data-pm-dn="' + idx + '" title="下移">↓</button>' +
          '<button type="button" class="pill-act danger" data-pm-del="' + idx + '">删</button>' +
        '</div>' +
        '<textarea class="ps-mod-txt" rows="4" placeholder="模块提示词内容…">' + escHtml(m.content || '') + '</textarea>' +
      '</div>';
    card.querySelector('.ps-mod-hd').addEventListener('click', ev => {
      if (ev.target && ev.target.closest && ev.target.closest('[data-pm-sw]')) return;
      m._open = !m._open;
      card.classList.toggle('open', !!m._open);
    });
    card.querySelector('.ps-mod-name').addEventListener('input', e => {
      m.name = e.target.value;
      const tEl = card.querySelector('.ps-mod-title');
      if (tEl) tEl.textContent = m.name || ('模块 ' + (idx + 1));
    });
    card.querySelector('.ps-mod-txt').addEventListener('input', e => { m.content = e.target.value; });
    card.querySelector('.ps-mod-role').addEventListener('change', e => { m.role = e.target.value; });
    const posSel = card.querySelector('.ps-mod-pos');
    const depInp = card.querySelector('.ps-mod-depth');
    posSel.addEventListener('change', e => {
      m.position = e.target.value;
      depInp.style.display = m.position === 'depth' ? 'block' : 'none';
    });
    depInp.addEventListener('input', e => { m.depth = Math.max(0, parseInt(e.target.value, 10) || 0); });
    card.querySelector('[data-pm-sw]').addEventListener('click', ev => {
      ev.stopPropagation();
      m.enabled = m.enabled === false ? true : false;
      renderPresetModules();
    });
    card.querySelector('[data-pm-up]').addEventListener('click', () => {
      if (idx <= 0) return;
      const t = editingPresetModules[idx - 1]; editingPresetModules[idx - 1] = m; editingPresetModules[idx] = t;
      renderPresetModules();
    });
    card.querySelector('[data-pm-dn]').addEventListener('click', () => {
      if (idx >= editingPresetModules.length - 1) return;
      const t = editingPresetModules[idx + 1]; editingPresetModules[idx + 1] = m; editingPresetModules[idx] = t;
      renderPresetModules();
    });
    card.querySelector('[data-pm-del]').addEventListener('click', () => {
      editingPresetModules.splice(idx, 1);
      renderPresetModules();
    });
    box.appendChild(card);
  });
}

function openPresetModal(ps) {
  editingPresetId = ps ? (ps.id || '') : '';
  editingPresetSource = ps ? (ps.source || 'custom') : 'custom';
  if ($('piModalTitle')) $('piModalTitle').textContent = ps ? '编辑预设' : '新建预设';
  if ($('piName')) $('piName').value = ps ? (ps.name || '') : '';
  if ($('psTemp')) $('psTemp').value = String(ps && ps.temperature !== undefined ? ps.temperature : 1.0);
  if ($('psTopP')) $('psTopP').value = String(ps && ps.topP !== undefined ? ps.topP : 1.0);
  if ($('psMaxTok')) $('psMaxTok').value = String(ps && ps.maxTokens !== undefined ? ps.maxTokens : 0);
  editingPresetRegexScripts = (ps && Array.isArray(ps.regexScripts)) ? ps.regexScripts.slice() : [];
  editingPresetHelperScripts = (ps && Array.isArray(ps.helperScripts)) ? ps.helperScripts.slice() : [];
  editingPresetHelperVars = (ps && ps.helperVars && typeof ps.helperVars === 'object') ? Object.assign({}, ps.helperVars) : {};
  editingPresetModules = (ps && Array.isArray(ps.prompts) && ps.prompts.length)
    ? ps.prompts.map(x => Object.assign({}, x, { _open: false }))
    : [{ id: 'm1', name: '主提示词', role: 'system', enabled: true, position: 'main', depth: 4, content: '', _open: true }];
  renderPresetModules();
  $('piModal').style.display = 'flex';
  const mb = $('piModal').querySelector('.modal-box');
  if (mb) mb.scrollTop = 0;
}

function parseTavernPresetJson(obj, fallbackName) {
  const name = (obj && (obj.name || obj.preset_name)) || fallbackName || '酒馆预设';
  const temp = (obj && obj.temperature !== undefined) ? Number(obj.temperature) : 1.0;
  const topP = (obj && obj.top_p !== undefined) ? Number(obj.top_p) : 1.0;
  const maxTok = (obj && (obj.openai_max_tokens || obj.max_tokens)) ? Number(obj.openai_max_tokens || obj.max_tokens) : 0;
  const rawPrompts = Array.isArray(obj && obj.prompts) ? obj.prompts : [];
  const pMap = {};
  rawPrompts.forEach(p => { if (p && p.identifier) pMap[p.identifier] = p; });
  let orderArr = null;
  if (Array.isArray(obj && obj.prompt_order) && obj.prompt_order.length) {
    const picked = obj.prompt_order.find(x => x && x.character_id === 100001) || obj.prompt_order[obj.prompt_order.length - 1];
    if (picked && Array.isArray(picked.order)) orderArr = picked.order;
  }
  const mods = [];
  const pushMod = (p, enOverride) => {
    if (!p || p.marker) return;
    const c = String(p.content || '').trim();
    if (!c) return;
    const isDepth = Number(p.injection_position) === 1;
    mods.push({
      id: p.identifier || ('m_' + (mods.length + 1)),
      name: p.name || p.identifier || ('模块 ' + (mods.length + 1)),
      role: (p.role === 'user' || p.role === 'assistant') ? p.role : 'system',
      enabled: enOverride !== undefined ? !!enOverride : (p.enabled !== false),
      position: isDepth ? 'depth' : 'main',
      depth: p.injection_depth !== undefined ? Number(p.injection_depth) : 4,
      content: c
    });
  };
  if (orderArr) {
    orderArr.forEach(item => {
      if (!item || !item.identifier) return;
      const p = pMap[item.identifier];
      if (p) pushMod(p, item.enabled);
    });
  } else {
    rawPrompts.forEach(p => pushMod(p, undefined));
  }
  if (!mods.length && obj && typeof obj.content === 'string' && obj.content.trim()) {
    mods.push({ id: 'm1', name: '主提示词', role: 'system', enabled: true, position: 'main', depth: 4, content: obj.content.trim() });
  }
  const ext = (obj && obj.extensions && typeof obj.extensions === 'object') ? obj.extensions : {};
  const rxs = Array.isArray(ext.regex_scripts) ? ext.regex_scripts : (Array.isArray(obj && obj.regex_scripts) ? obj.regex_scripts : []);
  const th = extractTavernHelperExt(ext);
  return { name: String(name), source: 'tavern', temperature: isNaN(temp) ? 1.0 : temp, topP: isNaN(topP) ? 1.0 : topP, maxTokens: isNaN(maxTok) ? 0 : maxTok, prompts: mods, regexScripts: rxs, helperScripts: th.scripts, helperVars: th.variables };
}

if ($('wbAddToggleBtn')) $('wbAddToggleBtn').addEventListener('click', () => {
  editingWbId = ''; $('wbName').value = ''; $('wbKeywords').value = ''; if ($('wbSecKeywords')) $('wbSecKeywords').value = ''; if ($('wbPosition')) $('wbPosition').value = 'after_char'; if ($('wbScanDepth')) $('wbScanDepth').value = '4'; if ($('wbOrder')) $('wbOrder').value = '100'; $('wbContent').value = '';
  wbAlwaysOn = true; wbEnabledOn = true; $('wbAlwaysSwitch').className = 'switch on'; if ($('wbEnabledSwitch')) $('wbEnabledSwitch').className = 'switch on';
  if ($('wbModalTitle')) $('wbModalTitle').textContent = '新建世界书'; $('wbModal').style.display = 'flex';
});
if ($('wbAlwaysSwitch')) $('wbAlwaysSwitch').addEventListener('click', () => {
  wbAlwaysOn = !wbAlwaysOn; $('wbAlwaysSwitch').className = 'switch' + (wbAlwaysOn ? ' on' : '');
});
if ($('wbCancelBtn')) $('wbCancelBtn').addEventListener('click', () => { $('wbModal').style.display = 'none'; });
if ($('wbSaveBtn')) $('wbSaveBtn').addEventListener('click', async () => {
  const payload = { name: $('wbName').value.trim(), keywords: $('wbKeywords').value.trim(), secondaryKeywords: ($('wbSecKeywords') ? $('wbSecKeywords').value.trim() : ''), position: ($('wbPosition') ? $('wbPosition').value : 'after_char'), scanDepth: Number($('wbScanDepth') ? $('wbScanDepth').value : 4) || 4, order: Number($('wbOrder') ? $('wbOrder').value : 100) || 100, content: $('wbContent').value.trim(), alwaysOn: wbAlwaysOn, enabled: wbEnabledOn };
  if (!payload.name && !payload.content) return;
  const url = editingWbId ? (API + '/worldbooks/' + encodeURIComponent(editingWbId)) : (API + '/worldbooks');
  const r = await fetch(url, { method: editingWbId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (r.ok) { $('wbModal').style.display = 'none'; loadRoleResources(); }
});
if ($('wbImportJsonBtn')) $('wbImportJsonBtn').addEventListener('click', () => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      const entries = obj.entries ? (Array.isArray(obj.entries) ? obj.entries : Object.values(obj.entries)) : [];
      const lines = [], kws = [];
      entries.forEach(en => {
        if (!en || en.enabled === false) return;
        const c = String(en.content || '').trim(); if (!c) return;
        const ks = Array.isArray(en.key) ? en.key : (Array.isArray(en.keys) ? en.keys : []);
        ks.forEach(k => { if (k && kws.indexOf(k) < 0) kws.push(String(k)); });
        lines.push((en.comment ? ('[' + en.comment + '] ') : '') + c);
      });
      if (!lines.length) { showToast('未找到有效世界书条目'); return; }
      await fetch(API + '/worldbooks', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: obj.name || f.name.replace(/\.json$/i, ''), keywords: kws.slice(0, 30).join(','), content: lines.join('\n\n'), alwaysOn: true }) });
      loadRoleResources(); showToast('世界书已导入');
    } catch (e) { showToast('解析 JSON 失败'); }
  };
  inp.click();
});

if ($('piAddToggleBtn')) $('piAddToggleBtn').addEventListener('click', () => openPresetModal(null));
if ($('psAddModBtn')) $('psAddModBtn').addEventListener('click', () => {
  editingPresetModules.push({ id: 'm_' + Date.now(), name: '新模块 ' + (editingPresetModules.length + 1), role: 'system', enabled: true, position: 'main', depth: 4, content: '', _open: true });
  renderPresetModules();
});
if ($('piCancelBtn')) $('piCancelBtn').addEventListener('click', () => { $('piModal').style.display = 'none'; });
if ($('piSaveBtn')) $('piSaveBtn').addEventListener('click', async () => {
  const payload = {
    name: ($('piName') ? $('piName').value.trim() : '') || '未命名预设',
    source: editingPresetSource || 'custom',
    temperature: Number($('psTemp') ? $('psTemp').value : 1.0) || 1.0,
    topP: Number($('psTopP') ? $('psTopP').value : 1.0) || 1.0,
    maxTokens: parseInt($('psMaxTok') ? $('psMaxTok').value : '0', 10) || 0,
    prompts: editingPresetModules.map(x => { const o = Object.assign({}, x); delete o._open; return o; }),
    regexScripts: editingPresetRegexScripts || [],
    helperScripts: editingPresetHelperScripts || [],
    helperVars: editingPresetHelperVars || {}
  };
  const url = editingPresetId ? (API + '/presets/' + encodeURIComponent(editingPresetId)) : (API + '/presets');
  const r = await fetch(url, { method: editingPresetId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (r.ok) { $('piModal').style.display = 'none'; loadRoleResources(); showToast('预设已保存'); }
});
if ($('psImportJsonBtn')) $('psImportJsonBtn').addEventListener('click', () => {
  const handleFile = async (file) => {
    if (!file) return;
    try {
      const txt = file.text || (file.bytes ? new TextDecoder('utf-8').decode(file.bytes) : '');
      const obj = JSON.parse(txt);
      const fname = (file.name || '酒馆预设').replace(/\.json$/i, '');
      const ps = parseTavernPresetJson(obj, fname);
      if (!ps.prompts.length) { showToast('未在 JSON 中找到有效提示词模块'); return; }
      const r = await fetch(API + '/presets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ps) });
      if (r.ok) { loadRoleResources(); showToast('已导入预设：' + ps.name + '（' + ps.prompts.length + ' 模块）'); }
    } catch (e) { showToast('解析预设 JSON 失败'); }
  };
  if (typeof pickBinaryFileCross === 'function') {
    pickBinaryFileCross('.json,application/json', handleFile);
  } else {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      handleFile({ name: f.name, text: await f.text() });
    };
    inp.click();
  }
});

// 7) 通用三页跟手左右滑动引擎（与设置页完全同手感：角色卡 3 页 + 工具/技能/插件 3 页！）
function bindThreeTabPager(opts) {
  let idx = 0;
  const setTab = (nextIdx, animate) => {
    idx = Math.max(0, Math.min(2, nextIdx));
    const tr = $(opts.trackId);
    if (tr) {
      tr.style.transition = animate ? 'transform .22s ease' : 'none';
      tr.style.transform = 'translateX(' + (-idx * 100) + '%)';
    }
    opts.btnIds.forEach((bid, bi) => { if ($(bid)) $(bid).className = bi === idx ? 'on' : ''; });
    if (opts.onChange) opts.onChange(idx);
  };
  opts.btnIds.forEach((bid, bi) => { if ($(bid)) $(bid).addEventListener('click', () => setTab(bi, false)); });
  const body = $(opts.bodyId);
  if (body) {
    let sx = 0, sy = 0, locked = 0, w = 360;
    body.addEventListener('touchstart', ev => {
      const t = ev.touches && ev.touches[0]; if (!t) return;
      sx = t.clientX; sy = t.clientY; locked = 0; w = body.clientWidth || window.innerWidth || 360;
      const tr = $(opts.trackId); if (tr) tr.style.transition = 'none';
    }, { passive: true });
    body.addEventListener('touchmove', ev => {
      const t = ev.touches && ev.touches[0]; if (!t) return;
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (!locked) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        locked = Math.abs(dx) > Math.abs(dy) * 1.15 ? 1 : -1;
      }
      if (locked !== 1) return;
      const pageEl = opts.pageId ? $(opts.pageId) : null;
      if (idx === 0 && dx > 0) {
        if (pageEl) setX(pageEl, Math.max(0, dx));
        return;
      }
      if (idx === 2 && dx < 0) return;
      const tr = $(opts.trackId);
      if (tr) tr.style.transform = 'translate3d(' + Math.round(-idx * w + dx) + 'px, 0, 0)';
    }, { passive: true });
    body.addEventListener('touchend', ev => {
      if (locked !== 1) return;
      const t = ev.changedTouches && ev.changedTouches[0]; if (!t) { setTab(idx, true); return; }
      const dx = t.clientX - sx;
      const pageEl = opts.pageId ? $(opts.pageId) : null;
      if (idx === 0 && dx > 0 && pageEl) {
        if (dx >= SWIPE_THRESHOLD) {
          settleX(pageEl, winW(), () => { pageEl.style.display = 'none'; clearX(pageEl); });
        } else {
          settleX(pageEl, 0, () => clearX(pageEl));
        }
        return;
      }
      if (dx < -46 && idx < 2) setTab(idx + 1, true);
      else if (dx > 46 && idx > 0) setTab(idx - 1, true);
      else setTab(idx, true);
    }, { passive: true });
  }
  return { setTab, getIdx: () => idx };
}

const rolePager = bindThreeTabPager({
  pageId: 'roleCenterPage', trackId: 'roleTrack', bodyId: 'roleCenterBody',
  btnIds: ['rBtnCards', 'rBtnWorldbooks', 'rBtnInserts'],
  onBack: () => slideClose($('roleCenterPage'))
});
const toolsPager = bindThreeTabPager({
  pageId: 'toolsPage', trackId: 'toolsTrack', bodyId: 'toolsBody',
  btnIds: ['tBtnTools', 'tBtnSkills', 'tBtnPlugins'],
  onBack: () => closeTools(),
  onChange: (i) => { if (i === 1) syncToolsSkillsTab(); if (i === 2) syncToolsPluginsTab(); }
});

function syncToolsSkillsTab() {
  const dst = $('tSkillList'), src = $('skillList');
  if (!dst) return;
  loadSkills().then(() => {
    dst.innerHTML = '';
    if (!skills.length) { dst.innerHTML = '<div class="rc-empty-card">暂无技能，点击右上角「新建技能」创建。</div>'; return; }
    skills.forEach(s => {
      const row = document.createElement('div'); row.className = 'rc-item-card clickable expandable';
      const skDetail = (s.note ? ('备注：' + s.note + '\n') : '') + '执行指令：\n' + (s.prompt || '（未填写）');
      row.innerHTML =
        '<div class="rc-card-top">' +
          '<div class="rc-ico-box"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></div>' +
          '<div class="rc-card-info">' +
            '<div class="rc-card-name">@' + escHtml(s.name) + '</div>' +
            '<div class="rc-card-desc">' + escHtml(s.note || brief(s.prompt || '暂无说明', 65)) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sk-detail">' + escHtml(skDetail) + '</div>';
      row.querySelector('.rc-card-top').addEventListener('click', () => { row.classList.toggle('expanded'); });
      const foot = document.createElement('div'); foot.className = 'rc-card-foot';
      const bE = document.createElement('button'); bE.className = 'pill-act'; bE.textContent = '编辑';
      bE.addEventListener('click', ev => { ev.stopPropagation(); editingModalSkillId = s.id; $('skModalTitle').textContent = '编辑技能'; $('skmName').value = s.name || ''; $('skmNote').value = s.note || ''; $('skmPrompt').value = s.prompt || ''; $('skModal').style.display = 'flex'; });
      const bD = document.createElement('button'); bD.className = 'pill-act danger'; bD.textContent = '删除';
      bD.addEventListener('click', async ev => {
        ev.stopPropagation();
        if (!(await askConfirm('确定删除技能「' + s.name + '」吗？', '删除', '取消'))) return;
        await fetch(API + '/skills/' + encodeURIComponent(s.id), { method: 'DELETE' });
        syncToolsSkillsTab();
      });
      foot.appendChild(bE); foot.appendChild(bD); row.appendChild(foot); dst.appendChild(row);
    });
  });
}

function syncToolsPluginsTab() {
  const dst = $('tPluginList'), emp = $('tPluginsEmpty');
  if (!dst) return;
  loadPlugins().then(() => {
    dst.innerHTML = '';
    if (emp) emp.style.display = pluginItems.length ? 'none' : '';
    pluginItems.forEach(p => {
      const row = document.createElement('div'); row.className = 'rc-item-card clickable expandable';
      const pInfo = p.type === 'http_tool'
        ? ('类型：HTTP 工具\n工具 ID：' + (p.toolId || '-') + '\n请求：' + (p.httpMethod || 'GET') + ' ' + (p.httpUrl || '-') + '\n描述：' + (p.description || '无'))
        : ('类型：提示词钩子\n描述：' + (p.description || '无') + '\n注入内容：\n' + (p.content || '（空）'));
      row.innerHTML =
        '<div class="rc-card-top">' +
          '<div class="rc-ico-box"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l8 4.5v11L12 22l-8-4.5v-11L12 2z"/></svg></div>' +
          '<div class="rc-card-info">' +
            '<div class="rc-card-hd-row"><span class="rc-card-name">' + escHtml(p.name) + '</span><span class="rc-badge accent">' + (p.type === 'http_tool' ? 'HTTP工具' : '提示词钩子') + '</span></div>' +
            '<div class="rc-card-desc">' + escHtml(p.description || '点击展开查看插件配置详情') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sk-detail">' + escHtml(pInfo) + '</div>';
      row.querySelector('.rc-card-top').addEventListener('click', () => { row.classList.toggle('expanded'); });
      const foot = document.createElement('div'); foot.className = 'rc-card-foot';
      foot.style.justifyContent = 'space-between';
      const swWrap = document.createElement('div');
      swWrap.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12px;color:var(--sub);font-weight:600';
      const sw = document.createElement('div'); sw.className = 'switch' + (p.enabled ? ' on' : '');
      sw.addEventListener('click', async ev => {
        ev.stopPropagation();
        await fetch(API + '/plugins/' + encodeURIComponent(p.id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !p.enabled }) });
        syncToolsPluginsTab(); loadTools();
      });
      swWrap.appendChild(sw);
      swWrap.appendChild(document.createTextNode(p.enabled ? '已启用' : '已关闭'));
      const bD = document.createElement('button'); bD.className = 'pill-act danger'; bD.textContent = '删除';
      bD.addEventListener('click', async ev => {
        ev.stopPropagation();
        if (!(await askConfirm('确定删除插件「' + p.name + '」吗？', '删除', '取消'))) return;
        await fetch(API + '/plugins/' + encodeURIComponent(p.id), { method: 'DELETE' });
        syncToolsPluginsTab(); loadTools();
      });
      foot.appendChild(swWrap); foot.appendChild(bD); row.appendChild(foot); dst.appendChild(row);
    });
  });
}

let editingModalSkillId = '';
if ($('tAddSkillBtn')) $('tAddSkillBtn').addEventListener('click', () => { editingModalSkillId = ''; $('skModalTitle').textContent = '新建技能'; $('skmName').value = ''; $('skmNote').value = ''; $('skmPrompt').value = ''; $('skModal').style.display = 'flex'; });
if ($('tAddPluginBtn')) $('tAddPluginBtn').addEventListener('click', () => { $('plgmName').value = ''; $('plgmDesc').value = ''; $('plgmContent').value = ''; $('plgmToolId').value = ''; $('plgmUrl').value = ''; $('plgModal').style.display = 'flex'; });
if ($('roleCenterBtn')) $('roleCenterBtn').addEventListener('click', () => {
  slideOpen($('roleCenterPage'));
  loadRoleResources();
  rolePager.setTab(0, false);
});
if ($('roleCenterBackBtn')) $('roleCenterBackBtn').addEventListener('click', () => slideClose($('roleCenterPage')));

// 8) 左侧边栏角色卡展开面板（已复原：系统/提示词插入/世界书 + 会话，保留角色卡全会话总条数统计）
let rcFoldState = {};
const _origRenderList = renderList;
renderList = function() {
  _origRenderList();
  if (!expandedAgentId) return;
  const a = agents.find(x => x.id === expandedAgentId);
  const sessBox = agentListEl && agentListEl.querySelector('.agent-sessions.open');
  if (!a || !sessBox) return;
  const cfg = Object.assign({ useUserProfile: false, useMemory: false, promptInsertIds: [], worldbookIds: [] }, a.cardConfig || {});
  const panel = document.createElement('div');
  panel.className = 'rc-quick-cfg';

  const saveCfg = async (patch) => {
    const next = Object.assign({}, cfg, patch);
    a.cardConfig = next;
    try {
      await fetch(API + '/agents/' + a.id + '/config', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next)
      });
    } catch (e) {}
    renderList();
  };

  const mkChk = (label, on, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rc-chk-row' + (on ? ' on' : '');
    b.innerHTML = '<span class="rc-box">' + (on ? '✓' : '') + '</span><span class="rc-lbl">' + escHtml(label) + '</span>';
    b.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
    return b;
  };

  const mkGroup = (key, title, countOn, builder) => {
    const k = a.id + ':' + key;
    const isOpen = !!rcFoldState[k];
    const g = document.createElement('div');
    g.className = 'rc-grp' + (isOpen ? ' open' : '');
    const hd = document.createElement('button');
    hd.type = 'button';
    hd.className = 'rc-grp-hd';
    hd.innerHTML = '<span>' + (isOpen ? '▾ ' : '▸ ') + escHtml(title) + '</span>' +
      (countOn > 0 ? '<span class="rc-cnt">' + countOn + '</span>' : '');
    hd.addEventListener('click', ev => {
      ev.stopPropagation();
      rcFoldState[k] = !rcFoldState[k];
      renderList();
    });
    const bd = document.createElement('div');
    bd.className = 'rc-grp-bd';
    if (isOpen) builder(bd);
    g.appendChild(hd);
    g.appendChild(bd);
    panel.appendChild(g);
  };

  const sysOn = (cfg.useUserProfile ? 1 : 0) + (cfg.useMemory ? 1 : 0);
  mkGroup('sys', '系统', sysOn, (bd) => {
    bd.appendChild(mkChk('用户设定', !!cfg.useUserProfile, () => saveCfg({ useUserProfile: !cfg.useUserProfile })));
    bd.appendChild(mkChk('记忆库', !!cfg.useMemory, () => saveCfg({ useMemory: !cfg.useMemory })));
  });

  const mkRadio = (label, checked, onClick) => {
    const r = document.createElement('button');
    r.type = 'button';
    r.className = 'rc-chk-row' + (checked ? ' on' : '');
    r.innerHTML = '<span class="rc-radio"></span><span class="rc-lbl">' + escHtml(label) + '</span>';
    r.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
    return r;
  };
  const selPsId = cfg.presetId || '';
  const activePsExists = presets.some(ps => ps.id === selPsId);
  mkGroup('ps', '预设', activePsExists ? 1 : 0, (bd) => {
    if (!presets.length) { bd.innerHTML = '<div class="rc-empty">暂无预设</div>'; return; }
    presets.forEach(ps => {
      const on = selPsId === ps.id;
      bd.appendChild(mkRadio(ps.name || '未命名预设', on, () => {
        saveCfg({ presetId: on ? '' : ps.id }).then(() => { setTimeout(() => { if (typeof mountTavernHelperScripts === 'function') mountTavernHelperScripts(); }, 90); });
      }));
    });
  });

  const availWbs = worldbooks.filter(w => w.boundAgentId !== a.id);
  const selWb = Array.isArray(cfg.worldbookIds) ? cfg.worldbookIds : [];
  mkGroup('wb', '世界书', selWb.filter(id => availWbs.some(w => w.id === id)).length, (bd) => {
    if (!availWbs.length) { bd.innerHTML = '<div class="rc-empty">暂无可选世界书</div>'; return; }
    availWbs.forEach(w => {
      const on = selWb.indexOf(w.id) >= 0;
      bd.appendChild(mkChk(w.name, on, () => {
        const next = on ? selWb.filter(x => x !== w.id) : selWb.concat([w.id]);
        saveCfg({ worldbookIds: next });
      }));
    });
  });

  const skey = a.id + ':sess';
  const sessOpen = rcFoldState[skey] !== false;
  const sessHdr = document.createElement('button');
  sessHdr.type = 'button';
  sessHdr.className = 'rc-grp-hd';
  sessHdr.innerHTML = '<span>' + (sessOpen ? '▾ ' : '▸ ') + '会话</span><span class="rc-cnt">' + ((a.sessions || []).length) + '</span>';
  sessHdr.addEventListener('click', ev => {
    ev.stopPropagation();
    rcFoldState[skey] = !sessOpen;
    renderList();
  });
  const sessItemsWrap = document.createElement('div');
  sessItemsWrap.style.display = sessOpen ? 'flex' : 'none';
  sessItemsWrap.style.flexDirection = 'column';
  sessItemsWrap.style.gap = '4px';
  while (sessBox.firstChild) sessItemsWrap.appendChild(sessBox.firstChild);
  sessBox.appendChild(panel);
  sessBox.appendChild(sessHdr);
  sessBox.appendChild(sessItemsWrap);
};

// 统一技能/插件弹窗事件绑定
if ($('skmCancelBtn')) $('skmCancelBtn').addEventListener('click', () => { $('skModal').style.display = 'none'; });
if ($('skmSaveBtn')) $('skmSaveBtn').addEventListener('click', async () => {
  const name = ($('skmName').value || '').trim();
  const note = ($('skmNote').value || '').trim();
  const prompt = ($('skmPrompt').value || '').trim();
  if (!name) { showToast('请填写技能名称'); return; }
  const url = editingModalSkillId ? (API + '/skills/' + encodeURIComponent(editingModalSkillId)) : (API + '/skills');
  const r = await fetch(url, { method: editingModalSkillId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, note, prompt }) });
  if (r.ok) { $('skModal').style.display = 'none'; syncToolsSkillsTab(); loadSkills(); showToast('技能已保存'); }
  else { const d = await r.json().catch(() => ({})); showToast(d.error || '保存失败'); }
});
if ($('plgmType')) $('plgmType').addEventListener('change', () => {
  const isHttp = $('plgmType').value === 'http_tool';
  $('plgmHookBox').style.display = isHttp ? 'none' : 'flex';
  $('plgmHttpBox').style.display = isHttp ? 'flex' : 'none';
});
if ($('plgmCancelBtn')) $('plgmCancelBtn').addEventListener('click', () => { $('plgModal').style.display = 'none'; });
if ($('plgmSaveBtn')) $('plgmSaveBtn').addEventListener('click', async () => {
  const name = ($('plgmName').value || '').trim();
  if (!name) { showToast('请填写插件名称'); return; }
  const type = $('plgmType').value;
  const payload = {
    name, type, description: ($('plgmDesc').value || '').trim(), enabled: true,
    content: ($('plgmContent').value || '').trim(),
    toolId: ($('plgmToolId').value || '').trim(),
    httpMethod: $('plgmMethod').value || 'GET',
    httpUrl: ($('plgmUrl').value || '').trim()
  };
  const r = await fetch(API + '/plugins', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (r.ok) { $('plgModal').style.display = 'none'; syncToolsPluginsTab(); loadTools(); showToast('插件已创建'); }
  else { showToast('保存插件失败'); }
});

// 统一在弹窗外点遮罩关闭
['wbModal', 'piModal', 'skModal', 'plgModal'].forEach(mid => {
  if ($(mid)) $(mid).addEventListener('click', ev => { if (ev.target === $(mid)) $(mid).style.display = 'none'; });
});

loadRoleResources();


if ($('wbEnabledSwitch')) $('wbEnabledSwitch').addEventListener('click', () => {
  wbEnabledOn = !wbEnabledOn;
  if ($('wbEnabledSwitch')) $('wbEnabledSwitch').className = 'switch' + (wbEnabledOn ? ' on' : '');
});
if ($('memModal')) $('memModal').addEventListener('click', ev => { if (ev.target === $('memModal')) $('memModal').style.display = 'none'; });


// ========== v1.3.5 全面体验精修模块 ==========


// 1) 原生优先文件选择（彻底解决 WebView 下导入酒馆卡/世界书/备份点不动）(#4)
let _binPickSeq = 0;
function pickBinaryFileCross(accept, onPicked) {
  if (window.AppBridge && window.AppBridge.pickBinaryFile) {
    const cbName = '__helperBinPick_' + (++_binPickSeq);
    window[cbName] = (res) => {
      try { delete window[cbName]; } catch (e) {}
      if (!res || res.error) { showToast((res && res.error) || '文件读取失败'); return; }
      if (res.isPng) {
        onPicked({ name: res.name || 'card.png', isPng: true, charaJson: res.charaJson || '', avatar: res.avatar || '', fullImage: res.fullImage || '' });
        return;
      }
      try {
        const bin = atob(String(res.base64 || '').replace(/\s+/g, ''));
        const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        onPicked({ name: res.name || 'file', bytes: u8 });
      } catch (e) { showToast('文件解码失败'); }
    };
    window.AppBridge.pickBinaryFile(cbName);
    return;
  }
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = accept || '*/*';
  inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0';
  document.body.appendChild(inp);
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    try { inp.remove(); } catch (e) {}
    if (!f) return;
    const buf = await f.arrayBuffer();
    onPicked({ name: f.name || 'file', bytes: new Uint8Array(buf) });
  };
  inp.click();
}

function makeAvatarThumbFromPng(u8) {
  return new Promise(resolve => {
    try {
      const blob = new Blob([u8], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        try {
          const cv = document.createElement('canvas');
          cv.width = 96; cv.height = 96;
          const ctx = cv.getContext('2d');
          const s = Math.min(img.width, img.height);
          const sx = (img.width - s) / 2, sy = (img.height - s) / 2;
          ctx.drawImage(img, sx, sy, s, s, 0, 0, 96, 96);
          URL.revokeObjectURL(url);
          resolve(cv.toDataURL('image/jpeg', 0.78));
        } catch (e) { URL.revokeObjectURL(url); resolve(''); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
      img.src = url;
    } catch (e) { resolve(''); }
  });
}

// 覆盖酒馆卡导入：走原生 pickBinaryFileCross + 提取 96x96 头像 + 记录世界书来源 source='tavern'
triggerImportTavernCard = function(onDone) {
  pickBinaryFileCross('.png,.json,image/png,application/json', async (file) => {
    try {
      let rawObj = null, avatarData = '';
      if (file.isPng) {
        if (!file.charaJson) { showToast('该 PNG 图片中不包含酒馆角色卡数据'); return; }
        rawObj = JSON.parse(file.charaJson);
        avatarData = file.avatar || '';
      } else {
        const isPngFile = file.name.toLowerCase().endsWith('.png') ||
          (file.bytes && file.bytes.length > 4 && file.bytes[0] === 137 && file.bytes[1] === 80 && file.bytes[2] === 78 && file.bytes[3] === 71);
        if (isPngFile) {
          rawObj = parsePngCharaJson(file.bytes.buffer);
          avatarData = await makeAvatarThumbFromPng(file.bytes);
        } else {
          rawObj = JSON.parse(new TextDecoder('utf-8').decode(file.bytes));
        }
      }
      const card = extractTavernCard(rawObj);
      if (!card) { showToast('未识别到有效的酒馆角色卡数据'); return; }
      const r = await fetch(API + '/agents', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: card.name, setting: card.setting, firstMes: card.firstMes || '', avatar: avatarData })
      });
      const res = await r.json();
      const newAg = res.agent || res;
      if (!r.ok || !newAg || !newAg.id) { showToast(res.error || '导入角色卡失败'); return; }
      const cfgPayload = {
        isTavern: true,
        regexScripts: card.regexScripts || [],
        helperScripts: card.helperScripts || [],
        initialVars: card.initialVars || {},
        alternateGreetings: card.alternateGreetings || []
      };
      if (card.wbEntries && card.wbEntries.length) {
        const wbr = await fetch(API + '/worldbooks', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: card.wbName, entries: card.wbEntries,
            boundAgentId: newAg.id, boundAgentName: card.name, source: 'tavern'
          })
        });
        const wbd = await wbr.json();
        if (wbr.ok && wbd.worldbook) cfgPayload.boundWorldbookId = wbd.worldbook.id;
      }
      await fetch(API + '/agents/' + newAg.id + '/config', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfgPayload)
      });
      await loadAgents();
      await loadRoleResources();
      selectAgent(newAg.id);
      showToast('已导入酒馆角色卡「' + card.name + '」' + (card.wbEntries && card.wbEntries.length ? '（含专属世界书）' : ''));
      if (onDone) onDone(newAg);
    } catch (e) { showToast('酒馆卡解析失败：' + (e && e.message ? e.message : e)); }
  });
};

// 覆盖世界书 JSON 导入按钮 + 备份文件选择按钮走原生选择器 (#4)
if ($('wbImportJsonBtn')) {
  const nb = $('wbImportJsonBtn').cloneNode(true);
  $('wbImportJsonBtn').parentNode.replaceChild(nb, $('wbImportJsonBtn'));
  nb.addEventListener('click', () => {
    pickBinaryFileCross('.json,application/json', async (file) => {
      try {
        const obj = JSON.parse(new TextDecoder('utf-8').decode(file.bytes));
        const rawEntries = obj.entries ? (Array.isArray(obj.entries) ? obj.entries : Object.values(obj.entries)) : [];
        const parsedEntries = parseTavernEntries(rawEntries);
        if (!parsedEntries.length) { showToast('未找到有效世界书条目'); return; }
        await fetch(API + '/worldbooks', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: obj.name || file.name.replace(/\.json$/i, ''),
            entries: parsedEntries, source: 'json'
          })
        });
        loadRoleResources();
        showToast('已导入世界书（共 ' + parsedEntries.length + ' 条条目）');
      } catch (e) { showToast('解析世界书 JSON 失败'); }
    });
  });
}
if ($('bkPickFileBtn')) {
  const nb2 = $('bkPickFileBtn').cloneNode(true);
  $('bkPickFileBtn').parentNode.replaceChild(nb2, $('bkPickFileBtn'));
  nb2.addEventListener('click', () => {
    pickBinaryFileCross('.json,application/json', (file) => {
      try {
        const decoded = new TextDecoder('utf-8').decode(file.bytes);
        window.__pendingImportJson = decoded;
        const sz = decoded.length >= 1048576 ? ((decoded.length / 1048576).toFixed(2) + ' MB') : ((decoded.length / 1024).toFixed(1) + ' KB');
        $('backupText').value = decoded.length > 60000
          ? ('【已载入备份文件：' + (file.name || 'backup.json') + '（' + sz + '），为防止卡顿已折叠全文，点击「确认恢复」立即导入】')
          : decoded;
        if ($('backupTip')) $('backupTip').textContent = '✅ 已载入文件：' + (file.name || 'backup.json') + '（' + sz + '），点击「确认恢复」即可导入。';
      } catch (e) { showToast('读取备份文件失败'); }
    });
  });
}

// 2) 恢复备份成功后自动全量刷新所有页面状态 (Critique)
if ($('bkImportBtn')) $('bkImportBtn').addEventListener('click', () => {
  setTimeout(() => {
    loadAgents(); loadChannels(); loadPrefs(); loadSkills(); loadTools(); loadPlugins(); loadMemories(); loadRoleResources();
  }, 600);
});

// 3) 侧边栏暗幕遮罩 + 软键盘弹起自动跟底 (Critique)
function syncSideScrim() {
  const sc = $('sideScrim');
  if (!sc || !sidebarEl) return;
  sc.classList.toggle('show', !sidebarEl.classList.contains('collapsed'));
}
if ($('sideScrim')) $('sideScrim').addEventListener('click', () => {
  if (dragMode) return;
  if (typeof sdelDisarm === 'function' && sdelDisarm) {
    sdelDisarm();
    return;
  }
  if (sidebarEl) sidebarEl.classList.add('collapsed');
  syncSideScrim();
});
if (typeof MutationObserver !== 'undefined' && sidebarEl) {
  new MutationObserver(syncSideScrim).observe(sidebarEl, { attributes: true, attributeFilter: ['class'] });
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    if (chatEl && (chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight) < 180) scrollBottom();
  });
}

// 5) 全面未保存内容防误丢二次确认（覆盖全部 8 个编辑弹窗）(#1)
const _modalSnapshots = {};
function snapModalValues(mid) {
  const m = $(mid); if (!m) return;
  const vals = [];
  m.querySelectorAll('input, textarea, select').forEach(el => vals.push(el.value || ''));
  _modalSnapshots[mid] = vals.join('\u0001');
}
function isModalDirty(mid) {
  const m = $(mid); if (!m || m.style.display !== 'flex') return false;
  if (_modalSnapshots[mid] === undefined) return false;
  const vals = [];
  m.querySelectorAll('input, textarea, select').forEach(el => vals.push(el.value || ''));
  return vals.join('\u0001') !== _modalSnapshots[mid];
}
async function tryCloseModalGuarded(mid, closeFn) {
  if (isModalDirty(mid)) {
    const ok = await askConfirm('有未保存的内容，确定放弃修改吗？', '放弃', '继续编辑');
    if (!ok) return false;
  }
  delete _modalSnapshots[mid];
  closeFn();
  return true;
}
['modal', 'wbModal', 'piModal', 'skModal', 'plgModal', 'memModal', 'msgEdit', 'fullInputModal'].forEach(mid => {
  const el = $(mid);
  if (!el) return;
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => {
      if (el.style.display === 'flex') setTimeout(() => snapModalValues(mid), 30);
    }).observe(el, { attributes: true, attributeFilter: ['style'] });
  }
  el.addEventListener('click', ev => {
    if (ev.target === el) {
      ev.stopImmediatePropagation();
      tryCloseModalGuarded(mid, () => { el.style.display = 'none'; });
    }
  }, true);
});


// ========== v1.3.6 完整落地模块 ==========


// 3) 软键盘弹起自动跟底 (#7)
window.addEventListener('resize', () => {
  if (chatEl && (chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight) < 260) {
    setTimeout(scrollBottom, 60);
  }
});
if (inputEl) {
  inputEl.addEventListener('focus', () => {
    setTimeout(scrollBottom, 120);
    setTimeout(scrollBottom, 340);
  });
  // #12：中文输入法实时触发强制发送显示
  ['keyup', 'compositionupdate', 'compositionend', 'change'].forEach(evName => {
    inputEl.addEventListener(evName, updateForceSendVisibility);
  });
}

// 4) AI 气泡展示角色卡头像 (#6) + 命中世界书提示 (#9) + 过滤历史残留 [本轮工具记录:...] (#1)
const _origRenderAnsV136 = renderAnswerInto;
renderAnswerInto = function(bubble, parsed, progress, toolCalls, thinkOpts) {
  if (parsed && typeof parsed.body === 'string') {
    parsed = Object.assign({}, parsed, { body: parsed.body.replace(/\n*\[本轮工具记录:[^\]]*\]\s*$/g, '').trim() });
  }
  _origRenderAnsV136(bubble, parsed, progress, toolCalls, thinkOpts);
  if (!bubble || !bubble.classList || !bubble.classList.contains('ai')) return;
  // 命中世界书提示 (#9)
  const hits = (typeof showWorldbookHitMode !== 'undefined' && showWorldbookHitMode && thinkOpts && Array.isArray(thinkOpts.hitWorldbooks)) ? thinkOpts.hitWorldbooks : [];
  if (hits.length && !bubble.querySelector('.wb-hit-badge')) {
    const hb = document.createElement('div');
    hb.className = 'wb-hit-badge';
    hb.textContent = '📖 命中世界书：' + hits.join('、');
    bubble.insertBefore(hb, bubble.firstChild);
  }
  // 对话区角色卡头像 (#6)
  const curAg = agents.find(x => x.id === currentId);
  if (curAg && curAg.avatar && !bubble.querySelector('.ai-role-hd')) {
    const hd = document.createElement('div');
    hd.className = 'ai-role-hd';
    hd.innerHTML = '<img class="ai-ava" src="' + curAg.avatar + '" alt="" /><span>' + escHtml(curAg.name || '') + '</span>';
    bubble.insertBefore(hd, bubble.firstChild);
  }
};

// 5) 全面未保存内容二次确认：接管全部取消按钮 + 物理返回键 (#10)
const _cancelBtnMap = [
  ['fCancel', 'modal', () => closeModal()],
  ['wbCancelBtn', 'wbModal', () => { $('wbModal').style.display = 'none'; }],
  ['piCancelBtn', 'piModal', () => { $('piModal').style.display = 'none'; }],
  ['skmCancelBtn', 'skModal', () => { $('skModal').style.display = 'none'; }],
  ['plgmCancelBtn', 'plgModal', () => { $('plgModal').style.display = 'none'; }],
  ['memCancelBtn', 'memModal', () => { $('memModal').style.display = 'none'; }],
  ['meCancel', 'msgEdit', () => { $('msgEdit').style.display = 'none'; }]
];
_cancelBtnMap.forEach(pair => {
  const btn = $(pair[0]), mid = pair[1], closeFn = pair[2];
  if (!btn) return;
  const clone = btn.cloneNode(true);
  btn.parentNode.replaceChild(clone, btn);
  clone.addEventListener('click', ev => {
    ev.stopPropagation();
    tryCloseModalGuarded(mid, closeFn);
  });
});



// ========== v1.3.7 精修模块 ==========
// 1) 原文直接选取复制模式 (#2)
let _selectingBubble = null;
function autoSelectAtPoint(bubble, x, y) {
  if (!bubble || !window.getSelection) return false;
  try {
    const sel = window.getSelection();
    sel.removeAllRanges();
    let range = null;
    if (x > 0 && y > 0 && document.caretRangeFromPoint) {
      const cr = document.caretRangeFromPoint(x, y);
      if (cr && cr.startContainer && bubble.contains(cr.startContainer) && cr.startContainer.nodeType === 3) {
        const txt = cr.startContainer.nodeValue || '';
        if (txt.trim().length > 0) {
          let s = Math.max(0, Math.min(cr.startOffset, txt.length));
          let e = s;
          // 智能扩展至当前词/短语边界（英文按单词，中文取 2-6 字，最多不跨句）
          while (s > 0 && !/[\s，。！？、；：,.!?;:\n]/.test(txt[s - 1]) && (cr.startOffset - s) < 6) s--;
          while (e < txt.length && !/[\s，。！？、；：,.!?;:\n]/.test(txt[e]) && (e - s) < 10) e++;
          if (e <= s) { s = Math.max(0, s - 2); e = Math.min(txt.length, s + 4); }
          if (e > s) {
            range = document.createRange();
            range.setStart(cr.startContainer, s);
            range.setEnd(cr.startContainer, e);
          }
        }
      }
    }
    if (!range) {
      const root = bubble.querySelector('.ans') || bubble;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
      let tn = null;
      while ((tn = walker.nextNode())) {
        if (tn.nodeValue && tn.nodeValue.trim().length > 0) break;
      }
      if (tn) {
        const len = tn.nodeValue.length;
        range = document.createRange();
        range.setStart(tn, 0);
        range.setEnd(tn, Math.min(len, 8));
      }
    }
    if (range) { sel.addRange(range); return true; }
  } catch (e) {}
  return false;
}
function enterInlineSelectionMode(bubble, x, y) {
  exitInlineSelectionMode();
  _selectingBubble = bubble;
  bubble.classList.add('selecting');
  if ($('selModeBar')) $('selModeBar').style.display = 'flex';
  if (window.AppBridge && window.AppBridge.setSelectionMode) window.AppBridge.setSelectionMode(true);
  setTimeout(() => { autoSelectAtPoint(bubble, x || 0, y || 0); }, 40);
  showToast('已选中此处文字，拖动两侧手柄即可自由选取复制');
}
function exitInlineSelectionMode() {
  if (_selectingBubble) {
    _selectingBubble.classList.remove('selecting');
    _selectingBubble = null;
  }
  if ($('selModeBar')) $('selModeBar').style.display = 'none';
  if (window.getSelection) { try { window.getSelection().removeAllRanges(); } catch (e) {} }
  if (window.AppBridge && window.AppBridge.setSelectionMode) window.AppBridge.setSelectionMode(false);
}
if ($('selModeExitBtn')) $('selModeExitBtn').addEventListener('click', exitInlineSelectionMode);

// 2) 侧边栏设置入口 (#5)
if ($('sideSettingsBtn')) $('sideSettingsBtn').addEventListener('click', () => {
  openSettings();
});

// 3) 个性化新增开关：显示命中世界书（默认关）+ 对话自动压缩上下文（可选轮数）(#11 & #16)
let showWorldbookHitMode = false;
let autoCompressMode = true;
let compressRoundsVal = 20;
function syncV137Switches() {
  if ($('wbHitSwitch')) $('wbHitSwitch').className = 'switch' + (showWorldbookHitMode ? ' on' : '');
  if ($('autoCompressSwitch')) $('autoCompressSwitch').className = 'switch' + (autoCompressMode ? ' on' : '');
  if ($('compressRoundsRow')) $('compressRoundsRow').style.display = autoCompressMode ? 'flex' : 'none';
  if ($('compressRoundsInput')) $('compressRoundsInput').value = String(compressRoundsVal || 20);
  if ($('compressRoundsSeg')) {
    $('compressRoundsSeg').querySelectorAll('button').forEach(b => {
      b.className = Number(b.getAttribute('data-r')) === compressRoundsVal ? 'on' : '';
    });
  }
}
if ($('wbHitSwitch')) $('wbHitSwitch').addEventListener('click', () => {
  showWorldbookHitMode = !showWorldbookHitMode;
  syncV137Switches();
  togglePref('showWorldbookHit', showWorldbookHitMode);
});
if ($('autoCompressSwitch')) $('autoCompressSwitch').addEventListener('click', () => {
  autoCompressMode = !autoCompressMode;
  syncV137Switches();
  togglePref('autoCompressOn', autoCompressMode);
});
if ($('compressRoundsSeg')) $('compressRoundsSeg').querySelectorAll('button').forEach(b => {
  b.addEventListener('click', () => {
    compressRoundsVal = Number(b.getAttribute('data-r')) || 15;
    syncV137Switches();
    fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ compressRounds: compressRoundsVal }) }).catch(() => {});
  });
});
fetch(API + '/prefs').then(r => r.ok ? r.json() : null).then(d => {
  if (!d) return;
  showWorldbookHitMode = d.showWorldbookHit === true;
  autoCompressMode = d.autoCompressOn !== false;
  compressRoundsVal = Number(d.compressRounds || 20);
  syncV137Switches();
}).catch(() => {});

// 4) 长期记忆单条精简折叠，点击展开全文 (#12)
if ($('memList')) {
  $('memList').addEventListener('click', ev => {
    const item = ev.target && ev.target.closest ? ev.target.closest('.mem-item') : null;
    if (!item || (ev.target && ev.target.tagName === 'BUTTON')) return;
    item.classList.toggle('expanded');
  });
}

// 5) 用户设定未保存返回二次确认 (#19)
let _userSettingSnap = '';

async function tryCloseUserPageGuarded() {
  const cur = $('userSetting') ? $('userSetting').value : '';
  if (cur !== _userSettingSnap) {
    const ok = await askConfirm('用户设定尚未保存，确定放弃修改吗？', '放弃', '继续编辑');
    if (!ok) return;
  }
  closeUserPage();
}
if ($('userBackBtn')) {
  const ub = $('userBackBtn').cloneNode(true);
  $('userBackBtn').parentNode.replaceChild(ub, $('userBackBtn'));
  ub.addEventListener('click', tryCloseUserPageGuarded);
}



// ========== v1.3.8 完整交互模块 ==========


// 3) 选取复制后自动退出选字模式 (#10)
document.addEventListener('copy', () => {
  if (_selectingBubble) {
    setTimeout(() => { exitInlineSelectionMode(); showToast('已复制选中文字'); }, 120);
  }
});

// 4) 多选批量删除消息模式 (#11)
let multiDelMode = false;
let multiDelSet = new Set();
function updateMultiDelBar() {
  if ($('mdStat')) $('mdStat').textContent = '已选 ' + multiDelSet.size + ' 条';
}
function enterMultiDeleteMode(initialIdx) {
  multiDelMode = true;
  multiDelSet = new Set();
  if (initialIdx >= 0) multiDelSet.add(initialIdx);
  document.body.classList.add('multi-del');
  if ($('row')) $('row').style.display = 'none';
  if ($('multiDelBar')) $('multiDelBar').style.display = 'flex';
  if (chatEl) {
    chatEl.querySelectorAll('.msg').forEach(el => {
      if (el.classList.contains('err') || el.classList.contains('cancel-note')) return;
      const idx = messageIndexOf(el);
      if (idx < 0) return;
      if (!el.querySelector('.md-chk')) {
        const chk = document.createElement('span');
        chk.className = 'md-chk';
        el.insertBefore(chk, el.firstChild);
      }
      const checked = multiDelSet.has(idx);
      el.classList.toggle('md-on', checked);
      el.querySelector('.md-chk').textContent = checked ? '✓' : '';
    });
  }
  updateMultiDelBar();
}
function exitMultiDeleteMode() {
  multiDelMode = false;
  multiDelSet.clear();
  document.body.classList.remove('multi-del');
  if ($('row')) $('row').style.display = '';
  if ($('multiDelBar')) $('multiDelBar').style.display = 'none';
  if (chatEl) {
    chatEl.querySelectorAll('.msg').forEach(el => {
      el.classList.remove('md-on');
      const chk = el.querySelector('.md-chk');
      if (chk) chk.remove();
    });
  }
}
if (chatEl) {
  chatEl.addEventListener('click', ev => {
    if (!multiDelMode) return;
    const msg = ev.target && ev.target.closest ? ev.target.closest('.msg') : null;
    if (!msg || msg.classList.contains('err') || msg.classList.contains('cancel-note')) return;
    ev.stopPropagation();
    const idx = messageIndexOf(msg);
    if (idx < 0) return;
    if (multiDelSet.has(idx)) multiDelSet.delete(idx); else multiDelSet.add(idx);
    const on = multiDelSet.has(idx);
    msg.classList.toggle('md-on', on);
    const chk = msg.querySelector('.md-chk');
    if (chk) chk.textContent = on ? '✓' : '';
    updateMultiDelBar();
  }, true);
}
if ($('mdCancelBtn')) $('mdCancelBtn').addEventListener('click', exitMultiDeleteMode);
if ($('mdResetBtn')) $('mdResetBtn').addEventListener('click', () => {
  if (!chatEl) return;
  multiDelSet.clear();
  chatEl.querySelectorAll('.msg').forEach(el => {
    el.classList.remove('md-on');
    const chk = el.querySelector('.md-chk');
    if (chk) chk.textContent = '';
  });
  updateMultiDelBar();
});
if ($('mdConfirmBtn')) $('mdConfirmBtn').addEventListener('click', async () => {
  if (!multiDelSet.size) { showToast('请先选择要删除的消息'); return; }
  const ok = await askConfirm('确定删除已选中的 ' + multiDelSet.size + ' 条消息吗？', '删除', '取消');
  if (!ok) return;
  const indices = Array.from(multiDelSet);
  try {
    const r = await fetch(API + '/agents/' + currentId + '/messages/batch_delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId, indices })
    });
    if (r.ok) {
      exitMultiDeleteMode();
      await selectAgent(currentId, currentSessionId);
      showToast('已删除 ' + indices.length + ' 条消息');
    }
  } catch (e) { showToast('批量删除失败'); }
});

// 5) 软件统一风格胶囊选择器 .seg-pick（彻底替代系统原生 select 下拉框）(#13)
function syncSegPick(inputId) {
  const inp = $(inputId);
  const box = document.querySelector('.seg-pick[data-for="' + inputId + '"]');
  if (!inp || !box) return;
  const v = inp.value;
  box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.getAttribute('data-v') === v));
}
document.querySelectorAll('.seg-pick').forEach(box => {
  const targetId = box.getAttribute('data-for');
  box.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      const inp = $(targetId); if (!inp) return;
      inp.value = btn.getAttribute('data-v') || '';
      syncSegPick(targetId);
      if (targetId === 'wbPosition' && $('wbInsertDepthRow')) { $('wbInsertDepthRow').style.display = inp.value === 'at_depth' ? 'flex' : 'none'; }
      if (targetId === 'plgmType') {
        const isHttp = inp.value === 'http_tool';
        if ($('plgmHookBox')) $('plgmHookBox').style.display = isHttp ? 'none' : 'flex';
        if ($('plgmHttpBox')) $('plgmHttpBox').style.display = isHttp ? 'flex' : 'none';
      }
    });
  });
});
// 打开世界书/插件弹窗时同步胶囊高亮
['wbModal', 'plgModal'].forEach(mid => {
  const el = $(mid);
  if (el && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => {
      if (el.style.display === 'flex') { syncSegPick('wbPosition'); syncSegPick('plgmType'); syncSegPick('plgmMethod'); }
    }).observe(el, { attributes: true, attributeFilter: ['style'] });
  }
});

// 6) 每次点开 用户 / 角色卡 / 工具 / 设置 自动回到顶部 (#14)
function resetScrollTops(ids) {
  ids.forEach(id => { const el = $(id); if (el) el.scrollTop = 0; });
}

if ($('roleCenterBtn')) $('roleCenterBtn').addEventListener('click', () => {
  resetScrollTops(['rTabCards', 'rTabWorldbooks', 'rTabInserts']);
});




// ========== v1.3.9：阻断所有全屏弹窗内横向手势透传到背后滑动标签页 (#7) ==========
document.querySelectorAll('.uni-modal, #modal').forEach(m => {
  m.addEventListener('touchstart', ev => { ev.stopPropagation(); }, { passive: true });
  m.addEventListener('touchmove', ev => { ev.stopPropagation(); }, { passive: true });
});

// ========== v1.4.0 综合升级模块 ==========
// 1) #9：拖进垃圾桶的清爽删除音效（Web Audio API 纯合成，离线零依赖）
let _trashAudioCtx = null;
function unlockTrashAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!_trashAudioCtx) _trashAudioCtx = new AC();
    if (_trashAudioCtx.state === 'suspended') _trashAudioCtx.resume();
  } catch (e) {}
}
document.addEventListener('touchstart', unlockTrashAudio, { passive: true, once: true });
document.addEventListener('click', unlockTrashAudio, { passive: true, once: true });
function playTrashSound() {
  try {
    unlockTrashAudio();
    const ctx = _trashAudioCtx;
    if (!ctx) return;
    const now = ctx.currentTime + 0.01;
    // 清爽悦耳的移动端删除反馈：两段柔和纯音滑落（E5 -> A4）+ 轻柔空气收尾，无刺耳杂音
    const o1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(620, now);
    o1.frequency.exponentialRampToValueAtTime(340, now + 0.14);
    g1.gain.setValueAtTime(0.001, now);
    g1.gain.linearRampToValueAtTime(0.24, now + 0.015);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    o1.connect(g1); g1.connect(ctx.destination);
    o1.start(now); o1.stop(now + 0.19);

    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(380, now + 0.08);
    o2.frequency.exponentialRampToValueAtTime(175, now + 0.42);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, now + 0.08);
    lp.frequency.exponentialRampToValueAtTime(360, now + 0.45);
    g2.gain.setValueAtTime(0.001, now + 0.08);
    g2.gain.linearRampToValueAtTime(0.18, now + 0.11);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    o2.connect(lp); lp.connect(g2); g2.connect(ctx.destination);
    o2.start(now + 0.08); o2.stop(now + 0.50);
  } catch (e) {}
}

// 2) #6 & #10：统一「立即压缩上下文」与「存入长期记忆」（双阶段完整提示）
if ($('compressChatBtn')) $('compressChatBtn').addEventListener('click', () => { closeChatMore(); doCompressSession(); });
async function doCompressSession() {
  if (!currentId || busy) return;
  showToast('正在压缩早期对话上下文…');
  try {
    const r = await fetch(API + '/agents/' + currentId + '/compress', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId })
    });
    const d = await r.json();
    if (!r.ok || !d.ok) { showToast(d.error || '当前对话太短，暂无需压缩'); return; }
    await selectAgent(currentId, currentSessionId);
    showToast('已压缩前 ' + (d.compressedCount || 0) + ' 条早期消息（保留最近 2 轮）');
  } catch (e) { showToast('压缩失败：' + (e && e.message ? e.message : e)); }
}
async function doMemorizeSession() {
  if (!currentId) return;
  showToast('正在提炼当前对话存入长期记忆…');
  try {
    const r = await fetch(API + '/agents/' + currentId + '/memorize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId })
    });
    const d = await r.json();
    if (!r.ok || !d.ok) { showToast(d.error || '当前会话暂无可提炼内容'); return; }
    const title = (d.memory && d.memory.title) ? ('：' + d.memory.title) : '';
    showToast('已提炼并存入长期记忆' + title);
  } catch (e) { showToast('存入长期记忆失败：' + (e && e.message ? e.message : e)); }
}

// 3) #4：「超过多少轮开始压缩」禁止输入小数点/符号，仅允许纯整数
if ($('compressRoundsInput')) {
  const cri = $('compressRoundsInput');
  cri.addEventListener('keydown', ev => {
    if (ev.key === '.' || ev.key === ',' || ev.key === '-' || ev.key === '+' || ev.key === 'e' || ev.key === 'E') {
      ev.preventDefault();
    }
  });
  cri.addEventListener('input', () => {
    const cleaned = String(cri.value || '').replace(/\D+/g, '');
    if (cri.value !== cleaned) cri.value = cleaned;
  });
  cri.addEventListener('change', () => {
    const n = Math.max(2, Math.min(200, parseInt(String(cri.value || '').replace(/\D+/g, ''), 10) || 20));
    cri.value = String(n);
    compressRoundsVal = n;
    fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ compressRounds: n }) }).catch(() => {});
  });
}

// ========== v1.4.4：拖拽完成按钮绑定 ==========
if ($('dragDoneBtn')) {
  $('dragDoneBtn').addEventListener('click', ev => {
    ev.stopPropagation();
    haptic(8);
    stopDragMode();
  });
}


// ========== v1.5.1：酒馆风格记忆表格完整模块 ==========
let memTables = [];
let mtCurIdx = 0;
let memTableEnabled = false;
let memTableRounds = 1;
let memTableChannelId = '';
let memTableModel = '';
let memTableToastOn = false;
let _mtRoundCounter = {};
let _mtEditCell = null; // { tIdx, rIdx, cIdx }
let _mtEditTblIdx = -1; // -1 = new table

function syncMemTablePrefsUI() {
  if ($('mtMasterSwitch')) $('mtMasterSwitch').className = 'switch' + (memTableEnabled ? ' on' : '');
  if ($('mtRoundsInput')) $('mtRoundsInput').value = String(memTableRounds || 1);
  if ($('memTableToastSwitch')) $('memTableToastSwitch').className = 'switch' + (memTableToastOn ? ' on' : '');
  if ($('mtModelBtn')) {
    if (!memTableChannelId) {
      $('mtModelBtn').textContent = '跟随当前对话模型 ▾';
    } else {
      const ch = (channels || []).find(c => c.id === memTableChannelId);
      const lbl = ch ? (ch.name + (memTableModel ? (' · ' + memTableModel) : '')) : memTableChannelId;
      $('mtModelBtn').textContent = lbl + ' ▾';
    }
  }
}

fetch(API + '/prefs').then(r => r.ok ? r.json() : null).then(d => {
  if (!d) return;
  memTableEnabled = d.memTableEnabled === true;
  memTableRounds = Math.max(1, Number(d.memTableRounds || 1));
  memTableChannelId = d.memTableChannelId || '';
  memTableModel = d.memTableModel || '';
  memTableToastOn = d.memTableToastOn === true;
  syncMemTablePrefsUI();
}).catch(() => {});

if ($('memTableToastSwitch')) $('memTableToastSwitch').addEventListener('click', () => {
  memTableToastOn = !memTableToastOn;
  syncMemTablePrefsUI();
  togglePref('memTableToastOn', memTableToastOn);
});
if ($('mtMasterSwitch')) $('mtMasterSwitch').addEventListener('click', () => {
  memTableEnabled = !memTableEnabled;
  syncMemTablePrefsUI();
  togglePref('memTableEnabled', memTableEnabled);
});
if ($('mtRoundsInput')) {
  const ri = $('mtRoundsInput');
  ri.addEventListener('keydown', ev => { if (['.', ',', '-', '+', 'e', 'E'].indexOf(ev.key) >= 0) ev.preventDefault(); });
  ri.addEventListener('input', () => { const c = String(ri.value || '').replace(/\D+/g, ''); if (ri.value !== c) ri.value = c; });
  ri.addEventListener('change', () => {
    const n = Math.max(1, Math.min(50, parseInt(String(ri.value || '').replace(/\D+/g, ''), 10) || 1));
    memTableRounds = n; ri.value = String(n);
    fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memTableRounds: n }) }).catch(() => {});
  });
}

async function loadMemTables() {
  if (!currentId) return;
  try {
    const r = await fetch(API + '/agents/' + encodeURIComponent(currentId) + '/tables?sessionId=' + encodeURIComponent(currentSessionId || ''));
    if (!r.ok) return;
    const d = await r.json();
    memTables = Array.isArray(d.tables) ? d.tables : [];
    if (mtCurIdx >= memTables.length) mtCurIdx = Math.max(0, memTables.length - 1);
    renderMemTables();
  } catch (e) {}
}

async function saveMemTables() {
  if (!currentId) return;
  try {
    await fetch(API + '/agents/' + encodeURIComponent(currentId) + '/tables', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId || '', tables: memTables })
    });
  } catch (e) {}
}

function renderMemTables() {
  const tabsEl = $('mtTabs'), tblEl = $('mtTable'), empEl = $('mtEmptyTip');
  if (!tabsEl || !tblEl) return;
  tabsEl.innerHTML = '';
  memTables.forEach((t, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mt-tab' + (idx === mtCurIdx ? ' on' : '') + (t.enabled === false ? ' off-tbl' : '');
    const rCnt = Array.isArray(t.rows) ? t.rows.length : 0;
    b.textContent = (t.name || '表格') + (rCnt > 0 ? (' (' + rCnt + ')') : '');
    b.addEventListener('click', () => { mtCurIdx = idx; renderMemTables(); });
    tabsEl.appendChild(b);
  });
  const cur = memTables[mtCurIdx];
  if (!cur) {
    if ($('mtCurName')) $('mtCurName').textContent = '暂无表格';
    tblEl.innerHTML = '';
    if (empEl) empEl.style.display = 'block';
    return;
  }
  if ($('mtCurName')) $('mtCurName').textContent = cur.name || '表格';
  if ($('mtCurSwitch')) $('mtCurSwitch').className = 'switch' + (cur.enabled !== false ? ' on' : '');
  const cols = Array.isArray(cur.columns) ? cur.columns : [];
  const rows = Array.isArray(cur.rows) ? cur.rows : [];
  let html = '<thead><tr>';
  cols.forEach(c => { html += '<th>' + escHtml(c) + '</th>'; });
  html += '<th class="mt-del-td">操作</th></tr></thead><tbody>';
  rows.forEach((row, rIdx) => {
    html += '<tr>';
    cols.forEach((_, cIdx) => {
      const val = (Array.isArray(row) && row[cIdx] !== undefined) ? String(row[cIdx]) : '';
      html += '<td data-r="' + rIdx + '" data-c="' + cIdx + '">' + (val ? escHtml(val) : '<span style="opacity:.38">—</span>') + '</td>';
    });
    html += '<td class="mt-del-td"><button type="button" class="mt-row-del" data-del-r="' + rIdx + '" title="删除此行">×</button></td></tr>';
  });
  html += '</tbody>';
  tblEl.innerHTML = html;
  if (empEl) empEl.style.display = rows.length ? 'none' : 'block';

  tblEl.querySelectorAll('td[data-r]').forEach(td => {
    td.addEventListener('click', () => {
      const rIdx = parseInt(td.getAttribute('data-r'), 10);
      const cIdx = parseInt(td.getAttribute('data-c'), 10);
      _mtEditCell = { tIdx: mtCurIdx, rIdx, cIdx };
      const curRow = (cur.rows && cur.rows[rIdx]) || [];
      if ($('mtCellTitle')) $('mtCellTitle').textContent = (cur.name || '') + ' · ' + (cols[cIdx] || '');
      if ($('mtCellVal')) $('mtCellVal').value = curRow[cIdx] || '';
      if ($('mtCellModal')) $('mtCellModal').style.display = 'flex';
    });
  });
  tblEl.querySelectorAll('button[data-del-r]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      const rIdx = parseInt(btn.getAttribute('data-del-r'), 10);
      if (Array.isArray(cur.rows) && rIdx >= 0 && rIdx < cur.rows.length) {
        cur.rows.splice(rIdx, 1);
        renderMemTables();
        saveMemTables();
      }
    });
  });
}

function openMemTablePage() {
  if (!currentId) return;
  closeChatMore();
  if (sidebarEl) sidebarEl.classList.add('collapsed');
  syncSideScrim();
  syncMemTablePrefsUI();
  slideOpen($('memTablePage'));
  if ($('memTableBody')) $('memTableBody').scrollTop = 0;
  loadMemTables();
}

if ($('memTableBtn')) $('memTableBtn').addEventListener('click', openMemTablePage);
if ($('mtBackBtn')) $('mtBackBtn').addEventListener('click', () => slideClose($('memTablePage')));

if ($('mtCurSwitch')) $('mtCurSwitch').addEventListener('click', () => {
  const cur = memTables[mtCurIdx]; if (!cur) return;
  cur.enabled = cur.enabled === false ? true : false;
  renderMemTables(); saveMemTables();
});

if ($('mtAddRowBtn')) $('mtAddRowBtn').addEventListener('click', () => {
  const cur = memTables[mtCurIdx]; if (!cur) return;
  const cols = Array.isArray(cur.columns) ? cur.columns : [];
  if (!Array.isArray(cur.rows)) cur.rows = [];
  cur.rows.push(cols.map(() => ''));
  renderMemTables(); saveMemTables();
});

if ($('mtCellCancelBtn')) $('mtCellCancelBtn').addEventListener('click', () => { $('mtCellModal').style.display = 'none'; });
if ($('mtCellSaveBtn')) $('mtCellSaveBtn').addEventListener('click', () => {
  if (!_mtEditCell) return;
  const t = memTables[_mtEditCell.tIdx];
  if (t && Array.isArray(t.rows) && t.rows[_mtEditCell.rIdx]) {
    t.rows[_mtEditCell.rIdx][_mtEditCell.cIdx] = ($('mtCellVal').value || '').trim();
    renderMemTables(); saveMemTables();
  }
  $('mtCellModal').style.display = 'none';
});

if ($('mtAddTableBtn')) $('mtAddTableBtn').addEventListener('click', () => {
  _mtEditTblIdx = -1;
  if ($('mtTblModalTitle')) $('mtTblModalTitle').textContent = '新建记忆表';
  if ($('mtTblName')) $('mtTblName').value = '';
  if ($('mtTblCols')) $('mtTblCols').value = '';
  if ($('mtTblDelBtn')) $('mtTblDelBtn').style.display = 'none';
  if ($('mtTableModal')) $('mtTableModal').style.display = 'flex';
});
if ($('mtEditTblBtn')) $('mtEditTblBtn').addEventListener('click', () => {
  const cur = memTables[mtCurIdx]; if (!cur) return;
  _mtEditTblIdx = mtCurIdx;
  if ($('mtTblModalTitle')) $('mtTblModalTitle').textContent = '编辑表头';
  if ($('mtTblName')) $('mtTblName').value = cur.name || '';
  if ($('mtTblCols')) $('mtTblCols').value = (cur.columns || []).join(',');
  if ($('mtTblDelBtn')) $('mtTblDelBtn').style.display = 'inline-flex';
  if ($('mtTableModal')) $('mtTableModal').style.display = 'flex';
});
if ($('mtTblCancelBtn')) $('mtTblCancelBtn').addEventListener('click', () => { $('mtTableModal').style.display = 'none'; });
if ($('mtTblSaveBtn')) $('mtTblSaveBtn').addEventListener('click', () => {
  const nm = ($('mtTblName').value || '').trim();
  const cols = ($('mtTblCols').value || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
  if (!nm || !cols.length) { showToast('请填写表名和至少一个列名'); return; }
  if (_mtEditTblIdx < 0) {
    memTables.push({ id: 't_' + Date.now(), name: nm, enabled: true, columns: cols, rows: [] });
    mtCurIdx = memTables.length - 1;
  } else {
    const cur = memTables[_mtEditTblIdx];
    if (cur) {
      cur.name = nm;
      cur.columns = cols;
      if (Array.isArray(cur.rows)) {
        cur.rows = cur.rows.map(r => cols.map((_, ci) => (Array.isArray(r) && r[ci] !== undefined) ? r[ci] : ''));
      }
    }
  }
  $('mtTableModal').style.display = 'none';
  renderMemTables(); saveMemTables();
});
if ($('mtTblDelBtn')) $('mtTblDelBtn').addEventListener('click', async () => {
  if (_mtEditTblIdx < 0 || !memTables[_mtEditTblIdx]) return;
  const ok = await askConfirm('确定删除表格「' + memTables[_mtEditTblIdx].name + '」及其所有数据吗？', '删除', '取消');
  if (!ok) return;
  memTables.splice(_mtEditTblIdx, 1);
  mtCurIdx = Math.max(0, mtCurIdx - 1);
  $('mtTableModal').style.display = 'none';
  renderMemTables(); saveMemTables();
});

// 填表模型选择器（与输入框右侧渠道弹窗同款可展开/收起样式）
function openMtModelModal() {
  const m = $('mtModelModal'), list = $('mtModelList');
  if (!m || !list) return;
  list.innerHTML = '';
  const followBtn = document.createElement('button');
  followBtn.type = 'button';
  followBtn.className = 'mt-ch-btn' + (!memTableChannelId ? ' on' : '');
  followBtn.innerHTML = '<span>跟随当前对话模型</span>' + (!memTableChannelId ? '<span style="color:var(--accent);font-weight:800">✓</span>' : '');
  followBtn.addEventListener('click', () => {
    m.style.display = 'none';
    memTableChannelId = ''; memTableModel = '';
    syncMemTablePrefsUI();
    fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memTableChannelId: '', memTableModel: '' }) }).catch(() => {});
  });
  list.appendChild(followBtn);

  (channels || []).filter(c => c && c.enabled && !c.locked && c.id !== 'builtin').forEach(c => {
    const ms = channelModels(c);
    const isCurCh = memTableChannelId === c.id;
    const chBtn = document.createElement('button');
    chBtn.type = 'button';
    chBtn.className = 'mt-ch-btn' + (isCurCh ? ' on' : '');
    chBtn.innerHTML = '<span>' + escHtml(c.name) + '</span><span class="mt-ch-arrow"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg></span>';
    const box = document.createElement('div');
    box.className = 'mt-ch-models';
    chBtn.addEventListener('click', () => {
      const prevTop = list.scrollTop;
      const openNow = box.classList.toggle('open');
      chBtn.classList.toggle('open', openNow);
      list.scrollTop = prevTop;
    });
    ms.forEach(mdl => {
      const isOn = isCurCh && memTableModel === mdl;
      const mb = document.createElement('button');
      mb.type = 'button';
      mb.className = 'mt-ch-model' + (isOn ? ' on' : '');
      mb.innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">' + escHtml(mdl) + '</span>' + (isOn ? '<span style="color:var(--accent);font-weight:800;margin-left:6px">✓</span>' : '');
      mb.addEventListener('click', () => {
        m.style.display = 'none';
        memTableChannelId = c.id; memTableModel = mdl;
        syncMemTablePrefsUI();
        fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memTableChannelId: c.id, memTableModel: mdl }) }).catch(() => {});
      });
      box.appendChild(mb);
    });
    list.appendChild(chBtn);
    list.appendChild(box);
  });
  m.style.display = 'flex';
}
if ($('mtModelBtn')) $('mtModelBtn').addEventListener('click', openMtModelModal);
if ($('mtModelCancelBtn')) $('mtModelCancelBtn').addEventListener('click', () => { $('mtModelModal').style.display = 'none'; });

['mtCellModal', 'mtTableModal', 'mtModelModal'].forEach(mid => {
  const el = $(mid);
  if (el) {
    el.addEventListener('touchstart', ev => ev.stopPropagation(), { passive: true });
    el.addEventListener('touchmove', ev => ev.stopPropagation(), { passive: true });
    el.addEventListener('click', ev => { if (ev.target === el) el.style.display = 'none'; });
  }
});

// 手动「立即整理」与后台自动填表（A 方案，零阻塞）
async function runMemTableExtract(aid, sid, manual) {
  if (!aid) return;
  if (manual) showToast('正在分析对话整理记忆表格…');
  try {
    const r = await fetch(API + '/agents/' + encodeURIComponent(aid) + '/tables/extract', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: sid || '',
        channelId: memTableChannelId || selectedChannelId || '',
        model: memTableModel || selectedModel || ''
      })
    });
    const d = await r.json();
    if (!r.ok || !d.ok) {
      if (manual) showToast(d.error || '整理失败');
      return;
    }
    if (aid === currentId && (sid || '') === (currentSessionId || '') && Array.isArray(d.tables)) {
      memTables = d.tables;
      if ($('memTablePage') && $('memTablePage').style.display === 'flex') renderMemTables();
    }
    const cnt = Number(d.updatedCount || 0);
    if (manual) {
      showToast(cnt > 0 ? ('记忆表格已更新（变更 ' + cnt + ' 项）') : '对话中暂无需要写入表格的新内容');
    } else if (memTableToastOn && cnt > 0) {
      showToast('记忆表格已自动更新（' + cnt + ' 项）');
    }
  } catch (e) {
    if (manual) showToast('整理失败：' + (e && e.message ? e.message : e));
  }
}

if ($('mtExtractBtn')) $('mtExtractBtn').addEventListener('click', () => runMemTableExtract(currentId, currentSessionId, true));

function maybeAutoExtractMemTables(aid, sid) {
  if (!memTableEnabled || !aid) return;
  const key = aid + '::' + (sid || '');
  _mtRoundCounter[key] = (_mtRoundCounter[key] || 0) + 1;
  const step = Math.max(1, Number(memTableRounds || 1));
  if (_mtRoundCounter[key] % step !== 0) return;
  // 非阻塞后台静默触发，完全不耽误继续聊天
  runMemTableExtract(aid, sid, false);
}


// ========== v1.5.4：角色卡头像选择 + 误选酒馆卡图片智能检测提醒 ==========
function detectTavernPngBytes(bytes) {
  if (!bytes || bytes.length < 24) return false;
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return false;
  let off = 8;
  while (off + 12 <= bytes.length) {
    const len = ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
      const start = off + 8;
      const end = Math.min(bytes.length, start + Math.min(len, 16));
      let key = '';
      for (let i = start; i < end && bytes[i] !== 0; i++) key += String.fromCharCode(bytes[i]);
      if (key.toLowerCase() === 'chara' || key.toLowerCase() === 'ccv3') return true;
    }
    if (type === 'IEND') break;
    off += 12 + len;
  }
  return false;
}
if ($('fClearAvatarBtn')) {
  $('fClearAvatarBtn').addEventListener('click', () => {
    pendingModalAvatar = '';
    syncModalAvatarPreview();
  });
}
function bytesToDataUrl(u8, name) {
  return new Promise(resolve => {
    try {
      const mime = /\.png$/i.test(name || '') ? 'image/png'
        : (/\.webp$/i.test(name || '') ? 'image/webp'
        : (/\.gif$/i.test(name || '') ? 'image/gif' : 'image/jpeg'));
      const blob = new Blob([u8], { type: mime });
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ''));
      fr.onerror = () => resolve('');
      fr.readAsDataURL(blob);
    } catch (e) { resolve(''); }
  });
}
if ($('fPickAvatarBtn')) {
  $('fPickAvatarBtn').addEventListener('click', () => {
    pickBinaryFileCross('image/*', async (res) => {
      if (!res) return;
      let isTavern = !!(res.charaJson && String(res.charaJson).trim().length > 2);
      let rawDataUrl = res.fullImage || res.avatar || res.avatarDataUrl || '';
      if (res.bytes && res.bytes.length) {
        if (!isTavern && detectTavernPngBytes(res.bytes)) isTavern = true;
        if (!rawDataUrl) rawDataUrl = await bytesToDataUrl(res.bytes, res.name);
      } else if (res.base64) {
        try {
          const bin = atob(String(res.base64).replace(/\s+/g, ''));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          if (!isTavern && detectTavernPngBytes(bytes)) isTavern = true;
          if (!rawDataUrl) rawDataUrl = await bytesToDataUrl(bytes, res.name);
        } catch (e) {}
      }
      if (!rawDataUrl) { showToast('无法读取所选图片'); return; }
      if (isTavern) {
        const ok = await askConfirm(
          '检测到这张图片是「酒馆角色卡」！如需完整导入角色设定与世界书，请使用「导入酒馆卡」；是否仍仅将其图片用作头像？',
          '仅作头像', '取消'
        );
        if (!ok) return;
      }
      openAvatarCropper(rawDataUrl, (croppedUrl) => {
        if (!croppedUrl) return;
        pendingModalAvatar = croppedUrl;
        syncModalAvatarPreview();
        showToast('头像已裁剪，点击保存生效');
      });
    });
  });
}

// #3：记忆表格「恢复默认」（恢复该会话默认预设表并清空该会话现有表格数据）
if ($('mtResetBtn')) {
  $('mtResetBtn').addEventListener('click', async () => {
    if (!currentId) return;
    const ok = await askConfirm('确定恢复当前会话的默认记忆表格吗？该会话现有的记忆表格数据将被清空。', '恢复默认', '取消');
    if (!ok) return;
    try {
      const r = await fetch(API + '/agents/' + encodeURIComponent(currentId) + '/tables/reset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: currentSessionId || '' })
      });
      const d = await r.json();
      if (r.ok && d.ok) {
        memTables = Array.isArray(d.tables) ? d.tables : [];
        mtCurIdx = 0;
        renderMemTables();
        showToast('已恢复当前会话默认记忆表格');
      } else {
        showToast(d.error || '恢复失败');
      }
    } catch (e) { showToast('恢复失败'); }
  });
}


// ========== v1.5.8：交互式圆形头像布局调整与剪裁引擎 ==========
let _cropImg = null, _cropScale = 1, _cropBaseScale = 1, _cropX = 0, _cropY = 0, _cropDoneCb = null;
function clampCropPos() {
  if (!_cropImg) return;
  const stage = 240;
  const drawW = _cropImg.width * _cropBaseScale * _cropScale;
  const drawH = _cropImg.height * _cropBaseScale * _cropScale;
  const maxX = Math.max(0, (drawW - stage) / 2);
  const maxY = Math.max(0, (drawH - stage) / 2);
  _cropX = Math.max(-maxX, Math.min(maxX, _cropX));
  _cropY = Math.max(-maxY, Math.min(maxY, _cropY));
}
function drawCropStage() {
  const cv = $('avCropCanvas');
  if (!cv || !_cropImg) return;
  clampCropPos();
  const stage = 240;
  const dpr = Math.min(Math.max(window.devicePixelRatio || 2, 2), 3);
  const targetPx = Math.round(stage * dpr);
  if (cv.width !== targetPx || cv.height !== targetPx) {
    cv.width = targetPx;
    cv.height = targetPx;
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, stage, stage);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, stage, stage);
  const drawW = _cropImg.width * _cropBaseScale * _cropScale;
  const drawH = _cropImg.height * _cropBaseScale * _cropScale;
  const dx = (stage - drawW) / 2 + _cropX;
  const dy = (stage - drawH) / 2 + _cropY;
  ctx.drawImage(_cropImg, dx, dy, drawW, drawH);
  if ($('avZoomRange')) $('avZoomRange').value = _cropScale.toFixed(2);
  if ($('avZoomVal')) $('avZoomVal').textContent = _cropScale.toFixed(1) + '×';
}
function openAvatarCropper(dataUrl, onDone) {
  const m = $('avatarCropModal');
  if (!m) { if (onDone) onDone(dataUrl); return; }
  _cropDoneCb = onDone;
  const img = new Image();
  img.onload = () => {
    _cropImg = img;
    const minSide = Math.min(img.width || 1, img.height || 1);
    _cropBaseScale = 240 / minSide;
    _cropScale = 1;
    _cropX = 0;
    _cropY = 0;
    m.style.display = 'flex';
    drawCropStage();
  };
  img.onerror = () => { showToast('图片加载失败'); };
  img.src = dataUrl;
}
(function initAvatarCropperEvents() {
  const stage = $('avCropStage');
  const m = $('avatarCropModal');
  if (m) {
    m.addEventListener('touchstart', ev => ev.stopPropagation(), { passive: true });
    m.addEventListener('touchmove', ev => ev.stopPropagation(), { passive: true });
  }
  if ($('avZoomRange')) {
    $('avZoomRange').addEventListener('input', () => {
      _cropScale = Math.max(1, Math.min(3, parseFloat($('avZoomRange').value) || 1));
      drawCropStage();
    });
  }
  if ($('avCropResetBtn')) {
    $('avCropResetBtn').addEventListener('click', () => {
      _cropScale = 1; _cropX = 0; _cropY = 0;
      drawCropStage();
    });
  }
  if ($('avCropCancelBtn')) {
    $('avCropCancelBtn').addEventListener('click', () => {
      if ($('avatarCropModal')) $('avatarCropModal').style.display = 'none';
      _cropDoneCb = null;
    });
  }
  if ($('avCropOkBtn')) {
    $('avCropOkBtn').addEventListener('click', () => {
      if (!_cropImg) return;
      // 按原图实际像素分辨率输出剪裁区域（最高 1024×1024 高清原图画质，绝不强压糊图）
      const nativeSide = Math.round(240 / (_cropBaseScale * _cropScale));
      const outSz = Math.min(1024, Math.max(256, nativeSide));
      const ratio = outSz / 240;
      const outCv = document.createElement('canvas');
      outCv.width = outSz; outCv.height = outSz;
      const ctx = outCv.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const drawW = _cropImg.width * _cropBaseScale * _cropScale * ratio;
      const drawH = _cropImg.height * _cropBaseScale * _cropScale * ratio;
      const dx = (outSz - drawW) / 2 + _cropX * ratio;
      const dy = (outSz - drawH) / 2 + _cropY * ratio;
      ctx.drawImage(_cropImg, dx, dy, drawW, drawH);
      const url = outCv.toDataURL('image/jpeg', 0.95);
      if ($('avatarCropModal')) $('avatarCropModal').style.display = 'none';
      const cb = _cropDoneCb; _cropDoneCb = null;
      if (cb) cb(url);
    });
  }
  if (stage) {
    let dragging = false, lastX = 0, lastY = 0, pinchDist = 0, pinchStartScale = 1;
    const dist2 = (t1, t2) => Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
    stage.addEventListener('touchstart', ev => {
      ev.stopPropagation();
      if (ev.touches.length === 1) {
        dragging = true; pinchDist = 0;
        lastX = ev.touches[0].clientX; lastY = ev.touches[0].clientY;
      } else if (ev.touches.length >= 2) {
        dragging = false;
        pinchDist = dist2(ev.touches[0], ev.touches[1]);
        pinchStartScale = _cropScale;
      }
    }, { passive: true });
    stage.addEventListener('touchmove', ev => {
      ev.stopPropagation();
      if (ev.preventDefault) ev.preventDefault();
      if (ev.touches.length === 1 && dragging) {
        const nx = ev.touches[0].clientX, ny = ev.touches[0].clientY;
        _cropX += (nx - lastX);
        _cropY += (ny - lastY);
        lastX = nx; lastY = ny;
        drawCropStage();
      } else if (ev.touches.length >= 2 && pinchDist > 0) {
        const nd = dist2(ev.touches[0], ev.touches[1]);
        _cropScale = Math.max(1, Math.min(3, pinchStartScale * (nd / pinchDist)));
        drawCropStage();
      }
    }, { passive: false });
    stage.addEventListener('touchend', () => { dragging = false; pinchDist = 0; }, { passive: true });
  }
})();


// ========== v1.6.1：酒馆同款「书 -> 多条目」世界书引擎 + @D 指定深度 + 触发概率 ==========
function mapTavernPosition(rawPos) {
  if (rawPos === 0 || rawPos === 'before_char') return 'before_char';
  if (rawPos === 1 || rawPos === 'after_char') return 'after_char';
  if (rawPos === 4 || rawPos === 'at_depth') return 'at_depth';
  if (rawPos === 'after_sys') return 'after_sys';
  return 'after_char';
}
function parseTavernEntries(rawList) {
  const out = [];
  if (!Array.isArray(rawList)) return out;
  rawList.forEach((en, idx) => {
    if (!en || typeof en !== 'object') return;
    const c = String(en.content || '').trim();
    if (!c) return;
    const ks = Array.isArray(en.keys) ? en.keys : (Array.isArray(en.key) ? en.key : []);
    const sks = Array.isArray(en.secondary_keys) ? en.secondary_keys : (Array.isArray(en.keysecondary) ? en.keysecondary : []);
    const isEnabled = (en.disable === true || en.enabled === false) ? false : true;
    const isConst = en.constant === true || (en.constant === undefined && !ks.length);
    const title = String(en.comment || en.name || (ks.length ? ks.slice(0, 2).join(' / ') : ('条目 ' + (idx + 1)))).trim();
    const pos = mapTavernPosition(en.position);
    const insDepth = Number(en.depth !== undefined ? en.depth : (en.extensions && en.extensions.depth !== undefined ? en.extensions.depth : 4));
    const sDepth = Number(en.scanDepth !== undefined ? en.scanDepth : (en.extensions && en.extensions.scan_depth !== undefined ? en.extensions.scan_depth : 4));
    const ord = Number(en.insertion_order !== undefined ? en.insertion_order : (en.order !== undefined ? en.order : 100));
    const prob = Number(en.probability !== undefined ? en.probability : (en.extensions && en.extensions.probability !== undefined ? en.extensions.probability : 100));
    out.push({
      id: 'e_' + Date.now() + '_' + (idx + 1),
      title: title,
      enabled: isEnabled,
      alwaysOn: isConst,
      keywords: ks.filter(Boolean).join(', '),
      secondaryKeywords: sks.filter(Boolean).join(', '),
      position: pos,
      insertDepth: isNaN(insDepth) ? 4 : Math.max(0, Math.min(20, insDepth)),
      scanDepth: isNaN(sDepth) ? 4 : Math.max(1, Math.min(20, sDepth)),
      order: isNaN(ord) ? 100 : ord,
      probability: isNaN(prob) ? 100 : Math.max(0, Math.min(100, prob)),
      content: c
    });
  });
  return out;
}

let curOpenWbId = '';
let editingEntryIdx = -1; // -1 = new entry inside curOpenWbId
let wbNewBookMode = 'create'; // 'create' | 'rename'

function getWbEntries(w) {
  if (!w) return [];
  if (Array.isArray(w.entries)) return w.entries;
  if (w.content) return [{ id: 'legacy_1', title: w.name || '默认条目', enabled: w.enabled !== false, alwaysOn: w.alwaysOn !== false, keywords: w.keywords || '', secondaryKeywords: w.secondaryKeywords || '', position: w.position || 'after_char', insertDepth: 4, scanDepth: w.scanDepth || 4, order: w.order || 100, probability: 100, content: w.content }];
  return [];
}

function posLabelOf(en) {
  const p = en.position || 'after_char';
  if (p === 'before_char') return '角色前';
  if (p === 'after_sys') return '系统后';
  if (p === 'at_depth') return '@D' + (en.insertDepth !== undefined ? en.insertDepth : 4);
  return '角色后';
}

// 覆盖 renderWorldbookList：显示条目数，点击进入多条目管理页
renderWorldbookList = function() {
  const box = $('wbList'); if (!box) return;
  box.innerHTML = '';
  if (!worldbooks.length) {
    box.innerHTML = '<div class="rc-empty-card">暂无世界书，点击右上角「新建」或「导入」添加设定集。</div>';
    return;
  }
  worldbooks.forEach(w => {
    const row = document.createElement('div');
    row.className = 'rc-item-card clickable';
    const boundAg = w.boundAgentId ? agents.find(a => a.id === w.boundAgentId) : null;
    const srcLabel = (w.source === 'tavern' || w.boundAgentId)
      ? ('绑定角色：' + (boundAg ? boundAg.name : (w.boundAgentName || '原卡已删')))
      : (w.source === 'json' ? '导入 JSON' : '自建世界书');
    const entries = getWbEntries(w);
    const onCnt = entries.filter(e => e && e.enabled !== false).length;
    const firstPreview = entries.length ? (entries[0].title || brief(entries[0].content || '', 60)) : '暂无条目，点击进入添加';
    row.innerHTML =
      '<div class="rc-card-top">' +
        '<div class="rc-ico-box"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></div>' +
        '<div class="rc-card-info">' +
          '<div class="rc-card-name">' + escHtml(w.name) + '</div>' +
          '<div class="rc-card-desc">' + escHtml(firstPreview) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="rc-badges">' +
        '<span class="rc-badge accent">' + entries.length + ' 条目 · 已启用 ' + onCnt + '</span>' +
        '<span class="rc-badge">' + escHtml(srcLabel) + '</span>' +
      '</div>';
    row.addEventListener('click', () => openWbEntriesPage(w.id));
    const foot = document.createElement('div');
    foot.className = 'rc-card-foot';
    const bMgr = document.createElement('button'); bMgr.className = 'pill-act primary'; bMgr.textContent = '管理条目';
    bMgr.addEventListener('click', ev => { ev.stopPropagation(); openWbEntriesPage(w.id); });
    const bDel = document.createElement('button'); bDel.className = 'pill-act danger'; bDel.textContent = '删除';
    bDel.addEventListener('click', async ev => {
      ev.stopPropagation();
      if (!(await askConfirm('确定删除世界书「' + w.name + '」及其全部 ' + entries.length + ' 条条目吗？', '删除', '取消'))) return;
      await fetch(API + '/worldbooks/' + encodeURIComponent(w.id), { method: 'DELETE' });
      loadRoleResources();
    });
    foot.appendChild(bMgr); foot.appendChild(bDel);
    row.appendChild(foot);
    box.appendChild(row);
  });
  if (curOpenWbId && $('wbEntriesPage') && $('wbEntriesPage').style.display === 'flex') {
    renderWbEntriesPage();
  }
};

function openWbEntriesPage(wbId) {
  curOpenWbId = wbId;
  renderWbEntriesPage();
  slideOpen($('wbEntriesPage'));
  if ($('wbEntriesBody')) $('wbEntriesBody').scrollTop = 0;
}

function renderWbEntriesPage() {
  const w = worldbooks.find(x => x.id === curOpenWbId);
  if (!w) { slideClose($('wbEntriesPage')); return; }
  const entries = getWbEntries(w);
  if ($('wbeTitle')) $('wbeTitle').textContent = w.name || '世界书';
  if ($('wbeMetaTitle')) $('wbeMetaTitle').textContent = w.name || '世界书';
  const boundAg = w.boundAgentId ? agents.find(a => a.id === w.boundAgentId) : null;
  const srcLabel = (w.source === 'tavern' || w.boundAgentId)
    ? ('角色卡附带：' + (boundAg ? boundAg.name : (w.boundAgentName || '原卡已删')))
    : (w.source === 'json' ? '导入 JSON' : '用户创建');
  if ($('wbeMetaSub')) $('wbeMetaSub').innerHTML = escHtml(srcLabel) + ' · 共 ' + entries.length + ' 条条目 · <span class="wbe-dot const" style="display:inline-block;vertical-align:middle;margin:0 3px 2px"></span>常驻 <span class="wbe-dot kw" style="display:inline-block;vertical-align:middle;margin:0 3px 2px 6px"></span>关键词';
  const listEl = $('wbeList');
  if (!listEl) return;
  listEl.innerHTML = '';
  if (!entries.length) {
    listEl.innerHTML = '<div class="tip" style="text-align:center;margin-top:20px">这本世界书还没有条目，点击右上角「＋ 新建条目」添加。</div>';
    return;
  }
  entries.forEach((en, idx) => {
    const card = document.createElement('div');
    card.className = 'wbe-card' + (en.enabled === false ? ' disabled' : '');
    const isConst = en.alwaysOn !== false;
    const prob = en.probability !== undefined ? Number(en.probability) : 100;
    let badgesHtml = '<span class="wbe-badge">' + (isConst ? '常驻' : '关键词') + '</span>' +
      '<span class="wbe-badge">' + escHtml(posLabelOf(en)) + '</span>' +
      '<span class="wbe-badge">顺序 ' + (en.order !== undefined ? en.order : 100) + '</span>';
    if (prob < 100) badgesHtml += '<span class="wbe-badge">概率 ' + prob + '%</span>';
    if (!isConst && en.keywords) badgesHtml += '<span class="wbe-badge">' + escHtml(brief(en.keywords, 18)) + '</span>';
    card.innerHTML =
      '<div class="wbe-hd">' +
        '<div class="wbe-title-wrap"><span class="wbe-dot ' + (isConst ? 'const' : 'kw') + '"></span><span class="wbe-title">' + escHtml(en.title || ('条目 ' + (idx + 1))) + '</span></div>' +
        '<div class="switch' + (en.enabled !== false ? ' on' : '') + '" data-en-sw="' + idx + '" role="switch"></div>' +
      '</div>' +
      '<div class="wbe-badges">' + badgesHtml + '</div>' +
      '<div class="wbe-preview">' + escHtml(en.content || '') + '</div>' +
      '<div class="wbe-foot">' +
        '<button type="button" class="pill-act" data-en-ed="' + idx + '">编辑</button>' +
        '<button type="button" class="pill-act danger" data-en-del="' + idx + '">删除</button>' +
      '</div>';
    card.querySelector('[data-en-sw]').addEventListener('click', async ev => {
      ev.stopPropagation();
      entries[idx].enabled = entries[idx].enabled === false ? true : false;
      await saveCurrentWbEntries(w, entries);
    });
    card.querySelector('[data-en-ed]').addEventListener('click', () => openWbEntryModal(idx));
    card.querySelector('[data-en-del]').addEventListener('click', async () => {
      if (!(await askConfirm('确定删除条目「' + (en.title || ('条目 ' + (idx + 1))) + '」吗？', '删除', '取消'))) return;
      entries.splice(idx, 1);
      await saveCurrentWbEntries(w, entries);
    });
    listEl.appendChild(card);
  });
}

async function saveCurrentWbEntries(w, entries) {
  w.entries = entries;
  renderWbEntriesPage();
  try {
    await fetch(API + '/worldbooks/' + encodeURIComponent(w.id), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries })
    });
    loadRoleResources();
  } catch (e) {}
}

function openWbEntryModal(idx) {
  const w = worldbooks.find(x => x.id === curOpenWbId); if (!w) return;
  const entries = getWbEntries(w);
  editingEntryIdx = idx;
  const en = idx >= 0 ? entries[idx] : null;
  if ($('wbModalTitle')) $('wbModalTitle').textContent = en ? '编辑条目' : '新建条目';
  $('wbName').value = en ? (en.title || '') : '';
  $('wbKeywords').value = en ? (en.keywords || '') : '';
  if ($('wbSecKeywords')) $('wbSecKeywords').value = en ? (en.secondaryKeywords || '') : '';
  const pos = en ? (en.position || 'after_char') : 'after_char';
  if ($('wbPosition')) $('wbPosition').value = pos;
  syncSegPick('wbPosition');
  if ($('wbInsertDepthRow')) $('wbInsertDepthRow').style.display = pos === 'at_depth' ? 'flex' : 'none';
  if ($('wbInsertDepth')) $('wbInsertDepth').value = String(en && en.insertDepth !== undefined ? en.insertDepth : 4);
  if ($('wbScanDepth')) $('wbScanDepth').value = String(en && en.scanDepth !== undefined ? en.scanDepth : 4);
  if ($('wbOrder')) $('wbOrder').value = String(en && en.order !== undefined ? en.order : 100);
  if ($('wbProb')) $('wbProb').value = String(en && en.probability !== undefined ? en.probability : 100);
  $('wbContent').value = en ? (en.content || '') : '';
  wbAlwaysOn = en ? (en.alwaysOn !== false) : true;
  if ($('wbAlwaysSwitch')) $('wbAlwaysSwitch').className = 'switch' + (wbAlwaysOn ? ' on' : '');
  $('wbModal').style.display = 'flex';
  const _wmb = $('wbModal').querySelector('.modal-box');
  if (_wmb) _wmb.scrollTop = 0;
}

// 绑定世界书管理页与新建/改名世界书按钮（克隆替换旧监听避免冲突）
if ($('wbeBackBtn')) $('wbeBackBtn').addEventListener('click', () => slideClose($('wbEntriesPage')));
if ($('wbeAddBtn')) $('wbeAddBtn').addEventListener('click', () => openWbEntryModal(-1));
if ($('wbeRenameBtn')) $('wbeRenameBtn').addEventListener('click', () => {
  const w = worldbooks.find(x => x.id === curOpenWbId); if (!w) return;
  wbNewBookMode = 'rename';
  if ($('wbNewBookTitle')) $('wbNewBookTitle').textContent = '修改世界书名称';
  if ($('wbNewBookName')) $('wbNewBookName').value = w.name || '';
  if ($('wbNewBookModal')) $('wbNewBookModal').style.display = 'flex';
});
if ($('wbAddToggleBtn')) {
  const nb = $('wbAddToggleBtn').cloneNode(true);
  $('wbAddToggleBtn').parentNode.replaceChild(nb, $('wbAddToggleBtn'));
  nb.addEventListener('click', () => {
    wbNewBookMode = 'create';
    if ($('wbNewBookTitle')) $('wbNewBookTitle').textContent = '新建世界书';
    if ($('wbNewBookName')) $('wbNewBookName').value = '';
    if ($('wbNewBookModal')) $('wbNewBookModal').style.display = 'flex';
  });
}
if ($('wbNewBookCancel')) $('wbNewBookCancel').addEventListener('click', () => { $('wbNewBookModal').style.display = 'none'; });
if ($('wbNewBookModal')) {
  $('wbNewBookModal').addEventListener('touchstart', ev => ev.stopPropagation(), { passive: true });
  $('wbNewBookModal').addEventListener('touchmove', ev => ev.stopPropagation(), { passive: true });
  $('wbNewBookModal').addEventListener('click', ev => { if (ev.target === $('wbNewBookModal')) $('wbNewBookModal').style.display = 'none'; });
}
if ($('wbNewBookSave')) $('wbNewBookSave').addEventListener('click', async () => {
  const nm = ($('wbNewBookName').value || '').trim();
  if (!nm) { showToast('请输入世界书名称'); return; }
  if (wbNewBookMode === 'rename' && curOpenWbId) {
    const r = await fetch(API + '/worldbooks/' + encodeURIComponent(curOpenWbId), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nm })
    });
    if (r.ok) { $('wbNewBookModal').style.display = 'none'; await loadRoleResources(); renderWbEntriesPage(); }
  } else {
    const r = await fetch(API + '/worldbooks', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nm, entries: [], source: 'manual' })
    });
    const d = await r.json();
    if (r.ok && d.worldbook) {
      $('wbNewBookModal').style.display = 'none';
      await loadRoleResources();
      openWbEntriesPage(d.worldbook.id);
    }
  }
});

// 替换 #wbSaveBtn 保存条目到当前世界书
if ($('wbSaveBtn')) {
  const sb = $('wbSaveBtn').cloneNode(true);
  $('wbSaveBtn').parentNode.replaceChild(sb, $('wbSaveBtn'));
  sb.addEventListener('click', async () => {
    const w = worldbooks.find(x => x.id === curOpenWbId); if (!w) return;
    const content = ($('wbContent').value || '').trim();
    const title = ($('wbName').value || '').trim();
    if (!title && !content) { showToast('请填写标题或内容'); return; }
    const entries = getWbEntries(w).slice();
    const probRaw = Number($('wbProb') ? $('wbProb').value : 100);
    const insRaw = Number($('wbInsertDepth') ? $('wbInsertDepth').value : 4);
    const item = {
      id: (editingEntryIdx >= 0 && entries[editingEntryIdx] && entries[editingEntryIdx].id) ? entries[editingEntryIdx].id : ('e_' + Date.now()),
      title: title || ('条目 ' + (entries.length + 1)),
      enabled: editingEntryIdx >= 0 && entries[editingEntryIdx] ? (entries[editingEntryIdx].enabled !== false) : true,
      alwaysOn: wbAlwaysOn,
      keywords: ($('wbKeywords').value || '').trim(),
      secondaryKeywords: ($('wbSecKeywords') ? $('wbSecKeywords').value.trim() : ''),
      position: $('wbPosition') ? $('wbPosition').value : 'after_char',
      insertDepth: isNaN(insRaw) ? 4 : Math.max(0, Math.min(20, insRaw)),
      scanDepth: Math.max(1, Math.min(20, Number($('wbScanDepth') ? $('wbScanDepth').value : 4) || 4)),
      order: Number($('wbOrder') ? $('wbOrder').value : 100) || 100,
      probability: isNaN(probRaw) ? 100 : Math.max(0, Math.min(100, probRaw)),
      content: content
    };
    if (editingEntryIdx >= 0 && editingEntryIdx < entries.length) entries[editingEntryIdx] = item;
    else entries.push(item);
    $('wbModal').style.display = 'none';
    await saveCurrentWbEntries(w, entries);
  });
}


// ========== v1.6.2：三套旗舰聊天排版风格（极简流 / 柔雾卡 / 剧本风） ==========
let currentChatStyle = 'minimal';
function applyChatStyle(style, save) {
  const valid = (style === 'bubble' || style === 'story') ? style : 'minimal';
  currentChatStyle = valid;
  if (document.body) document.body.setAttribute('data-chat-style', valid);
  [['csMinimal', 'minimal'], ['csBubble', 'bubble'], ['csStory', 'story']].forEach(([id, key]) => {
    if ($(id)) $(id).className = (key === valid) ? 'on' : '';
  });
  if (save) {
    fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chatStyle: valid }) }).catch(() => {});
  }
}
if ($('csMinimal')) $('csMinimal').addEventListener('click', () => applyChatStyle('minimal', true));
if ($('csBubble')) $('csBubble').addEventListener('click', () => applyChatStyle('bubble', true));
if ($('csStory')) $('csStory').addEventListener('click', () => applyChatStyle('story', true));
fetch(API + '/prefs').then(r => r.ok ? r.json() : null).then(d => {
  if (d && d.chatStyle) applyChatStyle(d.chatStyle, false);
  else applyChatStyle('minimal', false);
}).catch(() => applyChatStyle('minimal', false));


// ========== v1.6.3：底部抽屉统一暗幕与顶栏模型胶囊快捷切换 ==========
function syncSheetScrim() {
  const sc = $('sheetScrim');
  if (!sc) return;
  const cm = $('chatMoreMenu');
  const anyOpen = (channelPicker && (channelPicker.style.display === 'flex' || channelPicker.style.display === 'block')) ||
    (cm && cm.classList.contains('open'));
  sc.classList.toggle('show', !!anyOpen);
}
if ($('sheetScrim')) {
  $('sheetScrim').addEventListener('click', () => {
    closeChannelPicker();
    closePlusMenu();
    closeChatMore();
    syncSheetScrim();
  });
}
const _msBtn = $('modelSubWrap') || $('modelSub');
if (_msBtn) {
  _msBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    haptic(8);
    if (channelPicker && (channelPicker.style.display === 'flex' || channelPicker.style.display === 'block')) closeChannelPicker();
    else { closePlusMenu(); closeChatMore(); openChannelPicker(); }
  });
}
