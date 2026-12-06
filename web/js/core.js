const $ = (id) => document.getElementById(id);
const chatEl = $('chat');
const inputEl = $('input');
const sendBtn = $('send');
const statusEl = $('status');
const sidebarEl = $('sidebar');
const agentListEl = $('agentList');
const newAgentBtn = $('newAgentBtn');
const toggleBtn = $('toggleBtn');
const emptyEl = $('empty');
const chatPanelEl = $('chatPanel');
const agentNameEl = $('agentName');
const agentSettingEl = $('agentSetting');
const editAgentBtn = $('editAgentBtn');
const delAgentBtn = $('delAgentBtn');
const clearChatBtn = $('clearChatBtn');
const modalEl = $('modal');
const modalTitleEl = $('modalTitle');
const fNameEl = $('fName');
const fSettingEl = $('fSetting');
const fOkEl = $('fOk');
const fCancelEl = $('fCancel');
const modelSubEl = $('modelSub');
const settingsBtnEl = $('settingsBtn');
const settingsPageEl = $('settingsPage');
const settingsBackBtn = $('settingsBackBtn');
const channelTrigger = $('channelTrigger');
const channelPicker = $('channelPicker');
const channelListEl = $('channelList');
const skillBtnEl = $('skillBtn');
const skillsPageEl = $('skillsPage');
const skillsBackBtn = $('skillsBackBtn');
const skillListEl = $('skillList');

let agents = [];
let currentId = null;
let busy = false;
let isModelOutputting = false;
let activeStreamPartial = '', activeStreamThink = '', activeStreamBubble = null;
const STOP_ICON_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="4.5" y="4.5" width="15" height="15" rx="3"/></svg>';
function updateForceSendVisibility() {
  const b = $('forceSendBtn');
  if (!b) return;
  const hasTxt = inputEl && inputEl.value.trim().length > 0;
  b.style.display = (busy && hasTxt) ? 'inline-flex' : 'none';
}
let editingId = null;
let channels = [];
let selectedChannelId = 'builtin';
let selectedModel = '';
let editingChannelId = null;
let currentTheme = 'light';
// ---------- v1.1.30 #1：主题色（accent）预设 ----------
// 每色备 light/dark 两套；用户背景 --user 与光晕 --accent-glow 一并跟随，深色用更深的同色系避免刺眼。
const ACCENT_PRESETS = [
  { id: 'red',     name: '正红',   light: '#dc2626', dark: '#b91c1c' },
  { id: 'coral',   name: '珊瑚',   light: '#fb7185', dark: '#f43f5e' },
  { id: 'orange',  name: '暖橙',   light: '#f97316', dark: '#ea580c' },
  { id: 'yellow',  name: '琥珀黄', light: '#eab308', dark: '#ca8a04' },
  { id: 'acid',    name: '酸橙',   light: '#84cc16', dark: '#65a30d' },
  { id: 'green',   name: '翠绿',   light: '#22c55e', dark: '#16a34a' },
  { id: 'mint',    name: '薄荷绿', light: '#10b981', dark: '#059669' },
  { id: 'teal',    name: '松石青', light: '#14b8a6', dark: '#0d9488' },
  { id: 'azure',   name: '天蓝',   light: '#38bdf8', dark: '#0ea5e9' },
  { id: 'blue',    name: '晴空蓝', light: '#3b82f6', dark: '#2563eb' },
  { id: 'indigo',  name: '鸢尾靛', light: '#6366f1', dark: '#4f46e5' },
  { id: 'purple',  name: '丁香紫', light: '#a855f7', dark: '#9333ea' },
];
let currentAccent = 'blue';
function accentPreset(id) {
  for (let i = 0; i < ACCENT_PRESETS.length; i++) if (ACCENT_PRESETS[i].id === id) return ACCENT_PRESETS[i];
  const _b = ACCENT_PRESETS.filter(p => p.id === 'blue')[0]; return _b || ACCENT_PRESETS[0];   // v1.1.42 #4：色板重排后未知/空仍回退默认蓝
}
function hexToRgba(hex, a) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16), g = parseInt(h.substring(2, 4), 16), b = parseInt(h.substring(4, 6), 16);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
}
// 填充背景够亮时用黑字，保证任何主题色（含柠檬黄/薄荷绿）上的文字可读。阈值与原生状态栏图标一致=150。
function onColorFor(hex) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16), g = parseInt(h.substring(2, 4), 16), b = parseInt(h.substring(4, 6), 16);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum < 150 ? '#ffffff' : '#111418';
}
function mixHex(hex1, hex2, w) {
  const h1 = hex1.replace('#', ''), h2 = hex2.replace('#', '');
  const r1 = parseInt(h1.substring(0, 2), 16), g1 = parseInt(h1.substring(2, 4), 16), b1 = parseInt(h1.substring(4, 6), 16);
  const r2 = parseInt(h2.substring(0, 2), 16), g2 = parseInt(h2.substring(2, 4), 16), b2 = parseInt(h2.substring(4, 6), 16);
  const r = Math.round(r1 * (1 - w) + r2 * w), g = Math.round(g1 * (1 - w) + g2 * w), b = Math.round(b1 * (1 - w) + b2 * w);
  const toH = n => ('0' + Math.max(0, Math.min(255, n)).toString(16)).slice(-2);
  return '#' + toH(r) + toH(g) + toH(b);
}
function applyAccent(id) {
  const p = accentPreset(id);
  const dark = currentTheme === 'dark';
  const color = dark ? p.dark : p.light;
  const glow = hexToRgba(color, dark ? 0.28 : 0.16);
  const st = document.body.style;
  st.setProperty('--accent', color);
  st.setProperty('--accent-glow', glow);
  st.setProperty('--accent-soft', hexToRgba(color, dark ? 0.14 : 0.08));
  st.setProperty('--accent-soft2', hexToRgba(color, dark ? 0.22 : 0.14));
  st.setProperty('--accent-border', hexToRgba(color, dark ? 0.34 : 0.24));
  // v1.6.3 旗舰 2.0：通透一体浅/深画布顶栏（状态栏、顶栏、画布无缝衔接，主题色仅作高雅点睛）
  const accentDeep = mixHex(color, '#0f172a', dark ? 0.24 : 0.16);
  const bgTop      = dark ? mixHex('#0b0e15', color, 0.032) : mixHex('#f7f8fb', color, 0.02);
  const bgBot      = dark ? mixHex('#0f131d', color, 0.045) : mixHex('#f0f2f7', color, 0.03);
  const headerTop  = bgTop;
  const surface    = dark ? mixHex('#161b26', color, 0.035) : '#ffffff';
  st.setProperty('--accent-deep', accentDeep);
  st.setProperty('--header-bg', headerTop);
  st.setProperty('--subbar-dark', surface);
  const hdrEl = document.querySelector('header');
  if (hdrEl) { hdrEl.style.background = headerTop; void hdrEl.offsetHeight; }
  if (window.AppBridge && window.AppBridge.setBars) {
    const _t = currentTheme, _c = headerTop;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (window.AppBridge && window.AppBridge.setBars) window.AppBridge.setBars(_t, _c);
    }));
  }
  st.setProperty('--surface', surface);
  st.setProperty('--panel', surface);
  st.setProperty('--subbar-bg', bgTop);
  st.setProperty('--bg', bgTop);
  st.setProperty('--bg-top', bgTop);
  st.setProperty('--bg-bot', bgBot);
  const fill = color;
  st.setProperty('--accent-fill', fill);
  st.setProperty('--user-fill', dark ? mixHex('#1a2438', color, 0.45) : color);
  const fillFg = (!dark && p.id === 'lemon') ? '#1e293b' : '#ffffff';
  st.setProperty('--on-fill', fillFg);
  st.setProperty('--on-fill-soft', fillFg === '#ffffff' ? 'rgba(255,255,255,.84)' : 'rgba(15,23,42,.68)');
  st.setProperty('--header-fg', dark ? '#f1f5f9' : '#181e29');
  st.setProperty('--header-fg-soft', dark ? '#94a3b8' : '#64748b');
  st.setProperty('--header-btn-bg', dark ? 'rgba(255,255,255,.07)' : 'rgba(15,23,42,.05)');
  st.setProperty('--header-btn-bd', dark ? 'rgba(255,255,255,.09)' : 'rgba(15,23,42,.07)');
  st.setProperty('--fill-border', 'transparent');
  st.setProperty('--user-text', fillFg);
  st.setProperty('--status-ok', dark ? '#4ade80' : '#16a34a');

}
function renderAccentChoices() {
  const box = $('accentChoices'); if (!box) return;
  box.innerHTML = '';
  for (let i = 0; i < ACCENT_PRESETS.length; i++) {
    const p = ACCENT_PRESETS[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'accent-dot' + (accentPreset(currentAccent).id === p.id ? ' on' : '');
    b.title = p.name;
    b.style.background = currentTheme === 'dark' ? p.dark : p.light;
    b.addEventListener('click', () => chooseAccent(p.id));
    box.appendChild(b);
  }
}
async function chooseAccent(id) {
  currentAccent = accentPreset(id).id;
  applyAccent(currentAccent);
  renderAccentChoices();
  try {
    await fetch(API + '/prefs', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accentColor: currentAccent })
    });
    $('themeHint').textContent = '主题色已设为「' + accentPreset(currentAccent).name + '」';
  } catch (e) { $('themeHint').textContent = '主题色已临时切换，保存失败：' + e.message; }
}
let skills = [];
let editingSkillId = null;
let candidateModels = [];
let pendingImages = [];   // {name, data} 图片视觉载荷
let pendingFiles = [];    // {name, text} 文件文本载荷
let providers = [];       // 需求⑫1：提供商列表
let toolItems = [];       // 需求③：工具列表
let plugins = [];         // #18 插件列表（当前为空，但入口与技能/工具一致）
let pickerModels = [];    // 需求⑥：浮层里的全量模型
let pickerSelected = [];  // 需求⑥：浮层勾选状态
let streamMode = true;    // #8 个性化开关默认全开
let agentLoopMode = true; // 需求⑫ 工具自动执行
let expandedAgentId = ''; // 需求⑦ 侧栏展开的智能体
let currentSessionId = '';// 需求⑦ 当前会话
let typingTimer = null;   // 思考计时器（始终内置开启）
let showThinkMode = false; // v1.1.15 #4：显示思考过程功能已删除，恒不渲染思考块
let showToolMode = false;  // v1.1.15 #4：显示工具调用，默认关
let timingMode = true;
let showTokenMode = false;    // #8 模型回复时间标注（默认开）
let reasoningEffort = 'high';   // #16 思考等级
let reasoningParamMode = false; // v1.1.15 #5：思考等级传参开关，默认关（关时不传参数、5 档不可点）
let userProfileOn = true;       // #17 用户设定常驻开关
let pendingAbort = null;  // 当前请求的 AbortController，点「取消」中断
let msgIndex = 0;         // 单条消息删除用的稳定序号
let longPressTimer = null;// #10 长按计时
let msgMenuIdx = -1;      // #10 当前长按的消息下标
let msgMenuBubble = null; // #10 当前长按的气泡
const EFFORT_LEVELS = [
  { v: 'low', t: '低' }, { v: 'medium', t: '中' }, { v: 'high', t: '高' },
  { v: 'xhigh', t: '极高' }, { v: 'max', t: '最高' }
];

const API = (location.protocol === 'http:' ? '' : 'http://127.0.0.1:8000');

function setStatus(text, cls) {
  if (!statusEl) return;
  statusEl.textContent = '';
  statusEl.title = text || '';
  statusEl.className = 'status-dot' + (cls ? ' ' + cls : '');
}
// v1.1.42 #1：统一对话框组件——取代所有系统 confirm/alert/原生退出框。
// 显示时压暗系统状态栏(方案C,经原生桥接 setStatusbarDim)、隐藏还原。alert=单"我知道了"，confirm=取消/确定(确定=主题色)→Promise<boolean>。
let _dialogResolve = null;
// v1.1.43 #3：会话删除"确认"态的全局登记；点任意空白即取消并复位回"删除"。
let sdelDisarm = null;
document.addEventListener('click', () => { if (sdelDisarm) { try { sdelDisarm(); } catch (e) { sdelDisarm = null; } } });
function _dialogDim(on) {
  try { if (window.AppBridge && window.AppBridge.setStatusbarDim) window.AppBridge.setStatusbarDim(!!on); } catch (e) {}
}
function _dialogShow(opts) {
  const m = $('notifyModal'), msg = $('notifyMsg'), ok = $('notifyOk'), cancel = $('notifyCancel');
  if (!m || !msg) return;
  msg.textContent = opts.msg || '';
  if (ok) ok.textContent = opts.okText || '确定';
  if (cancel) { cancel.textContent = opts.cancelText || '取消'; cancel.style.display = opts.hasCancel ? '' : 'none'; }
  m.style.display = 'flex';
  _dialogDim(true);
}
function notify(text) { _dialogResolve = null; _dialogShow({ msg: text, okText: '我知道了', hasCancel: false }); }
function askConfirm(message, okText, cancelText) {   // Promise<boolean>
  return new Promise((resolve) => {
    _dialogResolve = resolve;
    _dialogShow({ msg: message, okText: okText || '确定', cancelText: cancelText, hasCancel: true });
  });
}
function closeNotify(confirmed) {
  const m = $('notifyModal'); if (m) m.style.display = 'none';
  _dialogDim(false);
  if (_dialogResolve) { const r = _dialogResolve; _dialogResolve = null; r(confirmed === true); }
}
// v1.1.41 #3：覆盖页统一平移进/出。进入即时显示并播 slideInR；退出播 slideOutR，
// 动画结束(SLIDE_MS)后才真正 display:none，确保"滑出"可见。close 幂等，可被返回键/手势安全复用。
const SLIDE_MS = 230;
function slideOpen(el) {
  if (!el) return;
  el.style.transition = '';
  el.style.transform = '';
  if (el.classList) { el.classList.remove('slide-out'); el.classList.add('slide-r'); }
  el.style.display = 'flex';
}
function slideClose(el) {
  if (!el) return;
  if (!el.style) { return; }
  if (el.classList) { el.classList.remove('slide-r'); el.classList.remove('slide-out'); }
  const W = (document.documentElement && document.documentElement.clientWidth) || window.innerWidth || 360;
  el.style.transition = 'transform .22s cubic-bezier(.22, 1, .36, 1)';
  el.style.transform = 'translate3d(' + W + 'px, 0, 0)';
  setTimeout(function () {
    el.style.display = 'none';
    el.style.transition = '';
    el.style.transform = '';
  }, SLIDE_MS);
}
let autoFollowBottom = true;
let _userTouchingChat = false;
let _manualFreezeAt = 0;
let _touchStartY = 0;
let _touchDraggedToBottom = false;
function scrollBottom(force) {
  if (!chatEl) return;
  if (!force && !autoFollowBottom) return;
  chatEl.scrollTop = chatEl.scrollHeight;
}
if (chatEl) {
  const _freezeFollow = () => { autoFollowBottom = false; _manualFreezeAt = Date.now(); };
  chatEl.addEventListener('touchstart', (ev) => {
    _userTouchingChat = true;
    _touchDraggedToBottom = false;
    _touchStartY = (ev.touches && ev.touches[0]) ? ev.touches[0].clientY : 0;
    _freezeFollow();
  }, { passive: true });
  chatEl.addEventListener('touchmove', (ev) => {
    if (!ev.touches || !ev.touches[0]) return;
    const dy = ev.touches[0].clientY - _touchStartY;
    if (dy < -12) _touchDraggedToBottom = true;
    else if (dy > 8) _touchDraggedToBottom = false;
  }, { passive: true });
  const _onTouchDone = () => {
    _userTouchingChat = false;
    const dist = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight;
    if (_touchDraggedToBottom && dist <= 48) autoFollowBottom = true;
  };
  chatEl.addEventListener('touchend', _onTouchDone, { passive: true });
  chatEl.addEventListener('touchcancel', _onTouchDone, { passive: true });
  chatEl.addEventListener('pointerdown', (ev) => { if (ev.pointerType !== 'touch') _freezeFollow(); }, { passive: true });
  chatEl.addEventListener('wheel', (ev) => {
    if (ev.deltaY < 0) _freezeFollow();
    else if (ev.deltaY > 0) {
      _touchDraggedToBottom = true;
      const dist = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight;
      if (dist <= 48) autoFollowBottom = true;
    }
  }, { passive: true });
  chatEl.addEventListener('scroll', () => {
    if (_userTouchingChat) return;
    const dist = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight;
    if (dist > 56) { autoFollowBottom = false; }
    else if (dist <= 32 && _touchDraggedToBottom && (Date.now() - _manualFreezeAt) > 120) { autoFollowBottom = true; }
  }, { passive: true });
}
/** #7 解析模型输出里的思考段；返回 { think, body }，兼容多种思考标签。 */
function hasCustomThinkRegex() {
  if (typeof isCurrentTavernCard !== 'function' || !isCurrentTavernCard()) return false;
  const curAg = agents.find(x => x.id === currentId);
  const cfg = curAg && curAg.cardConfig ? curAg.cardConfig : null;
  const list = [];
  if (cfg && Array.isArray(cfg.regexScripts)) list.push.apply(list, cfg.regexScripts);
  if (cfg && cfg.presetId && typeof presets !== 'undefined' && Array.isArray(presets)) {
    const ps = presets.find(x => x.id === cfg.presetId);
    if (ps && Array.isArray(ps.regexScripts)) list.push.apply(list, ps.regexScripts);
  }
  return list.some(sc => sc && !sc.disabled && !(sc.promptOnly === true && sc.markdownOnly !== true) && /think_nya|report_nya/i.test(String(sc.findRegex || '')) && String(sc.replaceString || '').trim().length > 0);
}
function parseAnswer(text) {
  const src = String(text || '');
  const keepCustomThink = hasCustomThinkRegex();
  const re = keepCustomThink
    ? /<\s*(think|thinking|reasoning|thought)\s*>([\s\S]*?)<\/\s*\1\s*>/gi
    : /<\s*(think|thinking|reasoning|thought|think_nya|report_nya)~?\s*>([\s\S]*?)<\/\s*\1~?\s*>/gi;
  let think = '', body = '', last = 0, m;
  while ((m = re.exec(src)) !== null) {
    think += (think ? '\n' : '') + m[2].trim();
    body += src.slice(last, m.index);
    last = re.lastIndex;
  }
  body += src.slice(last);
  body = keepCustomThink
    ? body.replace(/<\s*\/?\s*(think|thinking|reasoning|thought)\s*>/gi, '')
    : body.replace(/<\s*\/?\s*(think|thinking|reasoning|thought|think_nya|report_nya)~?\s*>/gi, '');
  body = body.replace(/<run_tool_replacement>[\s\S]*?(?:<\/run_tool_replacement>|$)/gi, '');
  body = body.replace(/<<<\|\s*catgodml\s*\|[\s\S]*?>>>/gi, '').trim();
  return { think: think, body: body };
}
/** 历史消息渲染仍走纯文本：开关关时剥思考段，开时保留原文。 */
function splitThink(text) {
  if (!text) return '';
  const p = parseAnswer(text);
  return showThinkMode ? String(text) : p.body;
}
/** #7/#8：把答案、思考块、工具详情、附加信息渲染进同一个气泡，各占独立子节点，
 *  流式逐段更新只改 .ans 的 textContent，不会覆盖 meta / 工具详情。 */
function renderAnswerInto(bubble, parsed, progress, toolCalls, thinkOpts) {
  let thinkBox = bubble.querySelector('.think');
  let toolsBox = bubble.querySelector('.tools');
  let ansBox = bubble.querySelector('.ans');
  if (!thinkBox) {
    thinkBox = document.createElement('div');
    thinkBox.className = 'think';
    if (bubble.firstChild) bubble.insertBefore(thinkBox, bubble.firstChild);
    else bubble.appendChild(thinkBox);
  } else if (bubble.firstChild !== thinkBox) {
    bubble.insertBefore(thinkBox, bubble.firstChild);
  }
  if (!toolsBox) {
    toolsBox = document.createElement('div');
    toolsBox.className = 'tools';
    if (thinkBox.nextSibling) bubble.insertBefore(toolsBox, thinkBox.nextSibling);
    else bubble.appendChild(toolsBox);
  }
  if (!ansBox) {
    ansBox = document.createElement('span');
    ansBox.className = 'ans';
    bubble.appendChild(ansBox);
  }
  if (parsed.think) {
    thinkBox.style.display = 'block';
    const wasOpen = (thinkOpts && thinkOpts.open !== undefined) ? !!thinkOpts.open
      : (thinkBox.classList && thinkBox.classList.contains('open'));
    const durMs = thinkOpts && thinkOpts.durationMs ? thinkOpts.durationMs : 0;
    const labelTxt = '思考过程';
    thinkBox.className = 'think op-think-card' + (wasOpen ? ' open' : '');
    thinkBox.innerHTML = '';
    const thHead = document.createElement('div');
    thHead.className = 'op-think-hd';
    thHead.innerHTML = '<span class="op-think-l"><span class="op-think-ico">✦</span><span>' + escHtml(labelTxt) + '</span></span><span class="op-think-chev"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>';
    const thBody = document.createElement('div');
    thBody.className = 'op-think-bd';
    thBody.textContent = parsed.think;
    thHead.addEventListener('click', ev => {
      ev.stopPropagation();
      const prevTop = chatEl ? chatEl.scrollTop : 0;
      thinkBox.classList.toggle('open');
      if (chatEl) chatEl.scrollTop = prevTop;
    });
    thinkBox.appendChild(thHead);
    thinkBox.appendChild(thBody);
  } else { thinkBox.style.display = 'none'; thinkBox.innerHTML = ''; }
  if (showToolMode && toolCalls && toolCalls.length) {
    toolsBox.style.display = 'block';
    toolsBox.className = 'tools op-tools-inline';
    toolsBox.innerHTML = '';
    const labelMap = {
      search_web: '搜索网页', fetch_web: '阅读网页', read_file: '读取文件',
      write_file: '写入文件', edit_file: '编辑文件', delete_file: '删除文件',
      list_files: '查看文件目录', search_files: '搜索文件内容',
      save_memory: '存入长期记忆', search_memory: '检索长期记忆',
      list_file_backups: '查看文件备份', restore_file_backup: '恢复备份文件',
      read_logs: '查看运行日志', now: '获取当前时间'
    };
    toolCalls.forEach(c => {
      const row = document.createElement('div');
      row.className = 'op-step ' + (c.ok === false ? 'error' : 'done');
      const tName = c.tool || c.rawId || 'tool';
      const action = labelMap[tName] || '执行工具';
      const sec = c.elapsedMs ? ((c.elapsedMs / 1000).toFixed(1) + 's') : '';
      const icon = c.ok === false ? '✕' : '✓';
      let argHint = '';
      try {
        const aObj = c.args || {};
        const vals = Object.keys(aObj).map(k => String(aObj[k] || '').trim()).filter(Boolean);
        if (vals.length) argHint = '「' + brief(vals[0], 24) + '」';
      } catch (e) {}
      const sum = c.ok === false ? (c.error || '失败') : (c.resultCount !== undefined ? (c.resultCount + ' 条结果') : '完成');
      row.innerHTML = '<span>' + icon + ' ' + escHtml(action + ' · ' + tName + argHint) +
        '<span class="op-step-meta">' + escHtml((sec ? sec + ' · ' : '') + sum) + '</span></span>';
      toolsBox.appendChild(row);
    });
  } else { toolsBox.style.display = 'none'; toolsBox.innerHTML = ''; }
  const bodyTxt = progress === undefined ? parsed.body : progress;
  if (ansBox.dataset) ansBox.dataset.rawText = bodyTxt;
  setBubbleText(ansBox, bodyTxt);
}
function brief(text, limit) {
  if (!text) return '';
  return text.length > limit ? text.slice(0, limit) + '…' : text;
}
function addMsg(text, cls, opts) {
  const d = document.createElement('div');
  d.className = 'msg ' + cls;
  setBubbleText(d, text);
  if (cls === 'err') {
    const rb = document.createElement('button');
    rb.type = 'button';
    rb.className = 'err-retry-btn';
    rb.textContent = '↻ 重试';
    rb.addEventListener('click', ev => {
      ev.stopPropagation();
      if (busy) return;
      d.remove();
      retryLastUserMsg();
    });
    d.appendChild(rb);
  }
  bindLongPress(d);
  chatEl.appendChild(d);
  scrollBottom();
  return d;
}
async function retryLastUserMsg() {
  if (!currentId || busy) return;
  try {
    const r = await fetch(API + '/agents/' + currentId);
    const d = await r.json();
    const ag = d.agent || {};
    const ss = ag.sessions || [];
    const curS = ss.find(s => s.id === currentSessionId) || ss[0] || {};
    const msgs = curS.messages || ag.messages || [];
    let userIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i] && msgs[i].role === 'user') { userIdx = i; break; }
    }
    if (userIdx < 0) { showToast('未找到可重试的消息'); return; }
    const userText = String(msgs[userIdx].content || '').replace(/\u200b/g, '').trim();
    if (!userText) return;
    const tr = await fetch(API + '/agents/' + currentId + '/messages/' + userIdx + '/truncate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId })
    });
    if (!tr.ok) { showToast('重试失败'); return; }
    await selectAgent(currentId, currentSessionId);
    if (inputEl) { inputEl.value = userText; send(); }
  } catch (e) { showToast('重试失败'); }
}

/** v1.1.15 #1/#6：所有气泡（含新对话刚发的消息）都能长按。
 *  消息下标按当前聊天区里的可编辑气泡顺序动态计算，对应持久化 messages 的下标，
 *  避免「只有 selectAgent 重渲染过才有 mid」导致新对话长按失效。 */
function messageIndexOf(bubble) {
  if (bubble && bubble.dataset && bubble.dataset.msgIdx !== undefined) {
    const parsedIdx = parseInt(bubble.dataset.msgIdx, 10);
    if (!isNaN(parsedIdx)) return parsedIdx;
  }
  let idx = (window._chatPageOffset || 0) - 1;
  for (let i = 0; i < chatEl.children.length; i++) {
    const c = chatEl.children[i];
    const cn = String(c.className);
    // 只认「msg xxx」气泡；排除 .msg-meta（耗时标注行）与 .err
    if (cn !== 'msg' && cn.indexOf('msg ') !== 0) continue;
    if (cn.indexOf('err') >= 0) continue;   // err 气泡不落库
    idx++;
    if (c === bubble) return idx;
  }
  return -1;
}
function bindLongPress(d) {
  if (!d || d._longPressBound || String(d.className).indexOf('err') >= 0) return;
  d._longPressBound = true;
  d.addEventListener('touchstart', (ev) => {
    if (typeof _selectingBubble !== 'undefined' && _selectingBubble) return;
    if (typeof multiDelMode !== 'undefined' && multiDelMode) return;
    if (window.getSelection) { try { window.getSelection().removeAllRanges(); } catch (e) {} }
    const t = ev.touches && ev.touches[0];
    const x = t ? t.clientX : 0, y = t ? t.clientY : 0;
    longPressTimer = setTimeout(() => {
      const idx = messageIndexOf(d);
      if (idx >= 0) openMsgMenu(d, idx, x, y);
    }, 400);
  });
  d.addEventListener('touchend', clearLongPress);
  d.addEventListener('touchmove', clearLongPress);
  d.addEventListener('touchcancel', clearLongPress);
  d.addEventListener('contextmenu', (ev) => {
    if (typeof _selectingBubble !== 'undefined' && _selectingBubble) return;
    ev.preventDefault();
    const idx = messageIndexOf(d);
    if (idx >= 0) openMsgMenu(d, idx, 0, 0);
  });
}
function clearLongPress() { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } }
/** #10 长按菜单：复制 / 编辑 / 删除（删除二次确认，编辑与删除直接改持久化上下文）。 */
function openMsgMenu(bubble, idx, x, y) {
  clearLongPress();
  vibrate();
  msgMenuIdx = idx; msgMenuBubble = bubble; window._msgMenuX = x || 0; window._msgMenuY = y || 0;
  const menu = $('msgMenu');
  menu.style.display = 'flex';
  const mw = menu.offsetWidth || 280;
  const mh = menu.offsetHeight || 56;
  const vw = window.innerWidth || 360;
  menu.style.left = Math.max(8, Math.min(vw - mw - 8, (x || vw / 2) - mw / 2)) + 'px';
  menu.style.top = Math.max(12, (y || 120) - mh - 14) + 'px';
  if (document.addEventListener && !menu._outside) {
    menu._outside = (ev) => {
      if (menu.contains && menu.contains(ev.target)) return;
      closeMsgMenu();
    };
    document.addEventListener('click', menu._outside, true);
  }
}
function closeMsgMenu() {
  $('msgMenu').style.display = 'none';
  const menu = $('msgMenu');
  if (menu._outside && document.removeEventListener) {
    document.removeEventListener('click', menu._outside, true);
    menu._outside = null;
  }
}
function msgMenuText() {
  if (!msgMenuBubble) return '';
  const ans = msgMenuBubble.querySelector('.ans');
  const raw = ans ? ((ans.dataset && ans.dataset.rawText) || ans.textContent || '') : ((msgMenuBubble.textContent || '').trim());
  // v1.1.20 #3：去掉零宽激活标记，复制/编辑得到的是干净文本（不含 \u200b）
  return raw.replace(/\u200b/g, '');
}
/** v1.1.20 #3：气泡文本渲染。无激活 token 时走原 textContent（零行为改变）；
 *  含 @\u200b名\u200b 时转义后把 token 渲染为黄色高亮，且切会话后历史同样重建。 */
const DEFAULT_HELPER_AVATAR = '/web/img/default_helper.jpg';
function effectiveAvatarOf(a) {
  if (!a) return '';
  if (a.avatar) return a.avatar;
  if (a.id === 'default' || a.name === '小助手') return DEFAULT_HELPER_AVATAR;
  return '';
}


// v1.6.8+9: 映射酒馆标准输入框 ID (#send_textarea / #send_but) 并跨随机端口持久化预设悬浮窗与扩展状态
(function() {
  try {
    const origGetById = Document.prototype.getElementById;
    Document.prototype.getElementById = function(id) {
      if (this === document) {
        if (id === 'send_textarea') return origGetById.call(this, 'input');
        if (id === 'send_but') return origGetById.call(this, 'send');
      }
      return origGetById.call(this, id);
    };
  } catch (e) {}
  const PERSIST_KEYS = ['CatGod_Oracle_UI', 'CatGod_Oracle_State', 'helper_st_ext_settings'];
  let _syncTimer = null;
  function pushStPrefsToDisk() {
    if (_syncTimer) clearTimeout(_syncTimer);
    _syncTimer = setTimeout(() => {
      try {
        const dump = {};
        PERSIST_KEYS.forEach(k => {
          const v = localStorage.getItem(k);
          if (v !== null) dump[k] = v;
        });
        fetch(API + '/prefs', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stLocalStore: dump })
        }).catch(() => {});
      } catch (e) {}
    }, 250);
  }
  try {
    const origSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) {
      origSetItem.call(this, k, v);
      if (this === window.localStorage && PERSIST_KEYS.indexOf(k) >= 0) pushStPrefsToDisk();
    };
  } catch (e) {}
  window.__restoreStPrefsPromise = fetch(API + '/prefs').then(r => r.ok ? r.json() : null).then(d => {
    if (d && d.stLocalStore && typeof d.stLocalStore === 'object') {
      PERSIST_KEYS.forEach(k => {
        if (typeof d.stLocalStore[k] === 'string' && d.stLocalStore[k]) {
          try { localStorage.setItem(k, d.stLocalStore[k]); } catch (e) {}
        }
      });
      if (d.stLocalStore.helper_st_ext_settings) {
        try { window.extension_settings = JSON.parse(d.stLocalStore.helper_st_ext_settings); } catch (e) {}
      }
    }
  }).catch(() => {});
})();

let _liveFrameSeq = 0;
let currentSessionVars = {};
const COPY_ICON_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

function isCurrentTavernCard() {
  const a = agents.find(x => x.id === currentId);
  if (!a) return false;
  const cfg = a.cardConfig || {};
  if (cfg.isTavern === true) return true;
  if (cfg.boundWorldbookId) return true;
  if (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks)) {
    if (worldbooks.some(w => w && w.boundAgentId === a.id && w.source === 'tavern')) return true;
  }
  // 兼容旧版已导入但无世界书的酒馆前端卡：若开场白本身含 HTML/SVG 前端结构则自动识别为酒馆卡
  const fm = String(a.firstMes || '');
  if (fm && (/<(?:!doctype|html|style|div\s+[^>]*(?:style|class|id)=|section\s+[^>]*(?:style|class|id)=)/i.test(fm) || /```(?:html|htm|svg)\b/i.test(fm))) {
    return true;
  }
  return false;
}

// 真实 ST-Prompt-Template (官方 ejs.min.js) 引擎：支持点路径 getvar/setvar/incvar/decvar、真 getwi() 世界书读取、lodash(_)
function _getPathVar(obj, path) {
  if (!obj || typeof obj !== 'object') return undefined;
  const k = String(path || '').trim();
  if (!k) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, k)) return obj[k];
  const parts = k.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length; i++) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[parts[i]];
  }
  return cur;
}
function _setPathVar(obj, path, val) {
  const k = String(path || '').trim();
  if (!k) return val;
  if (k.indexOf('.') < 0) { obj[k] = val; return val; }
  const parts = k.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = val;
  return val;
}

function renderEjsTemplate(src, extraCtx, _depth) {
  const raw = String(src || '');
  if (raw.indexOf('<%') < 0) return raw;
  const depth = _depth || 0;
  if (depth > 4) return raw;
  try {
    const a = agents.find(x => x.id === currentId);
    const cfg = a && a.cardConfig ? a.cardConfig : {};
    const charName = (a && a.name) || '小助手';
    const userName = '用户';
    const getvar = function(k, opts) {
      const v = _getPathVar(currentSessionVars, k);
      if (v !== undefined) return v;
      return (opts && opts.defaults !== undefined) ? opts.defaults : '';
    };
    const setvar = function(k, v) {
      _setPathVar(currentSessionVars, k, v);
      saveSessionVars(currentSessionVars, false);
      return v;
    };
    const incvar = function(k, delta) {
      const cur = Number(getvar(k, { defaults: 0 })) || 0;
      return setvar(k, cur + (delta !== undefined ? Number(delta) : 1));
    };
    const decvar = function(k, delta) {
      const cur = Number(getvar(k, { defaults: 0 })) || 0;
      return setvar(k, cur - (delta !== undefined ? Number(delta) : 1));
    };
    const getwi = function(bookName, entryName) {
      if (typeof worldbooks === 'undefined' || !Array.isArray(worldbooks)) return '';
      const bn = String(bookName || '').trim();
      const enKey = String(entryName || '').trim();
      const targetBooks = bn
        ? worldbooks.filter(w => w && (w.name === bn || String(w.name || '').indexOf(bn) >= 0))
        : worldbooks.filter(w => w && ((a && w.boundAgentId === a.id) || (Array.isArray(cfg.worldbookIds) && cfg.worldbookIds.indexOf(w.id) >= 0)));
      const hits = [];
      targetBooks.forEach(w => {
        const list = Array.isArray(w.entries) ? w.entries : [];
        list.forEach(en => {
          if (!en || en.enabled === false) return;
          if (!enKey || en.title === enKey || String(en.title || '').indexOf(enKey) >= 0 || String(en.keywords || '').indexOf(enKey) >= 0) {
            if (en.content) hits.push(renderEjsTemplate(en.content, extraCtx, depth + 1));
          }
        });
      });
      return hits.join('\n');
    };
    const delvar = function(k) {
      const key = String(k || '').trim();
      if (!key) return false;
      if (key.indexOf('.') < 0) { delete currentSessionVars[key]; }
      else {
        const ps = key.split('.'); let cur = currentSessionVars;
        for (let i = 0; i < ps.length - 1; i++) { if (!cur || typeof cur !== 'object') return false; cur = cur[ps[i]]; }
        if (cur && typeof cur === 'object') delete cur[ps[ps.length - 1]];
      }
      saveSessionVars(currentSessionVars, true);
      return true;
    };
    const addvar = function(k, v) {
      const cur = getvar(k, { defaults: '' });
      if (Array.isArray(cur)) { cur.push(v); return setvar(k, cur); }
      return setvar(k, String(cur) + String(v !== undefined ? v : ''));
    };
    const getchatbook = function() {
      const p = (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks)) ? worldbooks.find(w => w && a && w.boundAgentId === a.id) : null;
      return p ? p.name : '';
    };
    const getallwi = function() { return getwi('', ''); };
    const _macros = {};
    const define = function(name, fn) { _macros[String(name || '')] = fn; return ''; };
    const match = function(str, pat) {
      try { const re = pat instanceof RegExp ? pat : new RegExp(String(pat || '')); return re.test(String(str || '')); } catch (e) { return false; }
    };
    const ctx = Object.assign({
      variables: currentSessionVars,
      getvar, setvar, incvar, decvar, delvar, addvar, getwi, getchatbook, getallwi, define, match,
      getchar: function() { return charName; },
      getuser: function() { return userName; },
      char: charName,
      user: userName,
      _: window._ || {},
      lastUserMessage: (extraCtx && extraCtx.lastUserMessage) || '',
      lastCharMessage: (a && a.firstMes) || '',
      chat_history: []
    }, _macros, extraCtx || {});
    if (window.ejs && typeof window.ejs.render === 'function') {
      return window.ejs.render(raw, ctx, { context: ctx });
    }
    return raw;
  } catch (e) {
    if (typeof pushTavernDiag === 'function') pushTavernDiag('ejs', (e && e.message) || String(e));
    return raw;
  }
}

function buildCompiledPresetPayload(userPrompt) {
  const a = agents.find(x => x.id === currentId);
  const cfg = a && a.cardConfig ? a.cardConfig : null;
  if (!(cfg && cfg.presetId && typeof presets !== 'undefined' && Array.isArray(presets))) return null;
  const ps = presets.find(x => x.id === cfg.presetId);
  if (!ps || !Array.isArray(ps.prompts)) return null;
  const extraCtx = { lastUserMessage: String(userPrompt || '') };
  const isCatGodPreset = ps.prompts.some(m => m && typeof m.content === 'string' && /<<<\|\s*catgodml\s*\|/i.test(m.content));

  let catState = { mode: 'theater', deepThink: false, note: { text: '', autoClear: false } };
  if (isCatGodPreset) {
    try {
      const fromWin = window.CatGodOracle && window.CatGodOracle.state;
      const fromLs = !fromWin && localStorage.getItem('CatGod_Oracle_State') ? JSON.parse(localStorage.getItem('CatGod_Oracle_State')) : null;
      const src = fromWin || fromLs;
      if (src && typeof src === 'object') {
        catState.mode = src.mode === 'chat' ? 'chat' : 'theater';
        catState.deepThink = !!src.deepThink;
        if (src.note && typeof src.note === 'object') {
          catState.note = { text: String(src.note.text || '').trim(), autoClear: !!src.note.autoClear };
        }
      }
    } catch (e) {}
  }

  const thinkingSteps = [];
  const stepRe = /<<<\|\s*catgodml\s*\|\s*registerThinkingStep\s*[:：]\s*([\s\S]+?)\s*>>>/gi;
  const mainParts = [];
  const depthParts = [];

  ps.prompts.forEach(m => {
    if (!m || m.enabled === false) return;
    let rawC = String(m.content || '').trim();
    if (!rawC) return;

    // 1) Collect registerThinkingStep macros BEFORE stripping catgodml directives
    if (isCatGodPreset) {
      let sm;
      stepRe.lastIndex = 0;
      while ((sm = stepRe.exec(rawC)) !== null) {
        const body = String(sm[1] || '').trim();
        if (!body) continue;
        const numM = body.match(/^(-?\d+(?:\.\d+)?)\s*[:：]\s*([\s\S]+)$/);
        if (numM) {
          thinkingSteps.push({ order: parseFloat(numM[1]), text: numM[2].trim() });
        } else {
          thinkingSteps.push({ order: 100, text: body });
        }
      }
    }

    // 2) Render EJS, expand {{lastUserMessage}}, strip {{// comments}}, {{trim}}, and catgodml directives
    let compiled = renderEjsTemplate(rawC, extraCtx);
    compiled = compiled.replace(/\{\{\/\/[\s\S]*?\}\}/g, '');
    compiled = compiled.replace(/\{\{trim\}\}/gi, '');
    compiled = compiled.replace(/\{\{lastUserMessage\}\}/gi, extraCtx.lastUserMessage);
    compiled = compiled.replace(/<<<\|\s*catgodml\s*\|[\s\S]*?>>>/gi, '');
    compiled = compiled.replace(/<\|(?:sep|merge)\|>/gi, '').replace(/<run_tool_replacement>/gi, '');
    compiled = compiled.trim();
    if (!compiled) return;

    if (m.position === 'depth') {
      depthParts.push({ role: m.role || 'system', depth: m.depth !== undefined ? Number(m.depth) : 4, content: compiled });
    } else {
      mainParts.push(compiled);
    }
  });

  // 3) Stage 1 Cat-God Oracle expansion: inject ordered <think_nya> steps + note
  if (isCatGodPreset && catState.mode !== 'chat') {
    const circled = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫'];
    if (catState.deepThink && thinkingSteps.length > 0) {
      thinkingSteps.sort((x, y) => x.order - y.order);
      const lines = thinkingSteps.map((st, idx) => (circled[idx] || ((idx + 1) + '.')) + ' ' + st.text);
      mainParts.push(
        '【小猫之神深度思考要求】\n' +
        '在正式输出 <game> 正文前，必须先使用 <think_nya>...</think_nya> 标签以小猫之神可爱的口吻，按以下顺序逐条完成深入的剧情梳理与思考：\n' +
        lines.join('\n') +
        '\n完成思考并闭合 </think_nya> 后，再紧接着输出 <game>...</game> 正文及相关面板标签。'
      );
    } else {
      mainParts.push(
        '【小猫之神思考格式要求】\n' +
        '在正式输出 <game> 正文前，请先使用 <think_nya>...</think_nya> 标签以小猫之神可爱的口吻简要梳理本轮剧情脉络与角色反应，闭合 </think_nya> 后再输出 <game>...</game> 正文。'
      );
    }
    if (catState.note && catState.note.text) {
      mainParts.push('【场外小纸条（导演指令）】\n' + catState.note.text);
    }
  }

  return { renderedPresetMain: mainParts.join('\n\n'), renderedPresetDepth: depthParts };
}

function getMergedInitialVars() {
  let merged = {};
  const a = agents.find(x => x.id === currentId);
  const cfg = a && a.cardConfig ? a.cardConfig : null;
  if (cfg && cfg.initialVars && typeof cfg.initialVars === 'object') {
    merged = Object.assign(merged, cfg.initialVars);
  }
  if (cfg && cfg.presetId && typeof presets !== 'undefined' && Array.isArray(presets)) {
    const ps = presets.find(x => x.id === cfg.presetId);
    if (ps && ps.helperVars && typeof ps.helperVars === 'object') {
      merged = Object.assign(merged, ps.helperVars);
    }
  }
  return merged;
}

async function loadSessionVars() {
  const seed = getMergedInitialVars();
  if (!currentId || !currentSessionId) { currentSessionVars = seed; return; }
  try {
    const r = await fetch(API + '/agents/' + encodeURIComponent(currentId) + '/sessions/' + encodeURIComponent(currentSessionId) + '/vars');
    if (r.ok) {
      const d = await r.json();
      const sv = (d && d.vars && typeof d.vars === 'object') ? d.vars : {};
      currentSessionVars = Object.assign({}, seed, sv);
    } else {
      currentSessionVars = seed;
    }
  } catch (e) { currentSessionVars = seed; }
  mountTavernHelperScripts();
}

async function saveSessionVars(varsObj, replaceAll) {
  if (!varsObj || typeof varsObj !== 'object') return;
  if (replaceAll) currentSessionVars = Object.assign({}, varsObj);
  else currentSessionVars = Object.assign({}, currentSessionVars, varsObj);
  if (!currentId || !currentSessionId) return;
  try {
    await fetch(API + '/agents/' + encodeURIComponent(currentId) + '/sessions/' + encodeURIComponent(currentSessionId) + '/vars', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vars: currentSessionVars, replace: !!replaceAll })
    });
  } catch (e) {}
}

function collectActiveHelperScripts() {
  const out = [];
  const a = agents.find(x => x.id === currentId);
  const cfg = a && a.cardConfig ? a.cardConfig : null;
  if (cfg && Array.isArray(cfg.helperScripts)) {
    cfg.helperScripts.forEach(sc => { if (sc && sc.enabled !== false && sc.content) out.push(sc); });
  }
  if (cfg && cfg.presetId && typeof presets !== 'undefined' && Array.isArray(presets)) {
    const ps = presets.find(x => x.id === cfg.presetId);
    if (ps && Array.isArray(ps.helperScripts)) {
      ps.helperScripts.forEach(sc => { if (sc && sc.enabled !== false && sc.content) out.push(sc); });
    }
  }
  return out;
}

function installHostJQueryIfNeeded() {
  if (window.jQuery) {
    if (!window.$) window.$ = window.jQuery;
    return;
  }
  function JQ(sel, ctx) {
    if (!(this instanceof JQ)) return new JQ(sel, ctx);
    let els = [];
    if (!sel) {}
    else if (typeof sel === 'function') {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sel);
      else setTimeout(sel, 0);
      return this;
    } else if (typeof sel === 'string') {
      const t = sel.trim();
      if (t[0] === '<') {
        const d = document.createElement('div');
        d.innerHTML = t;
        els = Array.prototype.slice.call(d.children);
      } else {
        try { els = Array.prototype.slice.call((ctx || document).querySelectorAll(t)); } catch (e) {}
      }
    } else if (sel instanceof JQ) { els = sel.els.slice(); }
    else if (sel.nodeType || sel === window) { els = [sel]; }
    else if (sel.length !== undefined) { els = Array.prototype.slice.call(sel); }
    this.els = els;
    this.length = els.length;
    for (let i = 0; i < els.length; i++) this[i] = els[i];
  }
  JQ.prototype = {
    each: function(fn) { for (let i = 0; i < this.els.length; i++) fn.call(this.els[i], i, this.els[i]); return this; },
    on: function(ev, sel, fn) {
      if (typeof sel === 'function') { fn = sel; sel = null; }
      const evs = String(ev).split(/\s+/);
      return this.each(function() {
        const el = this;
        evs.forEach(e => {
          if (!e) return;
          el.addEventListener(e.split('.')[0], function(evt) {
            if (!sel) fn.call(el, evt);
            else { const t = evt.target && evt.target.closest ? evt.target.closest(sel) : null; if (t && el.contains(t)) fn.call(t, evt); }
          });
        });
      });
    },
    off: function() { return this; },
    trigger: function(ev) {
      const name = String(ev || '').split('.')[0];
      if (!name) return this;
      return this.each(function() { try { this.dispatchEvent(new Event(name, { bubbles: true })); } catch (e) {} });
    },
    click: function(fn) { if (fn) return this.on('click', fn); return this.each(function() { if (this.click) this.click(); }); },
    ready: function(fn) { if (typeof fn === 'function') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn); else setTimeout(fn, 0); } return this; },
    find: function(sel) { let out = []; this.each(function() { try { out = out.concat(Array.prototype.slice.call(this.querySelectorAll(sel))); } catch (e) {} }); return new JQ(out); },
    children: function(sel) { let out = []; this.each(function() { Array.prototype.forEach.call(this.children || [], ch => { if (!sel || (ch.matches && ch.matches(sel))) out.push(ch); }); }); return new JQ(out); },
    siblings: function(sel) { let out = []; this.each(function() { if (!this.parentElement) return; Array.prototype.forEach.call(this.parentElement.children, ch => { if (ch !== this && (!sel || (ch.matches && ch.matches(sel)))) out.push(ch); }); }); return new JQ(out); },
    closest: function(sel) { return new JQ(this.els[0] && this.els[0].closest ? this.els[0].closest(sel) : []); },
    parent: function() { return new JQ(this.els[0] && this.els[0].parentElement ? this.els[0].parentElement : []); },
    next: function() { return new JQ(this.els[0] && this.els[0].nextElementSibling ? this.els[0].nextElementSibling : []); },
    prev: function() { return new JQ(this.els[0] && this.els[0].previousElementSibling ? this.els[0].previousElementSibling : []); },
    eq: function(i) { return new JQ(this.els[i] || []); },
    first: function() { return this.eq(0); },
    last: function() { return this.eq(this.els.length - 1); },
    get: function(i) { return i === undefined ? this.els.slice() : this.els[i]; },
    is: function(sel) { return !!(this.els[0] && this.els[0].matches && this.els[0].matches(sel)); },
    append: function(c) { return this.each(function() { if (typeof c === 'string') this.insertAdjacentHTML('beforeend', c); else if (c instanceof JQ) c.each(function(i, ch) { if (ch && ch.nodeType) this.appendChild(ch); }.bind(this)); else if (c && c.nodeType) this.appendChild(c); }); },
    prepend: function(c) { return this.each(function() { if (typeof c === 'string') this.insertAdjacentHTML('afterbegin', c); else if (c instanceof JQ) c.each(function(i, ch) { if (ch && ch.nodeType) this.insertBefore(ch, this.firstChild); }.bind(this)); else if (c && c.nodeType) this.insertBefore(c, this.firstChild); }); },
    appendTo: function(target) { new JQ(target).append(this); return this; },
    prependTo: function(target) { new JQ(target).prepend(this); return this; },
    html: function(v) { if (v === undefined) return this.els[0] ? this.els[0].innerHTML : ''; return this.each(function() { this.innerHTML = v; }); },
    text: function(v) { if (v === undefined) return this.els[0] ? this.els[0].textContent : ''; return this.each(function() { this.textContent = v; }); },
    val: function(v) { if (v === undefined) return this.els[0] ? this.els[0].value : ''; return this.each(function() { this.value = v; }); },
    attr: function(k, v) { if (typeof k === 'object') return this.each(function() { Object.keys(k).forEach(p => this.setAttribute(p, k[p])); }); if (v === undefined) return this.els[0] ? this.els[0].getAttribute(k) : undefined; return this.each(function() { this.setAttribute(k, v); }); },
    removeAttr: function(k) { return this.each(function() { this.removeAttribute(k); }); },
    prop: function(k, v) { if (v === undefined) return this.els[0] ? this.els[0][k] : undefined; return this.each(function() { this[k] = v; }); },
    data: function(k, v) { return this.attr('data-' + k, v); },
    css: function(k, v) { if (typeof k === 'object') return this.each(function() { Object.keys(k).forEach(p => { this.style[p] = k[p]; }); }); if (v === undefined) return this.els[0] ? getComputedStyle(this.els[0])[k] : ''; return this.each(function() { this.style[k] = v; }); },
    addClass: function(c) { const cs = String(c).split(/\s+/); return this.each(function() { cs.forEach(x => { if (x) this.classList.add(x); }); }); },
    removeClass: function(c) { const cs = String(c).split(/\s+/); return this.each(function() { cs.forEach(x => { if (x) this.classList.remove(x); }); }); },
    toggleClass: function(c, f) { return this.each(function() { if (f === undefined) this.classList.toggle(c); else this.classList.toggle(c, !!f); }); },
    hasClass: function(c) { return !!(this.els[0] && this.els[0].classList.contains(c)); },
    show: function() { return this.each(function() { this.style.display = ''; }); },
    hide: function() { return this.each(function() { this.style.display = 'none'; }); },
    fadeIn: function() { return this.show(); },
    fadeOut: function() { return this.hide(); },
    slideDown: function() { return this.show(); },
    slideUp: function() { return this.hide(); },
    slideToggle: function() { return this.each(function() { this.style.display = (this.style.display === 'none') ? '' : 'none'; }); },
    remove: function() { return this.each(function() { if (this.parentNode) this.parentNode.removeChild(this); }); },
    empty: function() { return this.html(''); },
    width: function(v) { if (v === undefined) return this.els[0] ? (this.els[0] === window ? window.innerWidth : this.els[0].clientWidth) : 0; return this.css('width', typeof v === 'number' ? v + 'px' : v); },
    height: function(v) { if (v === undefined) return this.els[0] ? (this.els[0] === window ? window.innerHeight : this.els[0].clientHeight) : 0; return this.css('height', typeof v === 'number' ? v + 'px' : v); },
    outerWidth: function() { return this.els[0] ? (this.els[0].offsetWidth || 0) : 0; },
    outerHeight: function() { return this.els[0] ? (this.els[0].offsetHeight || 0) : 0; },
    offset: function() { const r = this.els[0] && this.els[0].getBoundingClientRect ? this.els[0].getBoundingClientRect() : { top: 0, left: 0 }; return { top: r.top + window.scrollY, left: r.left + window.scrollX }; },
    scrollTop: function(v) { if (v === undefined) return this.els[0] ? this.els[0].scrollTop : 0; return this.each(function() { this.scrollTop = v; }); }
  };
  const fn = function(s, c) { return new JQ(s, c); };
  fn.fn = JQ.prototype;
  window.jQuery = fn;
  window.$ = fn;
}
function updateGreetingMessageZero(nextText) {
  if (!nextText || !currentId) return;
  const fallbackDom = () => {
    try {
      const firstAi = chatEl && chatEl.querySelector ? chatEl.querySelector('.msg.ai, .msg.ans') : null;
      if (firstAi) setBubbleText(firstAi, nextText);
    } catch (e) {}
  };
  fetch(API + '/agents/' + encodeURIComponent(currentId) + '/messages/0', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: currentSessionId || '', content: String(nextText) })
  }).then(r => {
    if (r && r.ok) return selectAgent(currentId, currentSessionId);
    fallbackDom();
  }).catch(fallbackDom);
}

async function execHostSlashCommands(rawCmd) {
  const full = String(rawCmd || '').trim();
  if (!full) return Promise.resolve('');
  // Only split on pipe when followed by a slash command, preserving any '|' inside user/profile text
  const parts = full.split(/\s*\|\s*(?=\/)/);
  let lastRes = '';
  let pendingInput = '';
  let alreadySent = false;
  const curAg = agents.find(x => x.id === currentId);
  const cfg = curAg && curAg.cardConfig ? curAg.cardConfig : {};
  const doSend = (txt) => {
    const t = String(txt || '').trim();
    if (!t) return;
    alreadySent = true;
    if (typeof inputEl !== 'undefined' && inputEl && typeof send === 'function') {
      inputEl.value = t;
      send();
    }
  };
  for (let i = 0; i < parts.length; i++) {
    const c = parts[i].trim();
    if (!c) continue;
    if (/^\/(?:send|sys|comment)\s+/i.test(c)) {
      const txt = c.replace(/^\/(?:send|sys|comment)\s+/i, '').trim();
      const hasTriggerAhead = parts.slice(i + 1).some(p => /^\/(?:trigger|gen|continue)\b/i.test(p.trim()));
      if (hasTriggerAhead) {
        pendingInput = txt;
      } else {
        doSend(txt);
      }
      lastRes = txt;
    } else if (/^\/sendas\s+/i.test(c)) {
      const txt = c.replace(/^\/sendas\s+(?:name=(?:"[^"]*"|'[^']*'|\S+)\s+)?/i, '').trim();
      const hasTriggerAhead = parts.slice(i + 1).some(p => /^\/(?:trigger|gen|continue)\b/i.test(p.trim()));
      if (hasTriggerAhead) pendingInput = txt;
      else doSend(txt);
      lastRes = txt;
    } else if (/^\/setinput\s+/i.test(c)) {
      pendingInput = c.replace(/^\/setinput\s+/i, '').trim();
      if (typeof inputEl !== 'undefined' && inputEl) inputEl.value = pendingInput;
      lastRes = pendingInput;
    } else if (/^\/(?:trigger|gen|continue)\b/i.test(c)) {
      if (pendingInput) {
        const txt = pendingInput;
        pendingInput = '';
        doSend(txt);
        lastRes = txt;
      } else if (!alreadySent) {
        const txt = (typeof inputEl !== 'undefined' && inputEl && inputEl.value.trim()) || '开始';
        doSend(txt);
        lastRes = txt;
      }
    } else if (/^\/swipes?\s+(\d+)/i.test(c)) {
      const m = c.match(/^\/swipes?\s+(\d+)/i);
      const idx = m ? parseInt(m[1], 10) : 0;
      const alts = Array.isArray(cfg.alternateGreetings) ? cfg.alternateGreetings : [];
      const nextText = idx === 0 ? (curAg && curAg.firstMes ? curAg.firstMes : '') : (alts[idx - 1] || '');
      if (nextText && currentId) {
        updateGreetingMessageZero(nextText);
      }
      lastRes = nextText;
    } else if (/^\/setvar\s+/i.test(c)) {
      const m = c.match(/^\/setvar\s+key=([^\s]+)\s+([\s\S]+)$/i);
      if (m) { const o = {}; o[m[1]] = m[2]; saveSessionVars(o, false); lastRes = m[2]; }
    } else if (/^\/getvar\s+/i.test(c)) {
      const k = c.replace(/^\/getvar\s+/i, '').trim();
      lastRes = (currentSessionVars && currentSessionVars[k] !== undefined) ? String(currentSessionVars[k]) : '';
    } else if (/^\/(?:cut|del|delete)\s+(\d+)/i.test(c)) {
      const m = c.match(/^\/(?:cut|del|delete)\s+(\d+)/i);
      const cutIdx = m ? parseInt(m[1], 10) : 0;
      if (currentId && Number.isFinite(cutIdx)) {
        try {
          await fetch(API + '/agents/' + encodeURIComponent(currentId) + '/messages/batch_delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: currentSessionId || '', indices: [cutIdx] })
          });
          const targetNode = chatEl && chatEl.querySelector ? chatEl.querySelector('.msg[data-msg-idx="' + cutIdx + '"]') : null;
          if (targetNode) targetNode.remove();
          else if (cutIdx === 0) {
            const firstAi = chatEl && chatEl.querySelector ? chatEl.querySelector('.msg.ai:not(.streaming-bare)') : null;
            if (firstAi) firstAi.remove();
          }
        } catch (e) {}
      }
      lastRes = '';
    } else if (/^\/echo\s+/i.test(c)) {
      const msg = c.replace(/^\/echo\s+/i, '').trim();
      if (typeof showToast === 'function' && msg) showToast(msg);
      lastRes = msg;
    } else if (c[0] !== '/') {
      const hasTriggerAhead = parts.slice(i + 1).some(p => /^\/(?:trigger|gen|continue)\b/i.test(p.trim()));
      if (hasTriggerAhead) pendingInput = c;
      else doSend(c);
      lastRes = c;
    }
  }
  return Promise.resolve(lastRes);
}

window.__tavernDiagLogs = window.__tavernDiagLogs || [];
function pushTavernDiag(src, msg) {
  try {
    const d = new Date();
    const pad = n => (n < 10 ? '0' + n : '' + n);
    const ts = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    const line = '[' + ts + '][' + String(src || 'sys') + '] ' + String(msg || '').slice(0, 600);
    window.__tavernDiagLogs.push(line);
    if (window.__tavernDiagLogs.length > 80) window.__tavernDiagLogs.shift();
    const pre = $('tavernDiagPre');
    if (pre) pre.textContent = window.__tavernDiagLogs.join('\n') || '暂无脚本诊断记录';
  } catch (e) {}
}

function ensureStHostAnchors() {
  if (document.getElementById('stHostAnchors')) return;
  const wrap = document.createElement('div');
  wrap.id = 'stHostAnchors';
  wrap.style.cssText = 'position:fixed;right:12px;bottom:84px;z-index:880;display:flex;flex-direction:column;align-items:flex-end;gap:6px;pointer-events:none;';
  ['sheld', 'extensionsMenu', 'leftSendForm', 'top-settings-holder'].forEach(id => {
    if (!document.getElementById(id)) {
      const el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'pointer-events:auto;';
      wrap.appendChild(el);
    }
  });
  if (document.body) document.body.appendChild(wrap);
}

function getHostTavernHelperApi() {
  installHostJQueryIfNeeded();
  ensureStHostAnchors();
  const curAg = agents.find(x => x.id === currentId);
  const cfg = curAg && curAg.cardConfig ? curAg.cardConfig : {};
  const charName = (curAg && curAg.name) || '小助手';
  const cloneV = () => { try { return JSON.parse(JSON.stringify(currentSessionVars || {})); } catch (e) { return Object.assign({}, currentSessionVars || {}); } };
  const getBoundWb = () => {
    if (typeof worldbooks === 'undefined' || !Array.isArray(worldbooks)) return [];
    const out = [];
    worldbooks.forEach(w => {
      if (!w) return;
      const isBound = (curAg && w.boundAgentId === curAg.id) || (Array.isArray(cfg.worldbookIds) && cfg.worldbookIds.indexOf(w.id) >= 0);
      if (!isBound) return;
      const ents = Array.isArray(w.entries) ? w.entries : [];
      ents.forEach((en, idx) => {
        if (!en) return;
        out.push({
          uid: en.id || idx,
          name: en.title || ('条目 ' + (idx + 1)),
          content: en.content || '',
          enabled: en.enabled !== false,
          strategy: { type: en.alwaysOn !== false ? 'constant' : 'selective', keys: String(en.keywords || '').split(/[,，]/).filter(Boolean) },
          position: { type: en.position || 'after_char', depth: en.insertDepth !== undefined ? Number(en.insertDepth) : 4, order: en.order !== undefined ? Number(en.order) : 100 },
          probability: en.probability !== undefined ? Number(en.probability) : 100,
          world: w.name || ''
        });
      });
    });
    return out;
  };
  const hostEv = window.__helperTavernEv || (window.__helperTavernEv = {});
  const scriptButtons = window.__helperScriptButtons || (window.__helperScriptButtons = []);
  const dispatchChat = (txt) => {
    if (!txt) return;
    if (typeof inputEl !== 'undefined' && inputEl && typeof send === 'function') {
      inputEl.value = String(txt);
      send();
    }
  };
  const getScriptBtnSlot = () => {
    const sf = $('send_form');
    if (!sf) return null;
    let slot = document.getElementById('helperScriptBtns');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'helperScriptBtns';
      slot.style.cssText = 'display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;';
      sf.appendChild(slot);
    }
    return slot;
  };
  const renderScriptButtonsBar = () => {
    const w = getScriptBtnSlot();
    if (!w) return;
    const vis = scriptButtons.filter(b => b && b.visible !== false && b.name);
    if (!vis.length) { w.innerHTML = ''; return; }
    w.innerHTML = '';
    vis.forEach(b => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tavern-fab-btn';
      btn.textContent = String(b.name).slice(0, 8);
      btn.addEventListener('click', () => {
        const evName = 'button_' + String(b.name);
        api.eventEmit(evName);
        const runner = document.getElementById('tavernHelperRunner');
        if (runner && runner.contentWindow) {
          try { runner.contentWindow.postMessage({ type: 'helper_fire_event', event: evName }, '*'); } catch (e) {}
        }
      });
      w.appendChild(btn);
    });
    w.style.display = 'flex';
  };
  const buildStPresetObj = () => {
    if (!(cfg.presetId && typeof presets !== 'undefined' && Array.isArray(presets))) return null;
    const ps = presets.find(x => x.id === cfg.presetId);
    if (!ps) return null;
    const rawMods = Array.isArray(ps.prompts) ? ps.prompts : [];
    return {
      name: ps.name || '',
      settings: { temperature: ps.temperature !== undefined ? ps.temperature : 1.0, top_p: ps.topP !== undefined ? ps.topP : 1.0, max_tokens: ps.maxTokens || 0 },
      prompts: rawMods.map((m, idx) => ({
        id: m.id || ('m_' + idx),
        identifier: m.id || ('m_' + idx),
        name: m.name || ('模块 ' + (idx + 1)),
        role: m.role || 'system',
        enabled: m.enabled !== false,
        content: m.content || '',
        position: { type: m.position === 'depth' ? 'in_chat' : 'relative', depth: m.depth !== undefined ? Number(m.depth) : 4, order: idx }
      })),
      extensions: {}
    };
  };
  const api = {
    triggerSlash: execHostSlashCommands,
    triggerSlashWithResult: execHostSlashCommands,
    executeSlashCommandsWithOptions: execHostSlashCommands,
    executeSlashCommands: execHostSlashCommands,
    STscript: execHostSlashCommands,
    sendMessage: dispatchChat,
    getVariables: cloneV,
    getAllVariables: cloneV,
    replaceVariables: function(o) { saveSessionVars((o && typeof o === 'object') ? o : {}, true); },
    insertOrAssignVariables: function(o) { saveSessionVars((o && typeof o === 'object') ? o : {}, false); return cloneV(); },
    insertVariables: function(o) {
      if (o && typeof o === 'object') {
        const patch = {};
        Object.keys(o).forEach(k => { if (currentSessionVars[k] === undefined) patch[k] = o[k]; });
        saveSessionVars(patch, false);
      }
      return cloneV();
    },
    updateVariablesWith: function(fn) {
      const c = cloneV();
      const r = typeof fn === 'function' ? fn(c) : c;
      if (r && typeof r.then === 'function') {
        return r.then(nv => { saveSessionVars(nv || c, true); return cloneV(); });
      }
      saveSessionVars(r || c, true);
      return cloneV();
    },
    deleteVariable: function(path) {
      let ok = false;
      if (path && currentSessionVars[path] !== undefined) {
        const copy = cloneV(); delete copy[path]; ok = true; saveSessionVars(copy, true);
      }
      return { variables: cloneV(), delete_occurred: ok };
    },
    getChatMessages: function() {
      const msgs = [];
      const alts = Array.isArray(cfg.alternateGreetings) ? cfg.alternateGreetings : [];
      const first = (curAg && curAg.firstMes) ? String(curAg.firstMes) : (alts[0] || '');
      const swipes = [];
      if (curAg && curAg.firstMes) swipes.push(String(curAg.firstMes));
      alts.forEach(g => { if (g !== undefined && g !== null) swipes.push(String(g)); });
      if (first || swipes.length) {
        msgs.push({
          message_id: 0,
          name: charName,
          role: 'assistant',
          is_user: false,
          message: first,
          swipes: swipes.length ? swipes : [first],
          swipe_id: 0,
          data: cloneV()
        });
      }
      return msgs;
    },
    getLastMessageId: function() { return 0; },
    getCurrentMessageId: function() { return 0; },
    setChatMessage: function(a, b, c) {
      const alts = Array.isArray(cfg.alternateGreetings) ? cfg.alternateGreetings : [];
      let nextText = typeof a === 'string' ? a : (a && a.message ? String(a.message) : '');
      const swIdx = typeof a === 'string' ? (c && c.swipe_id) : (a && a.swipe_id);
      if (!nextText && swIdx !== undefined && swIdx !== null) {
        const idx = Number(swIdx);
        if (idx === 0 && curAg && curAg.firstMes) nextText = curAg.firstMes;
        else if (idx > 0 && alts[idx - 1]) nextText = alts[idx - 1];
      }
      if (nextText && currentId && currentSessionId) {
        updateGreetingMessageZero(nextText);
      }
    },
    setChatMessages: function(list) { if (Array.isArray(list) && list[0]) api.setChatMessage(list[0]); },
    createChatMessages: function(list) { if (Array.isArray(list) && list[0] && list[0].message) dispatchChat(list[0].message); },
    generate: function(opts) { dispatchChat((opts && opts.user_input) ? opts.user_input : '开始'); },
    getWorldbook: function() { return Promise.resolve(getBoundWb()); },
    getLorebookEntries: function() { return Promise.resolve(getBoundWb()); },
    getCharWorldbookNames: function() {
      const p = (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks)) ? worldbooks.find(w => curAg && w.boundAgentId === curAg.id) : null;
      const extras = (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks) && Array.isArray(cfg.worldbookIds))
        ? worldbooks.filter(w => w && cfg.worldbookIds.indexOf(w.id) >= 0 && (!p || w.id !== p.id)).map(w => w.name)
        : [];
      return { primary: p ? p.name : null, additional: extras };
    },
    getWorldbookNames: function() {
      if (typeof worldbooks === 'undefined' || !Array.isArray(worldbooks)) return [];
      return worldbooks.filter(w => w && (!w.boundSessionId || !currentSessionId || w.boundSessionId === currentSessionId)).map(w => w.name).filter(Boolean);
    },
    createWorldbook: async function(bookName, rawEntries) {
      const name = String(bookName || '').trim() || (charName + ' · 开局人物设定');
      const mapEntry = (en, idx) => {
        const keys = (en && en.strategy && Array.isArray(en.strategy.keys)) ? en.strategy.keys.join(', ')
          : (Array.isArray(en && en.keys) ? en.keys.join(', ') : String((en && en.keywords) || ''));
        const alwaysOn = (en && en.alwaysOn !== undefined) ? !!en.alwaysOn
          : ((en && en.strategy && en.strategy.type) ? (en.strategy.type === 'constant')
          : (en && en.type ? (en.type === 'constant') : (en && en.constant !== undefined ? !!en.constant : true)));
        const rawPos = (en && en.position && typeof en.position === 'object') ? (en.position.type || 'after_char') : (en && en.position ? String(en.position) : 'after_char');
        const posLow = rawPos.trim().toLowerCase();
        const pos = (posLow === 'before_character_definition' || posLow === 'before_char_defs' || posLow === 'before') ? 'before_char'
          : ((posLow === 'after_character_definition' || posLow === 'after_char_defs' || posLow === 'after') ? 'after_char'
          : ((posLow === 'in_chat' || posLow === 'depth') ? 'at_depth' : posLow));
        return {
          id: (en && en.id) ? String(en.id) : ((en && en.uid !== undefined) ? String(en.uid) : ('e_' + Date.now() + '_' + idx)),
          title: String((en && (en.name || en.comment || en.title)) || ('条目 ' + (idx + 1))),
          keywords: keys,
          alwaysOn: alwaysOn,
          enabled: en ? (en.enabled !== false) : true,
          position: pos,
          insertDepth: (en && en.position && en.position.depth !== undefined) ? Number(en.position.depth) : 4,
          order: (en && en.position && en.position.order !== undefined) ? Number(en.position.order) : ((en && en.order !== undefined) ? Number(en.order) : (100 + idx)),
          probability: (en && en.probability !== undefined) ? Number(en.probability) : 100,
          content: String((en && en.content) || '')
        };
      };
      const entries = Array.isArray(rawEntries) ? rawEntries.map(mapEntry) : [];
      const existing = (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks)) ? worldbooks.find(w => w && w.name === name) : null;
      try {
        let saved = null;
        if (existing) {
          const r = await fetch(API + '/worldbooks/' + encodeURIComponent(existing.id), {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, source: 'tavern', boundAgentId: currentId || existing.boundAgentId || '', entries })
          });
          if (r.ok) saved = await r.json();
        } else {
          const r = await fetch(API + '/worldbooks', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, source: 'tavern', boundAgentId: currentId || '', entries })
          });
          if (r.ok) saved = await r.json();
        }
        const newId = saved && (saved.id || (saved.worldbook && saved.worldbook.id));
        if (newId && curAg) {
          const nextCfg = Object.assign({}, curAg.cardConfig || {});
          const ids = Array.isArray(nextCfg.worldbookIds) ? nextCfg.worldbookIds.slice() : [];
          if (ids.indexOf(newId) < 0) ids.push(newId);
          nextCfg.worldbookIds = ids;
          curAg.cardConfig = nextCfg;
          await fetch(API + '/agents/' + encodeURIComponent(curAg.id) + '/config', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(nextCfg)
          });
        }
        if (typeof loadRoleResources === 'function') await loadRoleResources();
        if (typeof showToast === 'function' && entries.length > 0) {
          if (window.__wbToastTimer) clearTimeout(window.__wbToastTimer);
          const _wbN = name, _wbC = entries.length;
          window.__wbToastTimer = setTimeout(() => { showToast('已更新世界书「' + _wbN + '」（' + _wbC + ' 条）'); }, 350);
        }
        pushTavernDiag('worldbook', '创建/更新世界书: ' + name + ' (' + entries.length + ' 条)');
        return true;
      } catch (e) {
        pushTavernDiag('worldbook', '写入失败: ' + ((e && e.message) || e));
        return false;
      }
    },
    createOrReplaceWorldbook: function(bookName, entries) { return api.createWorldbook(bookName, entries); },
    replaceWorldbook: function(bookName, entries) { return api.createWorldbook(bookName, entries); },
    setLorebookEntries: function(bookName, entries) { return api.createWorldbook(bookName, entries); },
    createWorldbookEntries: async function(bookName, newEntries) {
      const name = String(bookName || '').trim() || (charName + ' · 开局人物设定');
      const incoming = Array.isArray(newEntries) ? newEntries : (newEntries ? [newEntries] : []);
      const mapped = incoming.map((en, idx) => {
        const keys = (en && en.strategy && Array.isArray(en.strategy.keys)) ? en.strategy.keys.join(', ')
          : (Array.isArray(en && en.keys) ? en.keys.join(', ') : String((en && en.keywords) || ''));
        const alwaysOn = (en && en.alwaysOn !== undefined) ? !!en.alwaysOn
          : ((en && en.strategy && en.strategy.type) ? (en.strategy.type === 'constant')
          : (en && en.type ? (en.type === 'constant') : (en && en.constant !== undefined ? !!en.constant : true)));
        const rawPos = (en && en.position && typeof en.position === 'object') ? (en.position.type || 'after_char') : (en && en.position ? String(en.position) : 'after_char');
        const posLow = rawPos.trim().toLowerCase();
        const pos = (posLow === 'before_character_definition' || posLow === 'before_char_defs' || posLow === 'before') ? 'before_char'
          : ((posLow === 'after_character_definition' || posLow === 'after_char_defs' || posLow === 'after') ? 'after_char'
          : ((posLow === 'in_chat' || posLow === 'depth') ? 'at_depth' : posLow));
        return {
          title: String((en && (en.name || en.comment || en.title)) || ('条目 ' + (idx + 1))),
          keywords: keys,
          alwaysOn: alwaysOn,
          enabled: en ? (en.enabled !== false) : true,
          position: pos,
          insertDepth: (en && en.position && en.position.depth !== undefined) ? Number(en.position.depth) : 4,
          order: (en && en.position && en.position.order !== undefined) ? Number(en.position.order) : ((en && en.order !== undefined) ? Number(en.order) : (100 + idx)),
          probability: (en && en.probability !== undefined) ? Number(en.probability) : 100,
          content: String((en && en.content) || '')
        };
      });
      try {
        const r = await fetch(API + '/worldbooks/upsert_entry', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name,
            source: 'tavern',
            boundAgentId: currentId || '',
            boundSessionId: currentSessionId || '',
            entries: mapped
          })
        });
        const res = r.ok ? await r.json() : null;
        if (typeof loadRoleResources === 'function') await loadRoleResources();
        const cnt = (res && res.worldbook && Array.isArray(res.worldbook.entries)) ? res.worldbook.entries.length : mapped.length;
        if (typeof showToast === 'function' && cnt > 0) {
          if (window.__wbToastTimer) clearTimeout(window.__wbToastTimer);
          const _wbN = name, _wbC = cnt;
          window.__wbToastTimer = setTimeout(() => { showToast('已绑定本会话世界书「' + _wbN + '」（' + _wbC + ' 条）'); }, 350);
        }
        return !!r.ok;
      } catch (e) {
        return false;
      }
    },
    getLorebooks: function() { return Promise.resolve(api.getWorldbookNames()); },
    createLorebook: function(bookName) { return api.createWorldbookEntries(bookName, []); },
    createLorebookEntry: function(bookName, entry) { return api.createWorldbookEntries(bookName, entry ? [entry] : []); },
    createLorebookEntries: function(bookName, entries) { return api.createWorldbookEntries(bookName, entries); },
    updateWorldbookWith: async function(bookName, updater) {
      const list = await api.getWorldbook(bookName);
      const next = typeof updater === 'function' ? await updater(list) : list;
      await api.createWorldbook(bookName, Array.isArray(next) ? next : list);
      return next;
    },
    deleteWorldbook: async function(bookName) {
      const existing = (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks)) ? worldbooks.find(w => w && w.name === String(bookName || '').trim()) : null;
      if (!existing) return false;
      await fetch(API + '/worldbooks/' + encodeURIComponent(existing.id), { method: 'DELETE' });
      if (typeof loadRoleResources === 'function') await loadRoleResources();
      return true;
    },
    rebindCharWorldbooks: async function(namesObj) {
      if (!namesObj || !curAg) return false;
      const wanted = [];
      if (namesObj.primary) wanted.push(String(namesObj.primary));
      if (Array.isArray(namesObj.additional)) namesObj.additional.forEach(n => wanted.push(String(n)));
      const ids = [];
      if (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks)) {
        worldbooks.forEach(w => { if (w && wanted.indexOf(w.name) >= 0 && ids.indexOf(w.id) < 0) ids.push(w.id); });
      }
      const nextCfg = Object.assign({}, curAg.cardConfig || {}, { worldbookIds: ids });
      curAg.cardConfig = nextCfg;
      await fetch(API + '/agents/' + encodeURIComponent(curAg.id) + '/config', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextCfg)
      });
      return true;
    },
    getPreset: function() { return buildStPresetObj(); },
    updatePresetWith: function(name, fn) {
      const p = buildStPresetObj() || { prompts: [], settings: {}, extensions: {} };
      if (typeof fn === 'function') fn(p);
      return p;
    },
    setPreset: function() { return true; },
    replacePreset: function() { return true; },
    getLoadedPresetName: function() { const p = buildStPresetObj(); return p ? p.name : ''; },
    getScriptId: function() { return 'helper_script_0'; },
    getScriptButtons: function() { return scriptButtons.slice(); },
    replaceScriptButtons: function(btns) {
      scriptButtons.length = 0;
      if (Array.isArray(btns)) btns.forEach(b => { if (b) scriptButtons.push(b); });
      renderScriptButtonsBar();
      return scriptButtons.slice();
    },
    getButtonEvent: function(name) { return 'button_' + String(name || ''); },
    eventOnButton: function(name, fn) { api.eventOn('button_' + String(name || ''), fn); },
    eventOn: function(n, fn) { (hostEv[n] = hostEv[n] || []).push(fn); },
    eventOnce: function(n, fn) { const wrap = function() { fn.apply(null, arguments); api.eventRemoveListener(n, wrap); }; api.eventOn(n, wrap); },
    eventRemoveListener: function(n, fn) { if (hostEv[n]) hostEv[n] = hostEv[n].filter(x => x !== fn); },
    eventEmit: function(n) { const a = Array.prototype.slice.call(arguments, 1); (hostEv[n] || []).forEach(fn => { try { fn.apply(null, a); } catch (e) {} }); },
    waitGlobalInitialized: function(name) { return Promise.resolve(window[name] || {}); },
    registerMacroLike: function() {},
    unregisterMacroLike: function() {},
    errorCatched: function(fn) { return function() { try { return fn.apply(this, arguments); } catch (e) { pushTavernDiag('errorCatched', e && e.message || e); } }; },
    substParams: function(str) { return String(str || '').replace(/\{\{char\}\}/gi, charName).replace(/\{\{user\}\}/gi, '用户'); },
    mountFloatingButton: function(label, html) {
      const w = getScriptBtnSlot();
      if (!w) return;
      w.innerHTML = '';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tavern-fab-btn';
      btn.textContent = String(label || '菜单').slice(0, 6);
      btn.addEventListener('click', () => {
        if (html && typeof openDailyCodePreview === 'function') openDailyCodePreview(html, 'html', String(label || '面板'));
      });
      w.appendChild(btn);
      w.style.display = 'flex';
    }
  };
  window.TavernHelper = api;
  window.Mvu = { getAllVariables: api.getAllVariables };
  if (!window.extension_settings || typeof window.extension_settings !== 'object') {
    try {
      const savedExt = localStorage.getItem('helper_st_ext_settings');
      window.extension_settings = savedExt ? JSON.parse(savedExt) : {};
    } catch (e) { window.extension_settings = {}; }
  }
  const buildChatCompletionSettings = function() {
    if (!(cfg.presetId && typeof presets !== 'undefined' && Array.isArray(presets))) return null;
    const ps = presets.find(x => x.id === cfg.presetId);
    if (!ps) return null;
    const rawMods = Array.isArray(ps.prompts) ? ps.prompts : [];
    return {
      preset_settings_openai: ps.name || '',
      openai_max_context: ps.maxTokens || 128000,
      prompts: rawMods.map((m, idx) => ({
        identifier: m.id || ('m_' + idx),
        name: m.name || ('模块 ' + (idx + 1)),
        role: m.role || 'system',
        content: m.content || '',
        enabled: m.enabled !== false,
        injection_position: m.position === 'depth' ? 1 : 0,
        injection_depth: m.depth !== undefined ? Number(m.depth) : 4
      })),
      prompt_order: [{
        character_id: 100001,
        order: rawMods.map((m, idx) => ({
          identifier: m.id || ('m_' + idx),
          enabled: m.enabled !== false
        }))
      }]
    };
  };
  const liveCcSettings = buildChatCompletionSettings();
  const saveExtSettings = function() {
    try { localStorage.setItem('helper_st_ext_settings', JSON.stringify(window.extension_settings || {})); } catch (e) {}
    try {
      if (liveCcSettings && Array.isArray(liveCcSettings.prompt_order) && liveCcSettings.prompt_order[0] && cfg.presetId && typeof presets !== 'undefined') {
        const ps = presets.find(x => x.id === cfg.presetId);
        if (ps && Array.isArray(ps.prompts)) {
          const ordMap = {};
          (liveCcSettings.prompt_order[0].order || []).forEach(it => { if (it && it.identifier) ordMap[it.identifier] = !!it.enabled; });
          let changed = false;
          ps.prompts.forEach((m, idx) => {
            const id = m.id || ('m_' + idx);
            if (ordMap[id] !== undefined && (m.enabled !== false) !== ordMap[id]) {
              m.enabled = ordMap[id];
              changed = true;
            }
          });
          if (changed) {
            fetch(API + '/presets/' + encodeURIComponent(ps.id), {
              method: 'PUT', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ prompts: ps.prompts })
            }).catch(() => {});
          }
        }
      }
    } catch (e) {}
  };
  if (!window.chat_metadata || typeof window.chat_metadata !== 'object') window.chat_metadata = {};
  const stEvents = window.tavern_events || { APP_READY: 'app_ready', MESSAGE_SENT: 'message_sent', MESSAGE_RECEIVED: 'message_received', MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped', CHAT_CHANGED: 'chat_id_changed', PRESET_CHANGED: 'preset_changed', CHARACTER_MESSAGE_RENDERED: 'character_message_rendered', USER_MESSAGE_RENDERED: 'user_message_rendered', OAI_PRESET_CHANGED_AFTER: 'oai_preset_changed_after', SETTINGS_UPDATED: 'settings_updated' };
  window.SillyTavern = {
    extensionSettings: window.extension_settings,
    getContext: function() {
      return {
        mainApi: 'openai',
        name1: '用户',
        name2: charName,
        chatId: currentSessionId || 'default',
        getCurrentChatId: function() { return currentSessionId || 'default'; },
        chat: api.getChatMessages(),
        chatMetadata: window.chat_metadata,
        characters: [{ name: charName, data: { name: charName, extensions: {} } }],
        characterId: 100001,
        variables: cloneV(),
        extensionSettings: window.extension_settings,
        chatCompletionSettings: liveCcSettings || buildChatCompletionSettings() || { preset_settings_openai: '', prompts: [], prompt_order: [] },
        saveSettingsDebounced: saveExtSettings,
        saveMetadataDebounced: function() {},
        saveMetadata: function() { return Promise.resolve(); },
        saveChat: function() { return Promise.resolve(); },
        getTokenCountAsync: function(txt) { return Promise.resolve(Math.ceil(String(txt || '').length / 3)); },
        getTokenizerModel: function() { return 'cl100k_base'; },
        executeSlashCommandsWithOptions: execHostSlashCommands,
        executeSlashCommands: execHostSlashCommands,
        triggerSlash: execHostSlashCommands,
        registerMacro: function() {},
        eventTypes: stEvents,
        event_types: stEvents,
        eventSource: { on: api.eventOn, once: api.eventOnce, emit: api.eventEmit, removeListener: api.eventRemoveListener }
      };
    }
  };
  window.tavern_events = { APP_READY: 'app_ready', MESSAGE_SENT: 'message_sent', MESSAGE_RECEIVED: 'message_received', MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped', CHAT_CHANGED: 'chat_id_changed', PRESET_CHANGED: 'preset_changed', CHARACTER_MESSAGE_RENDERED: 'character_message_rendered', USER_MESSAGE_RENDERED: 'user_message_rendered' };
  window.iframe_events = { MESSAGE_IFRAME_RENDER_STARTED: 'message_iframe_render_started', MESSAGE_IFRAME_RENDER_ENDED: 'message_iframe_render_ended', GENERATION_ENDED: 'js_generation_ended' };
  window.triggerSlash = execHostSlashCommands;
  window.triggerSlashWithResult = execHostSlashCommands;
  window.executeSlashCommandsWithOptions = execHostSlashCommands;
  window.executeSlashCommands = execHostSlashCommands;
  window.STscript = execHostSlashCommands;
  window.eventOn = api.eventOn; window.eventOnce = api.eventOnce; window.eventEmit = api.eventEmit;
  window.getButtonEvent = api.getButtonEvent; window.eventOnButton = api.eventOnButton;
  window.getScriptId = api.getScriptId; window.getScriptButtons = api.getScriptButtons; window.replaceScriptButtons = api.replaceScriptButtons;
  window.waitGlobalInitialized = api.waitGlobalInitialized; window.errorCatched = api.errorCatched;
  window.getVariables = api.getVariables; window.getAllVariables = api.getAllVariables;
  window.insertOrAssignVariables = api.insertOrAssignVariables; window.replaceVariables = api.replaceVariables;
  window.updateVariablesWith = api.updateVariablesWith; window.getChatMessages = api.getChatMessages;
  window.getWorldbook = api.getWorldbook; window.getLorebookEntries = api.getLorebookEntries;
  window.getWorldbookNames = api.getWorldbookNames; window.getLorebooks = api.getLorebooks; window.createWorldbook = api.createWorldbook; window.createLorebook = api.createLorebook; window.createLorebookEntry = api.createLorebookEntry; window.createLorebookEntries = api.createLorebookEntries; window.createWorldbookEntries = api.createWorldbookEntries; window.setLorebookEntries = api.setLorebookEntries; window.createOrReplaceWorldbook = api.createOrReplaceWorldbook; window.createWorldbookEntries = api.createWorldbookEntries; window.createLorebookEntries = api.createLorebookEntries; window.updateWorldbookWith = api.updateWorldbookWith; window.replaceWorldbook = api.replaceWorldbook; window.setLorebookEntries = api.setLorebookEntries; window.rebindCharWorldbooks = api.rebindCharWorldbooks; window.deleteWorldbook = api.deleteWorldbook;
  window.getPreset = api.getPreset; window.updatePresetWith = api.updatePresetWith;
  return api;
}

let _mountRunnerTimer = null;
function teardownTavernRuntime(destroyCatGod) {
  try {
    if (_mountRunnerTimer) { clearTimeout(_mountRunnerTimer); _mountRunnerTimer = null; }
    const old = document.getElementById('tavernHelperRunner');
    if (old) { try { old.srcdoc = ''; } catch (e) {} old.remove(); }
    if (chatEl && chatEl.querySelectorAll) {
      chatEl.querySelectorAll('iframe').forEach(fr => { try { fr.srcdoc = ''; } catch (e) {} });
    }
    window.__helperTavernEv = {};
    window.__helperScriptButtons = [];
    if (destroyCatGod && window.CatGodOracle) {
      try { if (typeof window.CatGodOracle.destroy === 'function') window.CatGodOracle.destroy(); } catch (e) {}
      try { delete window.CatGodOracle; } catch (e) { window.CatGodOracle = undefined; }
      ['catgod-oracle-global-style', 'catgod-oracle-qrbar', 'catgod-oracle-qr-button'].forEach(id => {
        const el = document.getElementById(id); if (el) el.remove();
      });
    }
  } catch (e) {}
}

function mountTavernHelperScripts() {
  if (_mountRunnerTimer) { clearTimeout(_mountRunnerTimer); _mountRunnerTimer = null; }
  _mountRunnerTimer = setTimeout(async () => {
    if (window.__restoreStPrefsPromise) { try { await window.__restoreStPrefsPromise; } catch (e) {} }
    _doMountTavernHelperScripts();
  }, 280);
}

function _doMountTavernHelperScripts() {
  _mountRunnerTimer = null;
  const api = getHostTavernHelperApi();
  const old = document.getElementById('tavernHelperRunner');
  if (old) { try { old.srcdoc = ''; } catch (e) {} old.remove(); }
  const scripts = collectActiveHelperScripts();
  const hasCatGod = scripts.some(s => s && String(s.content || '').indexOf('CatGodOracle') >= 0);
  if (!hasCatGod && window.CatGodOracle) {
    try { if (typeof window.CatGodOracle.destroy === 'function') window.CatGodOracle.destroy(); } catch (e) {}
    try { delete window.CatGodOracle; } catch (e) { window.CatGodOracle = undefined; }
    ['catgod-oracle-global-style', 'catgod-oracle-qrbar', 'catgod-oracle-qr-button'].forEach(id => {
      const el = document.getElementById(id); if (el) el.remove();
    });
  }
  if (!scripts.length) {
    pushTavernDiag('runner', '当前角色/预设无可运行脚本');
    return;
  }
  pushTavernDiag('runner', '开始挂载 ' + scripts.length + ' 个脚本: ' + scripts.map(s => s.name || s.id).join(', '));
  const fr = document.createElement('iframe');
  fr.id = 'tavernHelperRunner';
  fr.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals');
  fr.style.cssText = 'position:fixed;width:0;height:0;border:none;opacity:0;pointer-events:none;';
  window.__loadedHelperScriptKeys = window.__loadedHelperScriptKeys || {};
  const runScripts = scripts.filter(s => {
    if (!s || !s.content) return false;
    const code = String(s.content);
    if (window.CatGodOracle && typeof window.CatGodOracle.ensureMounted === 'function' && code.indexOf('CatGodOracle') >= 0) {
      return false;
    }
    // Single-instance dedupe for remote CDN widget/MVU loaders so switching cards never stacks duplicate timers/observers
    const isRemoteLoader = /https?:\/\/(?:testingcf\.jsdelivr\.net|cdn\.daoyuan\.mayuworld\.com|raw\.githubusercontent\.com|jnai2d9kgnbs6xzx5c\.com)/i.test(code) && code.length < 12000;
    if (isRemoteLoader) {
      const sig = String(s.name || '') + ':' + code.length + ':' + code.slice(0, 80);
      if (window.__loadedHelperScriptKeys[sig]) return false;
      window.__loadedHelperScriptKeys[sig] = true;
    }
    return true;
  });
  if (window.CatGodOracle && typeof window.CatGodOracle.close === 'function') { try { window.CatGodOracle.close(); } catch (e) {} }
  if (window.CatGodOracle && typeof window.CatGodOracle.ensureMounted === 'function') {
    try { api.eventEmit('chat_id_changed'); api.eventEmit('oai_preset_changed_after'); window.CatGodOracle.ensureMounted(); } catch (e) {}
  }
  if (!runScripts.length) return;
  const combined = runScripts.map((sc, idx) => {
    const scName = JSON.stringify(String(sc.name || ('script_' + idx)));
    const code = String(sc.content || '').replace(/<\/script>/gi, '<\\/script>');
    const isEsm = /^\s*(?:import|export)\b/m.test(code);
    const hasAwait = /\bawait\b/.test(code);
    if (isEsm) {
      return '<script type="module">\n' + code + '\n<\/script>';
    }
    if (hasAwait) {
      return '<script>(async function(){try{\n' + code + '\n}catch(e){window.parent&&window.parent.postMessage({type:"helper_diag_log",src:' + scName + ',msg:(e&&e.stack)||String(e)},"*");}})();<\/script>';
    }
    return '<script>try{\n' + code + '\n}catch(e){window.parent&&window.parent.postMessage({type:"helper_diag_log",src:' + scName + ',msg:(e&&e.stack)||String(e)},"*");}<\/script>';
  }).join('\n');
  const probe =
    '<script>(function(){window.addEventListener("message",function(ev){var d=ev&&ev.data;if(d&&d.type==="helper_fire_event"&&d.event&&window.eventEmit){window.eventEmit(d.event);}});setTimeout(function(){try{if(window.eventEmit)window.eventEmit("app_ready");}catch(e){}},80);function scan(){try{var els=document.querySelectorAll("button,[role=button],.fab,.floating-ball,[id*=ball],[id*=menu],[class*=float],[class*=ball],[class*=widget]");if(els.length&&window.TavernHelper){var b=els[0];var lbl=(b.textContent||b.getAttribute("title")||"面板").trim().slice(0,6)||"面板";window.TavernHelper.mountFloatingButton(lbl,document.documentElement.outerHTML);}}catch(e){}}setTimeout(scan,350);setTimeout(scan,1100);})();<\/script>';
  fr.srcdoc = buildLiveSrcDoc(combined + probe, 'html', 'helper_runner', true);
  document.body.appendChild(fr);
  setTimeout(() => { try { api.eventEmit('app_ready'); } catch (e) {} }, 150);
}

function filterStreamingTavernText(raw) {
  let s = String(raw || '');
  const hiddenTags = ['think_nya', 'report_nya', 'updatevariable', 'update', 'logic_check', 'battle_judge', 'data_block', 'options', 'summary', 'comment', 'thought', 'os'];
  for (let i = 0; i < hiddenTags.length; i++) {
    const t = hiddenTags[i];
    // Strip complete tag blocks
    s = s.replace(new RegExp('<' + t + '\\b[^>]*>[\\s\\S]*?<\\/' + t + '(?:~)?>', 'gi'), '');
    // Strip unclosed trailing tag block currently being streamed
    s = s.replace(new RegExp('<' + t + '\\b[^>]*>[\\s\\S]*$', 'i'), '');
  }
  s = s.replace(/<StatusPlaceHolderImpl\s*\/?>/gi, '');
  s = s.replace(/<\/?(?:think_nya|report_nya)~?>/gi, '');
  s = s.replace(/<!--\s*<\/think>\s*-->/gi, '');
  s = s.replace(/<\/?(?:game|story|content|narration|response)\b[^>]*>/gi, '');
  return s.trim();
}

function applyJsonPatchFromMessage(raw) {
  try {
    const src = String(raw || '');
    const m = src.match(/<JSONPatch>([\s\S]*?)<\/JSONPatch>/i);
    if (!m) return;
    const ops = JSON.parse(m[1].trim());
    if (!Array.isArray(ops) || !ops.length) return;
    const sig = m[1].trim().slice(0, 180) + ':' + ops.length;
    window.__appliedPatchSigs = window.__appliedPatchSigs || {};
    const k = (currentId || '') + '::' + (currentSessionId || '') + '::' + sig;
    if (window.__appliedPatchSigs[k]) return;
    window.__appliedPatchSigs[k] = true;
    const root = (currentSessionVars && typeof currentSessionVars === 'object') ? currentSessionVars : (currentSessionVars = {});
    const targetRoot = (root.stat_data && typeof root.stat_data === 'object') ? root.stat_data : (root.stat_data = {});
    const setByPath = (base, pathStr, op, val) => {
      const parts = String(pathStr || '').replace(/^\/+/, '').split('/').filter(Boolean).map(p => p.replace(/~1/g, '/').replace(/~0/g, '~'));
      if (!parts.length) return;
      let cur = base;
      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
        if (cur[seg] === undefined || cur[seg] === null || typeof cur[seg] !== 'object') {
          cur[seg] = (parts[i + 1] === '-' || /^\d+$/.test(parts[i + 1])) ? [] : {};
        }
        cur = cur[seg];
      }
      const last = parts[parts.length - 1];
      if (op === 'remove') {
        if (Array.isArray(cur)) { const idx = parseInt(last, 10); if (!isNaN(idx)) cur.splice(idx, 1); }
        else delete cur[last];
      } else if (op === 'delta') {
        const prev = Number(cur[last]) || 0;
        cur[last] = prev + (Number(val) || 0);
      } else {
        if (Array.isArray(cur) && last === '-') cur.push(val);
        else cur[last] = val;
      }
    };
    ops.forEach(o => {
      if (!o || !o.path) return;
      const op = String(o.op || 'replace').toLowerCase();
      setByPath(targetRoot, o.path, op, o.value);
      setByPath(root, o.path, op, o.value);
    });
    if (typeof saveSessionVars === 'function') saveSessionVars();
  } catch (e) {}
}

function applyTavernRegex(text) {
  let out = String(text || '');
  // 容错修复：模型偶发漏写开头尖括号（如行首裸 UpdateVariable + 后文 </UpdateVariable>）
  out = out.replace(/(^|\n)[ \t]*(UpdateVariable|Update)[ \t]*\r?\n(?=[\s\S]*?(?:<Analysis\b|<JSONPatch\b|<\/\2>))/gi, '$1<$2>\n');
  if (/<JSONPatch>/i.test(out)) applyJsonPatchFromMessage(out);
  const scripts = [];
  const curAg = agents.find(x => x.id === currentId);
  const cfg = curAg && curAg.cardConfig ? curAg.cardConfig : null;
  if (cfg && Array.isArray(cfg.regexScripts)) {
    cfg.regexScripts.forEach(x => { if (x) scripts.push(x); });
  }
  if (cfg && cfg.presetId && typeof presets !== 'undefined' && Array.isArray(presets)) {
    const ps = presets.find(x => x.id === cfg.presetId);
    if (ps && Array.isArray(ps.regexScripts)) {
      ps.regexScripts.forEach(x => { if (x) scripts.push(x); });
    }
  }
  const hasStatusPlaceholderRx = scripts.some(sc => sc && !sc.disabled && String(sc.findRegex || '').indexOf('StatusPlaceHolderImpl') >= 0 && !(sc.promptOnly === true && sc.markdownOnly !== true) && String(sc.replaceString || '').trim().length > 0);
  if (hasStatusPlaceholderRx && /<(?:updatevariable|update)>/i.test(out) && out.indexOf('<StatusPlaceHolderImpl/>') < 0) {
    out = out + '\n<StatusPlaceHolderImpl/>';
  }
  for (let i = 0; i < scripts.length; i++) {
    try {
      const sc = scripts[i];
      if (!sc || sc.disabled) continue;
      if (sc.promptOnly === true && sc.markdownOnly !== true) continue;
      if (Array.isArray(sc.placement) && sc.placement.length) {
        const hasAi = sc.placement.some(p => Number(p) === 2);
        if (!hasAi) continue;
      }
      const find = String(sc.findRegex || '').trim();
      if (!find) continue;
      let re = null;
      const m = find.match(/^\/([\s\S]+)\/([gimsuy]*)$/);
      if (m) re = new RegExp(m[1], m[2] || 'g');
      else re = new RegExp(find, 'g');
      const repTpl = String(sc.replaceString || '');
      const trims = Array.isArray(sc.trimStrings) ? sc.trimStrings : [];
      out = out.replace(re, function() {
        let matched = arguments[0];
        for (let ti = 0; ti < trims.length; ti++) {
          if (trims[ti]) matched = matched.split(String(trims[ti])).join('');
        }
        let res = repTpl.replace(/\{\{match\}\}/g, matched);
        for (let gi = 1; gi < arguments.length - 2; gi++) {
          res = res.split('$' + gi).join(arguments[gi] !== undefined ? String(arguments[gi]) : '');
        }
        return res;
      });
    } catch (e) {}
  }
  return out;
}

function extractBalancedHtmlBlocks(text, blocks) {
  let out = String(text || '');
  out = out.replace(/(<!DOCTYPE\s+html[\s\S]*?<\/html>|<html\b[\s\S]*?<\/html>)/gi, function(match) {
    const idx = blocks.length;
    blocks.push({ lang: 'html', code: match, nativeLive: true, previewable: false });
    return '@@CODEBLOCK_' + idx + '@@';
  });

  const openRe = /(?:<(?:style|script|link)\b[^>]*>(?:[\s\S]*?<\/(?:style|script)>)?\s*)*<(div|section|main|article|details|svg|table)\b[^>]*>/gi;
  let result = '';
  let pos = 0;
  while (pos < out.length) {
    openRe.lastIndex = pos;
    const m = openRe.exec(out);
    if (!m) { result += out.slice(pos); break; }
    const start = m.index;
    const tag = m[1].toLowerCase();
    const matchedLead = m[0];
    const looksFrontend = /<(?:style|script)\b/i.test(matchedLead) || tag === 'svg' || /\b(?:style|class|id)\s*=/i.test(matchedLead);
    if (!looksFrontend) {
      result += out.slice(pos, openRe.lastIndex);
      pos = openRe.lastIndex;
      continue;
    }
    const tagScan = new RegExp('<(\\/?)' + tag + '\\b[^>]*>', 'gi');
    let depth = 1;
    tagScan.lastIndex = openRe.lastIndex;
    let endIdx = -1;
    let tm;
    while ((tm = tagScan.exec(out)) !== null) {
      if (tm[1] === '/') depth--;
      else if (!/\/>\s*$/.test(tm[0])) depth++;
      if (depth === 0) { endIdx = tagScan.lastIndex; break; }
    }
    if (endIdx < 0) {
      endIdx = out.length;
    } else {
      const tailRe = /^\s*(?:<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>)+/i;
      const tailM = out.slice(endIdx).match(tailRe);
      if (tailM) endIdx += tailM[0].length;
    }
    result += out.slice(pos, start);
    const fullHtml = out.slice(start, endIdx);
    const idx = blocks.length;
    blocks.push({ lang: tag === 'svg' ? 'svg' : 'html', code: fullHtml, nativeLive: true, previewable: false });
    result += '@@CODEBLOCK_' + idx + '@@';
    pos = endIdx;
  }

  // Merge adjacent nativeLive blocks separated only by whitespace/comments so <style>, sibling <div>s, and <script> stay in ONE iframe
  let merged = true;
  while (merged) {
    merged = false;
    result = result.replace(/@@CODEBLOCK_(\d+)@@((?:\s|<!--[\s\S]*?-->)*)@@CODEBLOCK_(\d+)@@/g, function(full, aStr, gap, bStr) {
      const a = Number(aStr), b = Number(bStr);
      if (blocks[a] && blocks[b] && blocks[a].nativeLive && blocks[b].nativeLive) {
        const fullDocRe = /(?:<!doctype\s+html|<html\b)/i;
        if (fullDocRe.test(blocks[a].code) || fullDocRe.test(blocks[b].code)) return full;
        blocks[a].code = blocks[a].code + gap + blocks[b].code;
        blocks[b].merged = true;
        merged = true;
        return '@@CODEBLOCK_' + a + '@@';
      }
      return full;
    });
  }
  return result;
}

function buildLiveSrcDoc(code, lang, frameId, isDailyPreview) {
  const isSvg = String(lang || '').toLowerCase() === 'svg';
  let raw = String(code || '').trim();
  if (!isDailyPreview) raw = raw.replace(/@import\s+url\([^)]*fonts\.googleapis\.com[^)]*\)\s*;?/gi, '');
  const _vhBase = Math.max(560, Math.round((window.innerHeight || 780) * 0.78));
  const _isFullscreenStage = !isDailyPreview &&
    (/(?:html\s*,\s*)?body\s*\{[^}]*height\s*:\s*(?:100%|100vh)/i.test(raw) || /min-height\s*:\s*100vh/i.test(raw)) &&
    /overflow\s*:\s*hidden/i.test(raw) &&
    /(?:id=["'](?:start-screen|intro-screen|character-creation-screen|background-particles)["']|\.screen\b)/i.test(raw);
  if (!isDailyPreview) {
    if (_isFullscreenStage) {
      raw = raw.replace(/(\d+(?:\.\d+)?)(?:d|s|l)?vh\b/gi, function(_, n) {
        return Math.max(24, Math.round(_vhBase * (parseFloat(n) || 100) / 100)) + 'px';
      });
    } else {
      raw = raw.replace(/\b(min-height|height)\s*:\s*\d+(?:\.\d+)?(?:d|s|l)?vh\b/gi, '$1:auto');
      raw = raw.replace(/(\d+(?:\.\d+)?)(?:d|s|l)?vh\b/gi, function(_, n) {
        return Math.max(24, Math.round(_vhBase * (parseFloat(n) || 100) / 100)) + 'px';
      });
    }
  }
  const curAg = agents.find(x => x.id === currentId);
  const charName = (curAg && curAg.name) || '小助手';
  const initVarsJson = JSON.stringify(currentSessionVars || {});
  const vendorOrigin = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '';
  const isRunnerFrame = frameId === 'helper_runner';
  const needJq = isRunnerFrame || /jQuery|\$\s*\(/.test(raw);
  const needLodash = isRunnerFrame || /\b_\.[a-zA-Z]/.test(raw);
  const needYaml = isRunnerFrame || /\b(YAML|jsyaml)\b/.test(raw);
  const needZod = isRunnerFrame || /\b(z|Zod)\s*\./.test(raw);
  const needVue = isRunnerFrame || /\bVue\b/.test(raw);
  const needEjs = isRunnerFrame || /\bejs\b/.test(raw);
  const vendorScripts =
    (needJq ? '<script src="' + vendorOrigin + '/web/vendor/jquery.min.js"><\/script>' : '') +
    (needLodash ? '<script src="' + vendorOrigin + '/web/vendor/lodash.min.js"><\/script>' : '') +
    (needYaml ? '<script src="' + vendorOrigin + '/web/vendor/js-yaml.min.js"><\/script>' : '') +
    (needZod ? '<script src="' + vendorOrigin + '/web/vendor/zod.umd.js"><\/script>' : '') +
    (needVue ? '<script src="' + vendorOrigin + '/web/vendor/vue.global.prod.js"><\/script>' : '') +
    (needEjs ? '<script src="' + vendorOrigin + '/web/vendor/ejs.min.js"><\/script>' : '') +
    '<script>if(window.Zod&&!window.z)window.z=window.Zod.z||window.Zod;if(window.jsyaml&&!window.YAML)window.YAML=window.jsyaml;<\/script>';
  const baseCss = (isDailyPreview
    ? '<style>html,body{margin:0;padding:12px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;box-sizing:border-box}img,svg,canvas{max-width:100%;height:auto}</style>'
    : ('<style data-helper-seamless>' +
       (_isFullscreenStage ? ('html,body{width:100%!important;max-width:100%!important;height:100%!important;min-height:100%!important;overflow:hidden!important;overflow-anchor:none!important;touch-action:pan-y;overscroll-behavior:contain;margin:0;padding:0;display:flex!important;align-items:center!important;justify-content:center!important;} #background-particles{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;overflow:hidden!important;contain:strict!important;pointer-events:none!important;} .container{width:100%!important;height:100%!important;overflow:hidden!important;display:flex!important;align-items:center!important;justify-content:center!important;padding:10px 0!important;box-sizing:border-box!important;} .screen:not(.active){display:none!important;} .screen.active,#start-screen.active,#character-creation-screen.active,#intro-screen.active{position:relative!important;top:auto!important;left:auto!important;right:auto!important;bottom:auto!important;transform:none!important;margin:0 auto!important;pointer-events:auto!important;box-sizing:border-box!important;max-height:calc(100% - 20px)!important;overflow-y:auto!important;overflow-x:hidden!important;overflow-anchor:none!important;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;justify-content:flex-start!important;} .auth-overlay,.daoyuan-letter-overlay{position:fixed!important;inset:0!important;overflow-y:auto!important;overflow-anchor:none!important;align-items:flex-start!important;padding:16px 0!important;}') : 'html,body{width:100%;max-width:100%;height:auto!important;min-height:0!important;margin:0;padding:0;overflow:hidden!important;touch-action:pan-y!important;overscroll-behavior:none;background:transparent;}') +
       'body>*{max-width:100%!important;}' +
       'img,svg,video,canvas{max-width:100%;height:auto;}' +
       '</style>')) + vendorScripts;
  const bridge =
    '<script>(function(){' +
    'try{var _t=window.localStorage;_t.setItem("_x","1");_t.removeItem("_x");}catch(e){var _mem={};var _st={getItem:function(k){return _mem.hasOwnProperty(k)?_mem[k]:null;},setItem:function(k,v){_mem[String(k)]=String(v);},removeItem:function(k){delete _mem[String(k)];},clear:function(){_mem={};}};try{Object.defineProperty(window,"localStorage",{value:_st});Object.defineProperty(window,"sessionStorage",{value:_st});}catch(e2){}}' +
    'if(!window.jQuery){' +
      'function JQ(sel,ctx){if(!(this instanceof JQ))return new JQ(sel,ctx);var els=[];if(!sel){}else if(typeof sel==="function"){if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",sel);else setTimeout(sel,0);return this;}else if(typeof sel==="string"){var t=sel.trim();if(t[0]==="<"){var d=document.createElement("div");d.innerHTML=t;els=Array.prototype.slice.call(d.children);}else{try{els=Array.prototype.slice.call((ctx||document).querySelectorAll(t));}catch(e){}}}else if(sel instanceof JQ){els=sel.els.slice();}else if(sel.nodeType||sel===window){els=[sel];}else if(sel.length!==undefined){els=Array.prototype.slice.call(sel);}this.els=els;this.length=els.length;for(var i=0;i<els.length;i++)this[i]=els[i];}' +
      'JQ.prototype={' +
        'each:function(fn){for(var i=0;i<this.els.length;i++)fn.call(this.els[i],i,this.els[i]);return this;},' +
        'on:function(ev,sel,fn){if(typeof sel==="function"){fn=sel;sel=null;}var evs=String(ev).split(/\\s+/);return this.each(function(){var el=this;evs.forEach(function(e){if(!e)return;el.addEventListener(e.split(".")[0],function(evt){if(!sel){fn.call(el,evt);}else{var t=evt.target&&evt.target.closest?evt.target.closest(sel):null;if(t&&el.contains(t))fn.call(t,evt);}});});});},' +
        'off:function(){return this;},' +
        'trigger:function(ev){var n=String(ev||"").split(".")[0];if(!n)return this;return this.each(function(){try{this.dispatchEvent(new Event(n,{bubbles:true}));}catch(e){}});},' +
        'click:function(fn){if(fn)return this.on("click",fn);return this.each(function(){if(this.click)this.click();});},' +
        'ready:function(fn){if(typeof fn==="function"){if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",fn);else setTimeout(fn,0);}return this;},' +
        'find:function(s){var out=[];this.each(function(){try{out=out.concat(Array.prototype.slice.call(this.querySelectorAll(s)));}catch(e){}});return new JQ(out);},' +
        'children:function(s){var out=[];this.each(function(){Array.prototype.forEach.call(this.children||[],function(ch){if(!s||(ch.matches&&ch.matches(s)))out.push(ch);});});return new JQ(out);},' +
        'siblings:function(s){var out=[];this.each(function(){var self=this;if(!self.parentElement)return;Array.prototype.forEach.call(self.parentElement.children,function(ch){if(ch!==self&&(!s||(ch.matches&&ch.matches(s))))out.push(ch);});});return new JQ(out);},' +
        'append:function(c){return this.each(function(){var self=this;if(typeof c==="string")self.insertAdjacentHTML("beforeend",c);else if(c instanceof JQ)c.each(function(){if(this&&this.nodeType)self.appendChild(this);});else if(c&&c.nodeType)self.appendChild(c);});},' +
        'prepend:function(c){return this.each(function(){var self=this;if(typeof c==="string")self.insertAdjacentHTML("afterbegin",c);else if(c instanceof JQ)c.each(function(){if(this&&this.nodeType)self.insertBefore(this,self.firstChild);});else if(c&&c.nodeType)self.insertBefore(c,self.firstChild);});},' +
        'appendTo:function(t){new JQ(t).append(this);return this;},' +
        'prependTo:function(t){new JQ(t).prepend(this);return this;},' +
        'html:function(v){if(v===undefined)return this.els[0]?this.els[0].innerHTML:"";return this.each(function(){this.innerHTML=v;});},' +
        'text:function(v){if(v===undefined)return this.els[0]?this.els[0].textContent:"";return this.each(function(){this.textContent=v;});},' +
        'val:function(v){if(v===undefined)return this.els[0]?this.els[0].value:"";return this.each(function(){this.value=v;});},' +
        'attr:function(k,v){if(typeof k==="object")return this.each(function(){var self=this;Object.keys(k).forEach(function(p){self.setAttribute(p,k[p]);});});if(v===undefined)return this.els[0]?this.els[0].getAttribute(k):undefined;return this.each(function(){this.setAttribute(k,v);});},' +
        'removeAttr:function(k){return this.each(function(){this.removeAttribute(k);});},' +
        'prop:function(k,v){if(v===undefined)return this.els[0]?this.els[0][k]:undefined;return this.each(function(){this[k]=v;});},' +
        'data:function(k,v){return this.attr("data-"+k,v);},' +
        'css:function(k,v){if(typeof k==="object")return this.each(function(){var self=this;Object.keys(k).forEach(function(p){self.style[p]=k[p];});});if(v===undefined)return this.els[0]?getComputedStyle(this.els[0])[k]:"";return this.each(function(){this.style[k]=v;});},' +
        'addClass:function(c){var cs=String(c).split(/\\s+/);return this.each(function(){var self=this;cs.forEach(function(x){if(x)self.classList.add(x);});});},' +
        'removeClass:function(c){var cs=String(c).split(/\\s+/);return this.each(function(){var self=this;cs.forEach(function(x){if(x)self.classList.remove(x);});});},' +
        'toggleClass:function(c,f){return this.each(function(){if(f===undefined)this.classList.toggle(c);else this.classList.toggle(c,!!f);});},' +
        'hasClass:function(c){return !!(this.els[0]&&this.els[0].classList.contains(c));},' +
        'is:function(s){return !!(this.els[0]&&this.els[0].matches&&this.els[0].matches(s));},' +
        'show:function(){return this.each(function(){this.style.display="";});},' +
        'hide:function(){return this.each(function(){this.style.display="none";});},' +
        'fadeIn:function(){return this.show();},' +
        'fadeOut:function(){return this.hide();},' +
        'slideDown:function(){return this.show();},' +
        'slideUp:function(){return this.hide();},' +
        'slideToggle:function(){return this.each(function(){this.style.display=this.style.display==="none"?"":"none";});},' +
        'remove:function(){return this.each(function(){if(this.parentNode)this.parentNode.removeChild(this);});},' +
        'empty:function(){return this.html("");},' +
        'eq:function(i){return new JQ(this.els[i]||[]);},' +
        'first:function(){return this.eq(0);},' +
        'last:function(){return this.eq(this.els.length-1);},' +
        'get:function(i){return i===undefined?this.els.slice():this.els[i];},' +
        'closest:function(s){return new JQ(this.els[0]&&this.els[0].closest?this.els[0].closest(s):[]);},' +
        'parent:function(){return new JQ(this.els[0]&&this.els[0].parentElement?this.els[0].parentElement:[]);},' +
        'next:function(){return new JQ(this.els[0]&&this.els[0].nextElementSibling?this.els[0].nextElementSibling:[]);},' +
        'prev:function(){return new JQ(this.els[0]&&this.els[0].previousElementSibling?this.els[0].previousElementSibling:[]);},' +
        'width:function(v){if(v===undefined)return this.els[0]?(this.els[0]===window?window.innerWidth:this.els[0].clientWidth):0;return this.css("width",typeof v==="number"?v+"px":v);},' +
        'height:function(v){if(v===undefined)return this.els[0]?(this.els[0]===window?window.innerHeight:this.els[0].clientHeight):0;return this.css("height",typeof v==="number"?v+"px":v);},' +
        'outerWidth:function(){return this.els[0]?(this.els[0].offsetWidth||0):0;},' +
        'outerHeight:function(){return this.els[0]?(this.els[0].offsetHeight||0):0;},' +
        'offset:function(){var r=this.els[0]&&this.els[0].getBoundingClientRect?this.els[0].getBoundingClientRect():{top:0,left:0};return {top:r.top+window.scrollY,left:r.left+window.scrollX};},' +
        'scrollTop:function(v){if(v===undefined)return this.els[0]?this.els[0].scrollTop:0;return this.each(function(){this.scrollTop=v;});}' +
      '};' +
      'var _jqFn=function(s,c){return new JQ(s,c);};_jqFn.fn=JQ.prototype;' +
      'window.jQuery=window.$=_jqFn;' +
    '}' +
    'if(!window._){window._={get:function(o,p,d){var ks=Array.isArray(p)?p:String(p||"").split(".");var cur=o;for(var i=0;i<ks.length;i++){if(cur==null)return d;cur=cur[ks[i]];}return cur===undefined?d:cur;},set:function(o,p,v){var ks=Array.isArray(p)?p:String(p||"").split(".");var cur=o;for(var i=0;i<ks.length-1;i++){if(!cur[ks[i]]||typeof cur[ks[i]]!=="object")cur[ks[i]]={};cur=cur[ks[i]];}cur[ks[ks.length-1]]=v;return o;},cloneDeep:function(v){try{return JSON.parse(JSON.stringify(v));}catch(e){return v;}},merge:function(t,s){return Object.assign(t||{},s||{});},isNil:function(v){return v===null||v===undefined;},isEmpty:function(v){return !v||(Array.isArray(v)?v.length===0:(typeof v==="object"?Object.keys(v).length===0:false));}};}' +
    'if(!window.toastr){window.toastr={info:function(){},success:function(){},warning:function(){},error:function(){}};}' +
    'var fid=' + JSON.stringify(frameId || '') + ';' +
    'var _vars=' + initVarsJson + ';' +
    'var _ev={};' +
    'var _lastH=0;' +
    'var _isFs=' + (_isFullscreenStage ? 'true' : 'false') + ';' +
    'function unlockTree(){if(_isFs)return;try{var all=document.querySelectorAll("body, body *");for(var i=0;i<all.length;i++){var el=all[i];var cs=getComputedStyle(el);if((cs.overflowY==="auto"||cs.overflowY==="scroll")&&el.scrollHeight>el.clientHeight+10&&el.clientHeight>=60){el.style.height="auto";el.style.maxHeight="none";el.style.overflowY="visible";}}}catch(e){}}' +
    'function calcH(){try{var b=document.body;if(!b)return 0;if(_isFs){return ' + String(_vhBase) + ';}var h=0;var ch=b.children;for(var i=0;i<ch.length;i++){var el=ch[i];var tn=el.tagName;if(tn==="SCRIPT"||tn==="STYLE"||tn==="LINK")continue;var cs=getComputedStyle(el);if(cs.display==="none"||cs.visibility==="hidden"||cs.opacity==="0"||cs.position==="fixed"||cs.position==="absolute")continue;var r=el.getBoundingClientRect();var mb=parseFloat(cs.marginBottom)||0;if(r&&r.height>0){var bot=Math.ceil(r.bottom+mb);if(bot>h)h=bot;}}if(h<=0)h=Math.max(b.scrollHeight||0,b.offsetHeight||0);return h;}catch(e){return 0;}}' +
    'var _shT=null;function sendH(force){if(' + (isDailyPreview ? 'true' : 'false') + ')return;if(_shT)clearTimeout(_shT);_shT=setTimeout(function(){var h=calcH();if(h>0&&(force||Math.abs(h-_lastH)>8)&&window.parent){_lastH=h;window.parent.postMessage({type:"helper_iframe_resize",id:fid,height:h},"*");}},90);}' +
    'document.addEventListener("touchstart",function(){try{if(window.parent)window.parent.postMessage({type:"helper_iframe_user_touch"},"*");}catch(e){}},{passive:true});' +
    'document.addEventListener("DOMContentLoaded",function(){unlockTree();sendH(true);});' +
    'setTimeout(function(){unlockTree();sendH(true);},60);' +
    'window.addEventListener("load",function(){unlockTree();sendH(true);if(!_isFs){setTimeout(function(){sendH(false);},260);setTimeout(function(){sendH(false);},650);}});' +
    'if(!_isFs){' +
      'document.addEventListener("click",function(){setTimeout(function(){sendH(true);},120);setTimeout(function(){sendH(true);},340);setTimeout(function(){sendH(true);},600);},true);' +
      'document.addEventListener("transitionend",function(){sendH(true);},true);' +
      'if(typeof ResizeObserver!=="undefined"){try{new ResizeObserver(function(){sendH(false);}).observe(document.body||document.documentElement);}catch(e){}}' +
      'if(typeof MutationObserver!=="undefined"){try{new MutationObserver(function(muts){for(var i=0;i<muts.length;i++){var t=muts[i].target;if(t&&t.closest&&t.closest("#background-particles,.particle"))continue;sendH(false);break;}}).observe(document.body||document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["class","open","hidden","style"]});}catch(e){}}' +
    '}' +
    (isDailyPreview ? '(function(){var sc=1,tx=0,ty=0,d0=0,s0=1,tx0=0,ty0=0,mx0=0,my0=0,panning=false,px0=0,py0=0;function dist(ts){var dx=ts[0].clientX-ts[1].clientX,dy=ts[0].clientY-ts[1].clientY;return Math.sqrt(dx*dx+dy*dy);}function mid(ts){return {x:(ts[0].clientX+ts[1].clientX)/2,y:(ts[0].clientY+ts[1].clientY)/2};}function apply(){if(sc<=1.01){sc=1;tx=0;ty=0;document.body.style.transform="";document.body.style.transformOrigin="";return;}document.body.style.transformOrigin="0 0";document.body.style.transform="translate3d("+tx.toFixed(1)+"px,"+ty.toFixed(1)+"px,0) scale("+sc.toFixed(3)+")";}window.addEventListener("message",function(ev){if(ev&&ev.data&&ev.data.type==="helper_zoom_reset"){sc=1;tx=0;ty=0;apply();}});document.addEventListener("touchstart",function(e){if(!e.touches)return;if(e.touches.length===2){panning=false;d0=dist(e.touches);s0=sc;tx0=tx;ty0=ty;var m=mid(e.touches);mx0=m.x;my0=m.y;}else if(e.touches.length===1&&sc>1.02){panning=true;px0=e.touches[0].clientX-tx;py0=e.touches[0].clientY-ty;}},{passive:true});document.addEventListener("touchmove",function(e){if(!e.touches)return;if(e.touches.length===2&&d0>10){e.preventDefault();var m=mid(e.touches);var ns=Math.max(1.0,Math.min(4.0,s0*(dist(e.touches)/d0)));var ratio=ns/s0;tx=m.x-(mx0-tx0)*ratio;ty=m.y-(my0-ty0)*ratio;sc=ns;apply();}else if(e.touches.length===1&&panning&&sc>1.02){e.preventDefault();tx=e.touches[0].clientX-px0;ty=e.touches[0].clientY-py0;apply();}},{passive:false});document.addEventListener("touchend",function(e){if(!e.touches||e.touches.length<2)d0=0;if(!e.touches||e.touches.length===0)panning=false;},{passive:true});})();' : '') +
    'function dispatchChat(txt){if(!txt)return;try{window.parent.postMessage({type:"helper_iframe_send",text:String(txt)},"*");}catch(e){}}' +
    'function dispatchSwipe(idx,txt){try{window.parent.postMessage({type:"helper_swipe_greeting",index:idx,text:txt},"*");}catch(e){}}' +
    'function syncVars(rep){try{window.parent.postMessage({type:"helper_vars_set",vars:_vars,replace:!!rep},"*");}catch(e){}}' +
    'function cloneV(){try{return JSON.parse(JSON.stringify(_vars||{}));}catch(e){return Object.assign({},_vars);}}' +
    'window.sendToChat=dispatchChat;' +
    'window.getvar=function(k){return _vars&&_vars[k]!==undefined?_vars[k]:"";};' +
    'window.setvar=function(k,v){_vars[k]=v;syncVars(false);return v;};' +
    'window.tavern_events={APP_READY:"app_ready",MESSAGE_SENT:"message_sent",MESSAGE_RECEIVED:"message_received",MESSAGE_EDITED:"message_edited",MESSAGE_SWIPED:"message_swiped",CHAT_CHANGED:"chat_id_changed",PRESET_CHANGED:"preset_changed",CHARACTER_MESSAGE_RENDERED:"character_message_rendered",USER_MESSAGE_RENDERED:"user_message_rendered"};' +
    'window.iframe_events={MESSAGE_IFRAME_RENDER_STARTED:"message_iframe_render_started",MESSAGE_IFRAME_RENDER_ENDED:"message_iframe_render_ended",GENERATION_ENDED:"js_generation_ended"};' +
    'window.eventOn=function(n,fn){(_ev[n]=_ev[n]||[]).push(fn);};' +
    'window.eventEmit=function(n){var a=Array.prototype.slice.call(arguments,1);(_ev[n]||[]).forEach(function(fn){try{fn.apply(null,a);}catch(e){}});};' +
    'var _reSend=new RegExp("^/send\\\\s+","i");var _reSwipe=new RegExp("^/swipes?\\\\s+(\\\\d+)","i");' +
    'function runSlash(cmd){try{if(window.parent&&typeof window.parent.executeSlashCommandsWithOptions==="function")return window.parent.executeSlashCommandsWithOptions(cmd);}catch(e){}var c=String(cmd||"").trim();if(_reSend.test(c))dispatchChat(c.replace(_reSend,""));else if(_reSwipe.test(c)){var m=c.match(_reSwipe);if(m)dispatchSwipe(parseInt(m[1],10),null);}else if(c&&c[0]!=="/")dispatchChat(c);return Promise.resolve("");}' +
    'window.triggerSlash=runSlash;window.triggerSlashWithResult=runSlash;window.executeSlashCommandsWithOptions=runSlash;window.executeSlashCommands=runSlash;window.STscript=runSlash;' +
    'var _extSet=(function(){try{if(window.parent&&window.parent.extension_settings)return window.parent.extension_settings;}catch(e){}return {};})();' +
    'window.extension_settings=_extSet;' +
    'window.SillyTavern={extensionSettings:_extSet,getContext:function(){try{if(window.parent&&window.parent.SillyTavern&&window.parent.SillyTavern.getContext)return window.parent.SillyTavern.getContext();}catch(e){}return {mainApi:"openai",name1:"用户",name2:' + JSON.stringify(charName) + ',chat:[],chatMetadata:{},characters:[{name:' + JSON.stringify(charName) + ',data:{extensions:{}}}],characterId:100001,variables:_vars,extensionSettings:_extSet,chatCompletionSettings:{preset_settings_openai:"",prompts:[],prompt_order:[]},saveSettingsDebounced:function(){},saveMetadataDebounced:function(){},saveMetadata:function(){return Promise.resolve();},saveChat:function(){return Promise.resolve();},executeSlashCommandsWithOptions:runSlash,executeSlashCommands:runSlash,triggerSlash:runSlash,registerMacro:function(){},eventTypes:window.tavern_events,event_types:window.tavern_events,eventSource:{on:window.eventOn,once:window.eventOn,emit:window.eventEmit,removeListener:function(){}}};}};' +
    'var TH={' +
      'triggerSlash:runSlash,triggerSlashWithResult:runSlash,executeSlashCommandsWithOptions:runSlash,executeSlashCommands:runSlash,STscript:runSlash,' +
      'sendMessage:dispatchChat,' +
      'getVariables:function(){return cloneV();},' +
      'getAllVariables:function(){return cloneV();},' +
      'replaceVariables:function(o){_vars=(o&&typeof o==="object")?Object.assign({},o):{};syncVars(true);},' +
      'insertOrAssignVariables:function(o){if(o&&typeof o==="object"){Object.assign(_vars,o);syncVars(false);}return cloneV();},' +
      'insertVariables:function(o){if(o&&typeof o==="object"){Object.keys(o).forEach(function(k){if(_vars[k]===undefined)_vars[k]=o[k];});syncVars(false);}return cloneV();},' +
      'updateVariablesWith:function(fn){var c=cloneV();var r=typeof fn==="function"?fn(c):c;if(r&&typeof r.then==="function"){return r.then(function(nv){_vars=nv||c;syncVars(true);return cloneV();});}_vars=r||c;syncVars(true);return cloneV();},' +
      'deleteVariable:function(path){var ok=false;if(path&&_vars[path]!==undefined){delete _vars[path];ok=true;syncVars(true);}return {variables:cloneV(),delete_occurred:ok};},' +
      'getChatMessages:function(){try{if(window.parent&&window.parent.TavernHelper&&window.parent.TavernHelper.getChatMessages)return window.parent.TavernHelper.getChatMessages();}catch(e){}return [];},' +
      'getLastMessageId:function(){return 0;},' +
      'getCurrentMessageId:function(){return 0;},' +
      'setChatMessage:function(a,b,c){if(typeof a==="string")dispatchSwipe(c&&c.swipe_id!==undefined?c.swipe_id:null,a);else if(a&&typeof a==="object")dispatchSwipe(a.swipe_id!==undefined?a.swipe_id:null,a.message||null);},' +
      'setChatMessages:function(list){if(Array.isArray(list)&&list[0])TH.setChatMessage(list[0]);},' +
      'generate:function(opts){if(opts&&opts.user_input)dispatchChat(opts.user_input);else dispatchChat("开始");},' +
      'eventOn:window.eventOn,' +
      'eventEmit:window.eventEmit,' +
      'substParams:function(s){return String(s||"").replace(new RegExp("\\\\{\\\\{char\\\\}\\\\}","gi"),' + JSON.stringify(charName) + ').replace(new RegExp("\\\\{\\\\{user\\\\}\\\\}","gi"),"用户");},' +
      'getWorldbook:function(){try{if(window.parent&&window.parent.TavernHelper&&window.parent.TavernHelper.getWorldbook)return window.parent.TavernHelper.getWorldbook();}catch(e){}return Promise.resolve([]);},' +
      'getLorebookEntries:function(){return TH.getWorldbook();},' +
      'getCharWorldbookNames:function(){try{if(window.parent&&window.parent.TavernHelper&&window.parent.TavernHelper.getCharWorldbookNames)return window.parent.TavernHelper.getCharWorldbookNames();}catch(e){}return {primary:null,additional:[]};},' +
      'getWorldbookNames:function(){try{return window.parent&&window.parent.TavernHelper?window.parent.TavernHelper.getWorldbookNames():[];}catch(e){return [];}},' +
      'createWorldbook:function(n,e){try{if(window.parent&&window.parent.TavernHelper)return window.parent.TavernHelper.createWorldbook(n,e);}catch(err){}return Promise.resolve(false);},' +
      'createOrReplaceWorldbook:function(n,e){return TH.createWorldbook(n,e);},' +
      'replaceWorldbook:function(n,e){return TH.createWorldbook(n,e);},' +
      'setLorebookEntries:function(n,e){return TH.createWorldbook(n,e);},' +
      'createWorldbookEntries:function(n,e){try{if(window.parent&&window.parent.TavernHelper)return window.parent.TavernHelper.createWorldbookEntries(n,e);}catch(err){}return Promise.resolve(false);},' +
      'getLorebooks:function(){try{if(window.parent&&window.parent.TavernHelper&&window.parent.TavernHelper.getLorebooks)return window.parent.TavernHelper.getLorebooks();}catch(err){}return Promise.resolve(TH.getWorldbookNames());},' +
      'createLorebook:function(n){return TH.createWorldbook(n,[]);},' +
      'createLorebookEntry:function(n,e){return TH.createWorldbookEntries(n,e?[e]:[]);},' +
      'createLorebookEntries:function(n,e){return TH.createWorldbookEntries(n,e);},' +
      'updateWorldbookWith:function(n,fn){try{if(window.parent&&window.parent.TavernHelper)return window.parent.TavernHelper.updateWorldbookWith(n,fn);}catch(err){}return Promise.resolve([]);},' +
      'deleteWorldbook:function(n){try{if(window.parent&&window.parent.TavernHelper)return window.parent.TavernHelper.deleteWorldbook(n);}catch(err){}return Promise.resolve(false);},' +
      'rebindCharWorldbooks:function(o){try{if(window.parent&&window.parent.TavernHelper)return window.parent.TavernHelper.rebindCharWorldbooks(o);}catch(err){}return Promise.resolve(false);},' +
      'getPreset:function(){try{if(window.parent&&window.parent.TavernHelper&&window.parent.TavernHelper.getPreset)return window.parent.TavernHelper.getPreset();}catch(e){}return null;},' +
      'getLoadedPresetName:function(){try{if(window.parent&&window.parent.TavernHelper&&window.parent.TavernHelper.getLoadedPresetName)return window.parent.TavernHelper.getLoadedPresetName();}catch(e){}return "";},' +
      'createChatMessages:function(list){if(Array.isArray(list)&&list[0]&&list[0].message)dispatchChat(list[0].message);},' +
      'mountFloatingButton:function(label,html){try{window.parent.postMessage({type:"helper_mount_fab",label:label||"菜单",html:html||""},"*");}catch(e){}}' +
    '};' +
    'TH.getScriptId=function(){return "helper_script_0";};TH.getScriptButtons=function(){try{return window.parent&&window.parent.TavernHelper?window.parent.TavernHelper.getScriptButtons():[];}catch(e){return [];}};TH.replaceScriptButtons=function(b){try{if(window.parent&&window.parent.TavernHelper)return window.parent.TavernHelper.replaceScriptButtons(b);}catch(e){}return b||[];};TH.getButtonEvent=function(n){return "button_"+String(n||"");};TH.eventOnButton=function(n,fn){window.eventOn("button_"+String(n||""),fn);};TH.waitGlobalInitialized=function(n){return Promise.resolve(window[n]||(window.parent&&window.parent[n])||{});};TH.updatePresetWith=function(n,fn){try{if(window.parent&&window.parent.TavernHelper)return window.parent.TavernHelper.updatePresetWith(n,fn);}catch(e){}return null;};TH.setPreset=function(){return true;};TH.replacePreset=function(){return true;};TH.registerMacroLike=function(){};TH.unregisterMacroLike=function(){};TH.errorCatched=function(fn){return function(){try{return fn.apply(this,arguments);}catch(e){try{window.parent.postMessage({type:"helper_diag_log",src:fid,msg:(e&&e.stack)||String(e)},"*");}catch(e2){}}};};window.getScriptId=TH.getScriptId;window.getScriptButtons=TH.getScriptButtons;window.replaceScriptButtons=TH.replaceScriptButtons;window.getButtonEvent=TH.getButtonEvent;window.eventOnButton=TH.eventOnButton;window.waitGlobalInitialized=TH.waitGlobalInitialized;window.updatePresetWith=TH.updatePresetWith;window.errorCatched=TH.errorCatched;window.addEventListener("error",function(ev){try{window.parent.postMessage({type:"helper_diag_log",src:fid||"iframe",msg:(ev.message||"Error")+" (L"+(ev.lineno||0)+")"},"*");}catch(e){}});window.addEventListener("unhandledrejection",function(ev){try{var r=ev&&ev.reason;window.parent.postMessage({type:"helper_diag_log",src:fid||"iframe",msg:"Promise: "+((r&&r.message)||String(r))},"*");}catch(e){}});window.getWorldbookNames=TH.getWorldbookNames;window.createWorldbook=TH.createWorldbook;window.createOrReplaceWorldbook=TH.createOrReplaceWorldbook;window.createWorldbookEntries=TH.createWorldbookEntries;window.createLorebookEntries=TH.createLorebookEntries;window.updateWorldbookWith=TH.updateWorldbookWith;window.replaceWorldbook=TH.replaceWorldbook;window.setLorebookEntries=TH.setLorebookEntries;window.rebindCharWorldbooks=TH.rebindCharWorldbooks;window.deleteWorldbook=TH.deleteWorldbook;window.TavernHelper=TH;window.Mvu={getAllVariables:TH.getAllVariables};' +
    'window.getLorebooks=TH.getLorebooks;window.createLorebook=TH.createLorebook;window.createLorebookEntry=TH.createLorebookEntry;window.createLorebookEntries=TH.createLorebookEntries;window.getLorebookEntries=TH.getLorebookEntries;window.setLorebookEntries=TH.setLorebookEntries;window.getWorldbook=TH.getWorldbook;window.getWorldbookNames=TH.getWorldbookNames;window.createWorldbook=TH.createWorldbook;window.createWorldbookEntries=TH.createWorldbookEntries;window.updateWorldbookWith=TH.updateWorldbookWith;window.rebindCharWorldbooks=TH.rebindCharWorldbooks;window.getVariables=TH.getVariables;window.getAllVariables=TH.getAllVariables;window.replaceVariables=TH.replaceVariables;window.insertOrAssignVariables=TH.insertOrAssignVariables;window.updateVariablesWith=TH.updateVariablesWith;window.getChatMessages=TH.getChatMessages;window.getLastMessageId=TH.getLastMessageId;window.getCurrentMessageId=TH.getCurrentMessageId;window.setChatMessage=TH.setChatMessage;window.setChatMessages=TH.setChatMessages;' +
    '})();<\/script>';
  if (isSvg && !/<html/i.test(raw)) {
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=0.5,maximum-scale=5.0,user-scalable=yes">' +
      baseCss + bridge + '</head><body>' + raw + '</body></html>';
  }
  if (/<html/i.test(raw) || /<!doctype/i.test(raw)) {
    if (/<head[^>]*>/i.test(raw)) return raw.replace(/<head[^>]*>/i, m => m + baseCss + bridge);
    if (/<\/head>/i.test(raw)) return raw.replace(/<\/head>/i, () => baseCss + bridge + '</head>');
    if (/<body[^>]*>/i.test(raw)) return raw.replace(/<body[^>]*>/i, m => baseCss + bridge + m);
    return baseCss + bridge + raw;
  }
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=0.5,maximum-scale=5.0,user-scalable=yes">' +
    baseCss + bridge + '</head><body>' + raw + '</body></html>';
}
let _curDailyPreview = { code: '', lang: 'html' };
function openDailyCodePreview(code, lang, title) {
  const m = $('htmlPreviewModal'), f = $('htmlPreviewFrame');
  if (!m || !f) return;
  _curDailyPreview = { code: code || '', lang: lang || 'html' };
  if ($('hpTitle')) $('hpTitle').textContent = title || '代码预览';
  f.srcdoc = buildLiveSrcDoc(_curDailyPreview.code, _curDailyPreview.lang, 'daily_full', true);
  m.style.display = 'flex';
}
function closeDailyCodePreview() {
  const m = $('htmlPreviewModal'), f = $('htmlPreviewFrame');
  if (m) m.style.display = 'none';
  if (f) f.srcdoc = '';
}
if ($('hpCloseBtn')) $('hpCloseBtn').addEventListener('click', closeDailyCodePreview);
if ($('hpRefreshBtn')) $('hpRefreshBtn').addEventListener('click', () => {
  const f = $('htmlPreviewFrame');
  if (f) f.srcdoc = buildLiveSrcDoc(_curDailyPreview.code, _curDailyPreview.lang, 'daily_full', true);
});
if ($('hpZoomResetBtn')) $('hpZoomResetBtn').addEventListener('click', () => {
  const f = $('htmlPreviewFrame');
  if (f && f.contentWindow) { try { f.contentWindow.postMessage({ type: 'helper_zoom_reset' }, '*'); } catch (e) {} }
});

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('message', ev => {
    const d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'helper_iframe_user_touch') {
      autoFollowBottom = false;
      _manualFreezeAt = Date.now();
    } else if (d.type === 'helper_iframe_resize' && d.id && d.height) {
      const fr = document.querySelector('iframe.md-live-frame[data-fid="' + d.id + '"]');
      if (fr) {
        const h = Math.max(40, Math.min(12000, Math.ceil(Number(d.height) || 64) + 2));
        const curH = parseInt(fr.style.height, 10) || 0;
        if (Math.abs(h - curH) > 2) {
          const prevTop = chatEl ? chatEl.scrollTop : 0;
          fr.style.height = h + 'px';
          if (chatEl && !autoFollowBottom) chatEl.scrollTop = prevTop;
        }
      }
    } else if (d.type === 'resizeIframe' && ev && ev.source) {
      const frames = document.querySelectorAll('iframe.md-live-frame');
      for (let fi = 0; fi < frames.length; fi++) {
        if (frames[fi].contentWindow === ev.source) {
          const h = Math.max(40, Math.min(12000, Math.ceil(Number(d.height) || 64) + 2));
          const curH = parseInt(frames[fi].style.height, 10) || 0;
          if (Math.abs(h - curH) > 2) {
            const prevTop = chatEl ? chatEl.scrollTop : 0;
            frames[fi].style.height = h + 'px';
            if (chatEl && !autoFollowBottom) chatEl.scrollTop = prevTop;
          }
          break;
        }
      }
    } else if (d.type === 'helper_iframe_send' && d.text) {
      const m = $('htmlPreviewModal'), f = $('htmlPreviewFrame');
      if (m && m.style.display === 'flex') { m.style.display = 'none'; if (f) f.srcdoc = ''; }
      if (typeof inputEl !== 'undefined' && inputEl && typeof send === 'function') {
        inputEl.value = String(d.text);
        send();
      }
    } else if (d.type === 'helper_swipe_greeting') {
      const curAg = agents.find(x => x.id === currentId);
      const alts = (curAg && curAg.cardConfig && Array.isArray(curAg.cardConfig.alternateGreetings)) ? curAg.cardConfig.alternateGreetings : [];
      let nextText = d.text ? String(d.text) : '';
      if (!nextText && d.index !== null && d.index !== undefined) {
        const idx = Number(d.index);
        if (idx === 0 && curAg && curAg.firstMes) nextText = curAg.firstMes;
        else if (idx > 0 && alts[idx - 1]) nextText = alts[idx - 1];
      }
      if (nextText && currentId && currentSessionId) {
        updateGreetingMessageZero(nextText);
      }
    } else if (d.type === 'helper_vars_set' && d.vars) {
      saveSessionVars(d.vars, !!d.replace);
    } else if (d.type === 'helper_diag_log') {
      pushTavernDiag(d.src || 'iframe', d.msg || '');
    } else if (d.type === 'helper_mount_fab') {
      const sf = $('send_form'); let w = document.getElementById('helperScriptBtns'); if (!w && sf) { w = document.createElement('div'); w.id = 'helperScriptBtns'; w.style.cssText = 'display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;'; sf.appendChild(w); }
      if (w) {
        w.innerHTML = '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tavern-fab-btn';
        btn.textContent = String(d.label || '菜单').slice(0, 6);
        btn.addEventListener('click', () => {
          if (d.html) openDailyCodePreview(d.html, 'html', String(d.label || '角色卡面板'));
        });
        w.appendChild(btn);
        w.style.display = 'block';
      }
    }
  });
}

function renderSafeMarkdown(raw) {
  const isTavern = isCurrentTavernCard();
  // 先跑真实 EJS 模板引擎，再跑酒馆正则（对齐 ST-Prompt-Template + SillyTavern 真实管线顺序）
  const ejsOut = isTavern ? renderEjsTemplate(String(raw || '')) : String(raw || '');
  const s = isTavern ? applyTavernRegex(ejsOut) : ejsOut;
  const blocks = [];
  const links = [];
  const imgs = [];
  let tmp = s.replace(/```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g, function(_, lang, code) {
    const idx = blocks.length;
    const lg = (lang || '').trim().toLowerCase() || 'code';
    const isVisual = ((lg === 'html' || lg === 'htm' || lg === 'svg') || (isTavern && /^\s*(?:<!doctype\s+html|<html\b|<style\b|<div\b)/i.test(code))) && code.trim().length > 0;
    blocks.push({
      lang: lg,
      code: code,
      nativeLive: isTavern && isVisual,
      previewable: !isTavern && isVisual
    });
    return '@@CODEBLOCK_' + idx + '@@';
  });
  tmp = tmp.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*)$/, function(_, lang, code) {
    const idx = blocks.length;
    blocks.push({ lang: (lang || '').trim().toLowerCase() || 'code', code: code, nativeLive: false, previewable: false });
    return '@@CODEBLOCK_' + idx + '@@';
  });
  if (isTavern) {
    tmp = extractBalancedHtmlBlocks(tmp, blocks);
    tmp = tmp.replace(/<\/?(?:game|story|content|narration|response)\b[^>]*>/gi, '');
    // 收紧相邻卡片及卡片前后的多余空行，避免 white-space:pre-wrap 撑出大片空白
    tmp = tmp.replace(/[ \t]*\n{2,}[ \t]*(?=@@CODEBLOCK_\d+@@)/g, '\n');
    tmp = tmp.replace(/(@@CODEBLOCK_\d+@@)[ \t]*\n{2,}[ \t]*/g, '$1\n');
    tmp = tmp.replace(/(@@CODEBLOCK_\d+@@)\n+(?=@@CODEBLOCK_\d+@@)/g, '$1');
    tmp = tmp.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  }

  let out = escHtml(tmp);
  out = out.replace(/@\u200b([^\u200b]+)\u200b/g, '<span class="hl">@$1</span>');
  out = out.replace(/!\[([^\]\n]*)\]\((https?:\/\/[^\s)<>"']+)\)/g, function(_, alt, url) {
    const idx = imgs.length;
    imgs.push('<img class="md-img" src="' + url + '" alt="' + alt + '" loading="lazy" />');
    return '@@MDIMG_' + idx + '@@';
  });
  out = out.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)<>"']+)\)/g, function(_, label, url) {
    const idx = links.length;
    links.push('<a class="md-link" href="' + url + '" data-href="' + url + '">' + label + '</a>');
    return '@@MDLINK_' + idx + '@@';
  });
  out = out.replace(/`([^`\n]+)`/g, '<code class="md-code">$1</code>');
  out = out.replace(/\*\*([^\n*]+?)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(https?:\/\/[A-Za-z0-9._~:\/?#\[\]@!$&'()*+,;=%\-]+)/g, function(url) {
    let clean = url;
    let tail = '';
    while (clean.length > 8 && /[.,;!?）)。，；！？》」】]$/.test(clean)) {
      tail = clean.slice(-1) + tail;
      clean = clean.slice(0, -1);
    }
    return '<a class="md-link" href="' + clean + '" data-href="' + clean + '">' + clean + '</a>' + tail;
  });
  for (let i = 0; i < imgs.length; i++) out = out.replace('@@MDIMG_' + i + '@@', imgs[i]);
  for (let i = 0; i < links.length; i++) out = out.replace('@@MDLINK_' + i + '@@', links[i]);
  out = out.replace(/^#{1,3}\s+(.+)$/gm, '<div class="md-h">$1</div>');
  out = out.replace(/^&gt;\s?(.*)$/gm, '<div class="md-bq">$1</div>');
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    if (blk.nativeLive) {
      const fid = 'lf_' + (++_liveFrameSeq);
      blk.fid = fid;
      const liveHtml =
        '<div class="md-live-card" data-cb="' + i + '">' +
          '<div class="md-live-stage"><iframe class="md-live-frame" scrolling="no" data-fid="' + fid + '" data-cb-frame="' + i + '" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups" referrerpolicy="no-referrer"></iframe></div>' +
        '</div>';
      out = out.replace('@@CODEBLOCK_' + i + '@@', liveHtml);
    } else {
      const foldBtn = '<button type="button" class="md-fold-btn" data-fold-cb="' + i + '">收起</button>';
      const copyBtn = '<button type="button" class="md-copy-btn" data-cb="' + i + '">' + COPY_ICON_SVG + '<span>复制</span></button>';
      const opsHtml = blk.previewable
        ? ('<div class="md-pre-ops">' + foldBtn + '<button type="button" class="md-pv-btn" data-daily-pv="' + i + '">▶ 预览</button>' + copyBtn + '</div>')
        : ('<div class="md-pre-ops">' + foldBtn + copyBtn + '</div>');
      const pvFid = blk.previewable ? ('ipv_' + (++_liveFrameSeq)) : '';
      blk.pvFid = pvFid;
      const inlinePvHtml = blk.previewable
        ? '<div class="md-inline-pv" style="display:none"><iframe class="md-inline-pv-frame" data-fid="' + pvFid + '" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups" referrerpolicy="no-referrer"></iframe></div>'
        : '';
      const codeHtml = '<div class="md-pre-wrap"><div class="md-pre-bar"><span class="md-lang">' + escHtml(blk.lang) + '</span>' + opsHtml + '</div><pre class="md-pre">' + escHtml(blk.code) + '</pre>' + inlinePvHtml + '</div>';
      out = out.replace('@@CODEBLOCK_' + i + '@@', codeHtml);
    }
  }
  return { html: out, blocks: blocks };
}
function setBubbleText(d, text) {
  const s = String(text || '');
  const isAi = d && d.className && (d.className.indexOf('ai') >= 0 || d.className.indexOf('ans') >= 0);
  if (isAi && (isCurrentTavernCard() || s.indexOf('**') >= 0 || s.indexOf('`') >= 0 || s.indexOf('http://') >= 0 || s.indexOf('https://') >= 0 || s.indexOf('](') >= 0 || s.indexOf('<style') >= 0 || s.indexOf('<!DOCTYPE') >= 0 || s.indexOf('<html') >= 0 || s.indexOf('<div ') >= 0 || s.indexOf('<%') >= 0 || /^#{1,3}\s|^>\s/m.test(s))) {
    if (isCurrentTavernCard() && typeof getHostTavernHelperApi === 'function') getHostTavernHelperApi();
    const r = renderSafeMarkdown(s);
    d.innerHTML = r.html;
    if (d.querySelectorAll) {
      d.querySelectorAll('.md-copy-btn').forEach(btn => {
        const idx = parseInt(btn.getAttribute('data-cb'), 10);
        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          const blk = r.blocks[idx];
          if (btn.getAttribute('data-mode') === 'fullscreen') {
            if (blk) openDailyCodePreview(blk.code, blk.lang, blk.lang === 'svg' ? 'SVG 全屏预览' : 'HTML 全屏预览');
            return;
          }
          copyTextSafe((blk && blk.code !== undefined) ? blk.code : (blk || ''), btn);
        });
      });
      d.querySelectorAll('iframe[data-cb-frame]').forEach(fr => {
        const idx = parseInt(fr.getAttribute('data-cb-frame'), 10);
        const blk = r.blocks[idx];
        if (blk && blk.nativeLive) {
          fr.addEventListener('load', () => {
            try {
              const doc = fr.contentDocument;
              if (doc && doc.body) {
                const act = doc.querySelector('.screen.active'); const h = act ? Math.max(act.offsetHeight || 0, act.scrollHeight || 0) + 40 : Math.max(doc.body.scrollHeight || 0, doc.body.offsetHeight || 0);
                if (h > 40) fr.style.height = Math.min(20000, h + 8) + 'px';
              }
            } catch (e) {}
          });
          fr.srcdoc = buildLiveSrcDoc(blk.code, blk.lang, blk.fid || '', false);
        }
      });
      d.querySelectorAll('[data-fold-cb]').forEach(btn => {
        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          const wrap = btn.closest('.md-pre-wrap');
          if (!wrap) return;
          const folded = wrap.classList.toggle('is-folded');
          btn.textContent = folded ? '展开' : '收起';
        });
      });
      const _askedCodeOnly = (function() {
        try {
          let prev = d.previousElementSibling;
          while (prev && !(prev.className && prev.className.indexOf('me') >= 0)) prev = prev.previousElementSibling;
          const ut = prev ? String(prev.textContent || '') : '';
          return /只输出代码|只要代码|纯代码|不要预览|别预览|直接输出代码|只给代码|仅输出代码|code\s*only|no\s*preview/i.test(ut);
        } catch (e) { return false; }
      })();
      d.querySelectorAll('[data-daily-pv]').forEach(btn => {
        const idx = parseInt(btn.getAttribute('data-daily-pv'), 10);
        const blk = r.blocks[idx];
        const wrap = btn.closest('.md-pre-wrap');
        if (!blk || !wrap) return;
        const preEl = wrap.querySelector('pre.md-pre');
        const pvBox = wrap.querySelector('.md-inline-pv');
        const pvFrame = pvBox ? pvBox.querySelector('iframe.md-inline-pv-frame') : null;
        const rightBtn = wrap.querySelector('.md-copy-btn');
        if (!preEl || !pvBox || !pvFrame) return;
        const setPreviewMode = (toPreview) => {
          if (toPreview) {
            if (!pvFrame.getAttribute('data-loaded')) {
              pvFrame.srcdoc = buildLiveSrcDoc(blk.code, blk.lang, blk.pvFid || ('ipv_' + idx), true);
              pvFrame.setAttribute('data-loaded', '1');
            }
            preEl.style.display = 'none';
            pvBox.style.display = 'block';
            btn.textContent = '</> 代码';
            if (rightBtn) {
              rightBtn.setAttribute('data-mode', 'fullscreen');
              rightBtn.innerHTML = '<span>⛶ 全屏</span>';
            }
          } else {
            pvBox.style.display = 'none';
            preEl.style.display = 'block';
            btn.textContent = '▶ 预览';
            if (rightBtn) {
              rightBtn.removeAttribute('data-mode');
              rightBtn.innerHTML = COPY_ICON_SVG + '<span>复制</span>';
            }
          }
        };
        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          setPreviewMode(pvBox.style.display === 'none');
        });
        // 默认直接预览展示；仅当用户明确强调只输出代码时默认展示代码页（两者随时可互切）
        if (!_askedCodeOnly) setPreviewMode(true);
      });
      d.querySelectorAll('[data-live-toggle]').forEach(btn => {
        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          const card = btn.closest('.md-live-card');
          if (!card) return;
          const st = card.querySelector('.md-live-stage'), sc = card.querySelector('.md-live-src');
          if (!st || !sc) return;
          const showSrc = sc.style.display === 'none';
          sc.style.display = showSrc ? 'block' : 'none';
          st.style.display = showSrc ? 'none' : 'block';
          btn.textContent = showSrc ? '预览' : '源码';
        });
      });
      d.querySelectorAll('img.md-img').forEach(img => {
        img.addEventListener('click', ev => {
          ev.stopPropagation();
          const lb = $('imgLightbox'), lbi = $('imgLightboxSrc');
          if (lb && lbi) { lbi.src = img.src; lb.style.display = 'flex'; }
        });
      });
      d.querySelectorAll('a.md-link').forEach(a => {
        a.addEventListener('click', ev => {
          ev.stopPropagation();
          const href = a.getAttribute('data-href') || a.getAttribute('href') || '';
          if (href && window.AppBridge && AppBridge.openUrl) {
            ev.preventDefault();
            AppBridge.openUrl(href);
          }
        });
      });
    }
    return;
  }
  if (s.indexOf('\u200b') < 0) { d.textContent = s; return; }
  d.innerHTML = escHtml(s).replace(/@\u200b([^\u200b]+)\u200b/g, '<span class="hl">@$1</span>');
}
function copyMsgText(text) {
  copyTextSafe(text, null);
}
async function deleteHistoryMessage(idx) {
  if (!currentId || !Number.isFinite(idx)) return;
  // #10 删除要二次确认，但按钮用正常色（常用按钮不需警惕色）
  if (!(await askConfirm('确定删除这条消息吗？删除后 AI 也不会再把它带入上下文。', '删除', '取消'))) return;
  try {
    const r = await fetch(API + '/agents/' + currentId + '/messages/' + idx, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId })
    });
    const d = await r.json();
    if (d.ok) await selectAgent(currentId, currentSessionId);
  } catch (e) { setStatus('删除失败', 'err'); }
}
/** #10 编辑：PUT 直接改持久化上下文，重渲染后 AI 读到的是新内容。 */
async function saveMsgEdit() {
  const text = $('meText').value;
  if (!currentId || msgMenuIdx < 0) return;
  try {
    const r = await fetch(API + '/agents/' + currentId + '/messages/' + msgMenuIdx, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId, content: text })
    });
    const d = await r.json();
    if (d.ok) { $('msgEdit').style.display = 'none'; await selectAgent(currentId, currentSessionId); }
    else setStatus('编辑失败', 'err');
  } catch (e) { setStatus('编辑失败', 'err'); }
}
function addTyping() {
  const d = document.createElement('div');
  d.className = 'msg ai streaming-bare';
  d.innerHTML = '<div class="op-status-line"><span class="sse-dot"></span><span class="sse-txt">正在连接…</span></div>';
  chatEl.appendChild(d);
  scrollBottom();
  return d;
}
function startThinkingTimer(d, t0) {
  d.className = 'msg ai streaming-bare';
  d.innerHTML = '<div class="op-status-line"><span class="sse-dot"></span><span class="sse-txt">正在连接… <span class="secs">0s</span></span></div>';
  typingTimer = setInterval(() => {
    if (!d.parentNode) { stopTypingTimer(); return; }
    const el = d.querySelector('.secs');
    if (el) el.textContent = Math.floor((Date.now() - t0) / 1000) + 's';
  }, 250);
}
function stopTypingTimer() { if (typingTimer) { clearInterval(typingTimer); typingTimer = null; } }
async function checkHealth() {
  try {
    const r = await fetch(API + '/health', { method: 'GET' });
    if (r.ok) setStatus('已连接', 'ok'); else setStatus('服务异常', 'err');
  } catch (e) { setStatus('无法连接服务', 'err'); }
}

// ---------- 智能体 ----------
function renderList() {
  agentListEl.innerHTML = '';
  agents.forEach(a => {
    const d = document.createElement('div');
    d.className = 'agent-item' + (a.id === currentId ? ' active' : '');
    const name = document.createElement('div');
    name.className = 'aname';
    name.textContent = brief(a.name, 12);
    name.title = a.name;
    const cnt = document.createElement('div');
    cnt.className = 'acount';
    const _totalCnt = (Array.isArray(a.sessions) && a.sessions.length) ? a.sessions.reduce((s, x) => s + (Number(x.count) || 0), 0) : (a.count || 0);
    cnt.textContent = _totalCnt + ' 条';
    d.title = a.setting || '';
    d.classList.add('has-ava');
    const _avaUrl = effectiveAvatarOf(a);
    if (_avaUrl) {
      const ava = document.createElement('img');
      ava.className = 'ag-ava-sm'; ava.src = _avaUrl; ava.alt = '';
      d.appendChild(ava);
    } else {
      const ph = document.createElement('div');
      ph.className = 'ag-ava-sm-ph';
      ph.innerHTML = SIDE_AVATAR_PLACEHOLDER_SVG;
      d.appendChild(ph);
    }
    const txtWrap = document.createElement('div');
    txtWrap.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;gap:2px';
    txtWrap.appendChild(name); txtWrap.appendChild(cnt);
    d.appendChild(txtWrap);
    d.addEventListener('click', () => {
      if (dragMode) return;   // v1.1.39 #3：拖拽删除模式下点击不切换（只用于拖拽）
      haptic(10);
      if (expandedAgentId === a.id) { expandedAgentId = ''; renderList(); return; }
      expandedAgentId = a.id;
      currentSessionId = a.activeSessionId || (a.sessions && a.sessions[0] && a.sessions[0].id) || '';
      renderList();
      if (a.id === currentId && chatEl && chatEl.children && chatEl.children.length > 0) return;
      selectAgent(a.id, currentSessionId);
    });
    bindAgentDrag(d, a);   // v1.1.39 #3：长按拖拽删除
    agentListEl.appendChild(d);
    if (expandedAgentId === a.id) {
      const box = document.createElement('div');
      box.className = 'agent-sessions open';
      (a.sessions || []).forEach(ss => {
        const row = document.createElement('div');
        row.className = 'sess-item' + (ss.id === currentSessionId ? ' on' : '');
        const nm = document.createElement('span'); nm.className = 'sname';
        nm.textContent = '💬 ' + (ss.name || '会话') + ' · ' + (ss.count || 0);
        const del = document.createElement('span'); del.className = 'sdel'; del.textContent = '删除';
        row.appendChild(nm); row.appendChild(del);
        row.addEventListener('click', (ev) => {
          ev.stopPropagation();
          currentSessionId = ss.id;
          fetch(API + '/agents/' + encodeURIComponent(a.id) + '/sessions/' + encodeURIComponent(ss.id), {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: true })
          }).then(r => r.text()).catch(() => {});
          selectAgent(a.id, ss.id);
          renderList();
        });
        let delArmed = false, delTimer = null;
        const disarmDel = () => { delArmed = false; del.textContent = '删除'; if (del.classList) del.classList.remove('armed'); if (delTimer) { clearTimeout(delTimer); delTimer = null; } if (sdelDisarm === disarmDel) sdelDisarm = null; };   // v1.1.43 #3：解除全局登记
        del.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          haptic(10);
          if (!delArmed) {   // v1.1.42 #2：第一次点击 → 变红色"确认"（两段式内联确认，无弹窗）
            if ((a.sessions || []).length <= 1) { notify('这是最后一个会话，无法删除'); return; }
            if (sdelDisarm && sdelDisarm !== disarmDel) sdelDisarm();   // v1.1.43 #3：同一时刻只允许一个处于确认态
            delArmed = true; del.textContent = '确认'; if (del.classList) del.classList.add('armed');
            sdelDisarm = disarmDel;   // v1.1.43 #3：登记，供"点任意空白取消"使用
            delTimer = setTimeout(disarmDel, 3000);   // 3 秒未确认自动复位
            return;
          }
          disarmDel();
          if (window._sessMutating) return;
          window._sessMutating = true;
          try {
            const wasCurrent = (a.id === currentId && ss.id === currentSessionId);
            const ac = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            const tId = ac ? setTimeout(() => { try { ac.abort(); } catch (e) {} }, 10000) : null;
            let dr;
            try {
              dr = await fetch(API + '/agents/' + encodeURIComponent(a.id) + '/sessions/' + encodeURIComponent(ss.id), {
                method: 'DELETE', signal: ac ? ac.signal : undefined
              });
              await dr.text().catch(() => '');
            } finally {
              if (tId) clearTimeout(tId);
            }
            if (!dr || !dr.ok) {
              if (typeof showToast === 'function') showToast('删除会话失败');
              return;
            }
            await loadAgents();
            if (wasCurrent) {
              currentSessionId = '';
              await selectAgent(a.id, '');
            }
          } catch (e) {
            if (typeof showToast === 'function') showToast('删除会话异常，请重试');
          } finally {
            window._sessMutating = false;
          }
        });
        box.appendChild(row);
      });
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'sess-add'; add.textContent = '＋ 新建会话';
      add.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        haptic(10);
        if (window._sessMutating) return;
        window._sessMutating = true;
        add.disabled = true;
        try {
          const ac2 = (typeof AbortController !== 'undefined') ? new AbortController() : null;
          const tId2 = ac2 ? setTimeout(() => { try { ac2.abort(); } catch (e) {} }, 10000) : null;
          let r, rawTxt = '';
          try {
            r = await fetch(API + '/agents/' + encodeURIComponent(a.id) + '/sessions', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
              signal: ac2 ? ac2.signal : undefined
            });
            rawTxt = await r.text().catch(() => '');
          } finally {
            if (tId2) clearTimeout(tId2);
          }
          if (!r || !r.ok) {
            if (typeof showToast === 'function') showToast('新建会话失败（HTTP ' + (r ? r.status : 0) + '）');
            return;
          }
          const d2 = rawTxt ? JSON.parse(rawTxt) : {};
          if (d2 && d2.session) currentSessionId = d2.session.id;
          await loadAgents();
          await selectAgent(a.id, currentSessionId);
        } catch (e) {
          if (typeof showToast === 'function') showToast('新建会话失败，请重试');
        } finally {
          window._sessMutating = false;
          add.disabled = false;
        }
      });
      box.appendChild(add);
      agentListEl.appendChild(box);
    }
  });
}
async function loadAgents() {
  try {
    if (window.__roleResourcesReady) {
      await Promise.race([window.__roleResourcesReady, new Promise(r => setTimeout(r, 4000))]);
    }
    const r = await fetch(API + '/agents', { method: 'GET' });
    const data = await r.json();
    agents = data.agents || [];
    renderList();
    if (!agents.length) showEmpty();
    else if (!currentId || !agents.find(a => a.id === currentId)) {
      let savedId = '', savedSid = '';
      try {
        savedId = localStorage.getItem('helper_last_agent_id') || '';
        savedSid = localStorage.getItem('helper_last_session_id') || '';
      } catch (e) {}
      const pick = (savedId && agents.find(a => a.id === savedId)) ? savedId : agents[0].id;
      await selectAgent(pick, pick === savedId ? savedSid : '');
    }
  } catch (e) { setStatus('加载智能体失败', 'err'); }
}
function showEmpty() {
  chatPanelEl.style.display = 'none';
  emptyEl.style.display = 'flex';
}
let _selectAgentSeq = 0;
let _viewerDetached = false;
let _activeResumeAbort = null;
function detachCurrentStreamViewer() {
  if (pendingAbort) {
    _viewerDetached = true;
    try { pendingAbort.abort(); } catch (e) {}
    pendingAbort = null;
  }
  if (_activeResumeAbort) {
    try { _activeResumeAbort.abort(); } catch (e) {}
    _activeResumeAbort = null;
  }
  busy = false;
  isModelOutputting = false;
  if (sendBtn) {
    sendBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
    sendBtn.classList.remove('cancel');
    sendBtn.disabled = false;
  }
  if (typeof updateForceSendVisibility === 'function') updateForceSendVisibility();
}
async function selectAgent(id, sid) {
  const mySeq = ++_selectAgentSeq;
  detachCurrentStreamViewer();
  const nextAg = agents.find(x => x.id === id);
  const nextPsId = nextAg && nextAg.cardConfig ? nextAg.cardConfig.presetId : '';
  const nextPs = (nextPsId && typeof presets !== 'undefined' && Array.isArray(presets)) ? presets.find(p => p.id === nextPsId) : null;
  const nextHasCatGod = !!(nextPs && Array.isArray(nextPs.helperScripts) && nextPs.helperScripts.some(s => s && String(s.content || '').indexOf('CatGodOracle') >= 0));
  teardownTavernRuntime(id !== currentId && !nextHasCatGod);
  try {
    if (typeof sid === 'string' && sid) currentSessionId = sid;
    const [r, sr] = await Promise.all([
      fetch(API + '/agents/' + id, { method: 'GET' }),
      fetch(API + '/agents/' + id + '/sessions', { method: 'GET' })
    ]);
    if (mySeq !== _selectAgentSeq) return;
    const data = await r.json();
    if (mySeq !== _selectAgentSeq) return;
    if (data.error) { setStatus('智能体不存在', 'err'); return; }
    const a = data.agent;
    let msgs = a.messages || [];
    try {
      const sd = await sr.json();
      const target = currentSessionId || sd.activeSessionId;
      const hit = (sd.sessions || []).find(x => x.id === target) || (sd.sessions || [])[0];
      if (hit) { msgs = hit.messages || []; currentSessionId = hit.id; }
    } catch (e) { /* 老网关无会话路由时用 a.messages */ }
    currentId = a.id;
    agents = agents.map(x => x.id === a.id
      ? Object.assign({}, x, { name: a.name, setting: a.setting, avatar: a.avatar || x.avatar || '', count: (a.messages || []).length }) : x);
    renderList();
    applyRoleAura(a.avatar || '');
    agentNameEl.textContent = brief(a.name, 20);
    agentNameEl.title = a.name;
    agentSettingEl.textContent = brief(a.setting, 60) || '无设定';
    agentSettingEl.title = a.setting || '';
    chatEl.innerHTML = '';
    const allMsgs = msgs || [];
    const PAGE_SIZE = 30;
    let renderStart = Math.max(0, allMsgs.length - PAGE_SIZE);
    window._chatPageOffset = renderStart;

    const buildMsgNodes = (m, mIdx) => {
      const frag = document.createDocumentFragment();
      let d = null;
      if (m.role === 'user') {
        d = document.createElement('div');
        d.className = 'msg user';
        setBubbleText(d, m.content || '');
        bindLongPress(d);
        frag.appendChild(d);
      } else {
        const rawStr = String(m.content || '');
        if (m.compressed || rawStr.indexOf('【上下文已压缩') === 0) {
          const cDiv = document.createElement('div');
          cDiv.className = 'comp-card';
          const nlIdx = rawStr.indexOf('\n');
          const titleLine = nlIdx > 0 ? rawStr.slice(0, nlIdx).replace(/[【】]/g, '') : '上下文已压缩';
          const bodyTxt = nlIdx > 0 ? rawStr.slice(nlIdx + 1).trim() : rawStr;
          const origArr = Array.isArray(m.compressedOriginals) ? m.compressedOriginals : [];
          const origHtml = origArr.length
            ? ('<div class="comp-orig-wrap"><div class="comp-orig-hd"><span>查看被压缩原文（' + origArr.length + ' 条）</span><span class="comp-orig-chev"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span></div><div class="comp-orig-list"></div></div>')
            : '';
          cDiv.innerHTML = '<div class="comp-hd"><span>🗜 ' + escHtml(titleLine) + '</span><span class="comp-tog">查看摘要 ▾</span></div><div class="comp-bd"><div>' + escHtml(bodyTxt) + '</div>' + origHtml + '</div>';
          cDiv.querySelector('.comp-hd').addEventListener('click', () => {
            const prevTop = chatEl ? chatEl.scrollTop : 0;
            const o = cDiv.classList.toggle('open');
            cDiv.querySelector('.comp-tog').textContent = o ? '收起 ▴' : '查看摘要 ▾';
            if (chatEl) chatEl.scrollTop = prevTop;
          });
          const origHd = cDiv.querySelector('.comp-orig-hd');
          if (origHd) {
            let origBuilt = false;
            origHd.addEventListener('click', ev => {
              ev.stopPropagation();
              const prevTop = chatEl ? chatEl.scrollTop : 0;
              const wrap = cDiv.querySelector('.comp-orig-wrap');
              if (!origBuilt) {
                origBuilt = true;
                const listEl = cDiv.querySelector('.comp-orig-list');
                if (listEl) {
                  let itemsHtml = '';
                  origArr.forEach(om => {
                    const rLbl = (om && om.role === 'user') ? '用户' : '助手';
                    const oc = String((om && om.content) || '').replace(/<(think|thinking|reasoning|thought)>[\s\S]*?<\/\1>/gi, '').trim();
                    if (oc) itemsHtml += '<div class="comp-orig-item"><span class="comp-orig-role">' + rLbl + '：</span>' + escHtml(oc) + '</div>';
                  });
                  listEl.innerHTML = itemsHtml || '<div class="comp-orig-item">（无原文内容）</div>';
                }
              }
              if (wrap) wrap.classList.toggle('open');
              if (chatEl) chatEl.scrollTop = prevTop;
            });
          }
          frag.appendChild(cDiv);
          return frag;
        }
        if (rawStr.indexOf('（本轮回答未完成：') === 0 && rawStr.indexOf('请勿假装已经回答过') >= 0) return frag;
        const cleanRaw = rawStr.replace(/\n*（系统记录：[\s\S]*$/, '').trim();
        const wasCanceled = !!m.interrupted || String(m.content || '').indexOf('（系统记录：') >= 0;
        if (cleanRaw) {
          d = document.createElement('div');
          d.className = 'msg ai';
          bindLongPress(d);
          renderAnswerInto(d, parseAnswer(cleanRaw), undefined, m.toolCalls || []);
          frag.appendChild(d);
        }
        if (wasCanceled) {
          const cn = document.createElement('div');
          cn.className = 'msg cancel-note';
          cn.textContent = '已取消生成';
          frag.appendChild(cn);
        }
      }
      if (d && d.dataset) d.dataset.msgIdx = String(mIdx);
      if (d && m.role !== 'user' && (m.elapsedMs > 0 || m.promptTokens > 0 || m.completionTokens > 0)) {
        const meta = document.createElement('div');
        meta.className = 'msg-meta';
        if (m.elapsedMs > 0) meta.setAttribute('data-ms', String(m.elapsedMs));
        if (m.promptTokens > 0) meta.setAttribute('data-pt', String(m.promptTokens));
        if (m.completionTokens > 0) meta.setAttribute('data-ct', String(m.completionTokens));
        meta.textContent = fmtReplyMeta(m.elapsedMs || 0, m.promptTokens || 0, m.completionTokens || 0);
        frag.appendChild(meta);
      }
      return frag;
    };

    const mountLoadMore = () => {
      const oldBtn = chatEl.querySelector('.load-more-btn');
      if (oldBtn) oldBtn.remove();
      if (renderStart <= 0) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'load-more-btn';
      btn.textContent = '加载更早消息（还有 ' + renderStart + ' 条）';
      btn.addEventListener('click', () => {
        const prevH = chatEl.scrollHeight;
        const nextStart = Math.max(0, renderStart - PAGE_SIZE);
        const batch = document.createDocumentFragment();
        for (let k = nextStart; k < renderStart; k++) batch.appendChild(buildMsgNodes(allMsgs[k], k));
        renderStart = nextStart;
        window._chatPageOffset = renderStart;
        btn.remove();
        chatEl.insertBefore(batch, chatEl.firstChild);
        mountLoadMore();
        chatEl.scrollTop += (chatEl.scrollHeight - prevH);
      });
      chatEl.insertBefore(btn, chatEl.firstChild);
    };

    const initFrag = document.createDocumentFragment();
    for (let k = renderStart; k < allMsgs.length; k++) initFrag.appendChild(buildMsgNodes(allMsgs[k], k));
    chatEl.appendChild(initFrag);
    mountLoadMore();
    autoFollowBottom = true;
    scrollBottom(true);
    chatPanelEl.style.display = 'flex';
    emptyEl.style.display = 'none';
    loadSessionVars();
    try {
      localStorage.setItem('helper_last_agent_id', currentId || '');
      localStorage.setItem('helper_last_session_id', currentSessionId || '');
    } catch (e) {}
    setStatus('已连接', 'ok');
    checkAndResumeActiveTask(currentId, currentSessionId, mySeq);
  } catch (e) { setStatus('加载智能体失败', 'err'); }
}

async function checkAndResumeActiveTask(aid, sid, expectSeq) {
  if (!aid) return;
  try {
    const r = await fetch(API + '/agents/' + encodeURIComponent(aid) + '/active_task?sessionId=' + encodeURIComponent(sid || ''));
    if (!r.ok) return;
    const d = await r.json();
    if (expectSeq !== undefined && expectSeq !== _selectAgentSeq) return;
    if (aid !== currentId || (sid && sid !== currentSessionId)) return;
    if (!d || !d.active) return;
    attachToActiveStream(aid, sid || currentSessionId || '', d.startedAt || Date.now());
  } catch (e) {}
}

async function attachToActiveStream(aid, sid, startedAt, retryCount) {
  const attempt = Number(retryCount) || 0;
  if (_activeResumeAbort) { try { _activeResumeAbort.abort(); } catch (e) {} }
  const ac = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  _activeResumeAbort = ac;
  busy = true;
  isModelOutputting = true;
  if (sendBtn) {
    sendBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>';
    sendBtn.classList.add('cancel');
    sendBtn.disabled = false;
  }
  const existingResume = chatEl.querySelector('.msg.ai[data-resume-job="1"]');
  const typing = existingResume || document.createElement('div');
  typing.className = 'msg ai streaming-bare';
  typing.setAttribute('data-resume-job', '1');
  if (!existingResume) {
    typing.innerHTML = '';
    bindLongPress(typing);
    chatEl.appendChild(typing);
  }
  scrollBottom();
  let accThink = '', accText = '', gotDone = false;
  const syncView = (thinkOpen) => {
    const bodyShow = isCurrentTavernCard() ? filterStreamingTavernText(accText) : accText;
    activeStreamThink = accThink;
    activeStreamPartial = accText;
    renderAnswerInto(typing, { think: accThink, body: bodyShow }, bodyShow, [], { open: !!thinkOpen });
    scrollBottom();
  };
  try {
    const sr = await fetch(API + '/agents/' + encodeURIComponent(aid) + '/active_stream?sessionId=' + encodeURIComponent(sid || ''), {
      method: 'GET', signal: ac ? ac.signal : undefined
    });
    if (!sr.ok || !sr.body || typeof sr.body.getReader !== 'function') throw new Error('stream unavailable');
    const reader = sr.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buf = '', evType = '', dataLines = [];
    const handleEv = (type, raw) => {
      let obj = null;
      try { obj = JSON.parse(raw); } catch (e) { return; }
      if (aid !== currentId) return;
      if (type === 'think') {
        accThink += (obj.text || '');
        syncView(!accText);
      } else if (type === 'delta') {
        accText += (obj.text || '');
        syncView(false);
      } else if (type === 'done') {
        gotDone = true;
      }
    };
    while (true) {
      const ch = await reader.read();
      if (ch.done) break;
      buf += decoder.decode(ch.value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, '');
        buf = buf.slice(nl + 1);
        if (line === '') {
          if (dataLines.length) handleEv(evType || 'message', dataLines.join('\n'));
          evType = ''; dataLines = [];
        } else if (line.startsWith('event:')) evType = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  } finally {
    if (_activeResumeAbort === ac) _activeResumeAbort = null;
  }
  if (aid !== currentId) return;
  if (gotDone) {
    busy = false; isModelOutputting = false;
    if (sendBtn) {
      sendBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
      sendBtn.classList.remove('cancel');
    }
    try { await selectAgent(currentId, currentSessionId); } catch (e) {}
    return;
  }
  // 如果 SSE 意外提前断掉，立刻补查 active_task：已跑完就刷落盘结果，还在跑就自动重连续流，绝不卡住！
  try {
    const chk = await fetch(API + '/agents/' + encodeURIComponent(aid) + '/active_task?sessionId=' + encodeURIComponent(sid || ''));
    if (chk.ok) {
      const d = await chk.json();
      if (aid !== currentId) return;
      if (d && d.active && attempt < 15) {
        setTimeout(() => { if (currentId === aid) attachToActiveStream(aid, sid, startedAt, attempt + 1); }, 600);
        return;
      }
      busy = false; isModelOutputting = false;
      if (sendBtn) {
        sendBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
        sendBtn.classList.remove('cancel');
      }
      if (d && (d.status === 'done' || d.status === 'error')) {
        await selectAgent(currentId, currentSessionId);
      } else {
        typing.remove();
      }
      return;
    }
  } catch (e) {}
  busy = false; isModelOutputting = false;
  if (sendBtn) {
    sendBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
    sendBtn.classList.remove('cancel');
  }
}

document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !currentId) return;
  try {
    const r = await fetch(API + '/agents/' + encodeURIComponent(currentId) + '/active_task?sessionId=' + encodeURIComponent(currentSessionId || ''));
    if (!r.ok) return;
    const d = await r.json();
    if (!d) return;
    if (d.active && !busy) {
      attachToActiveStream(currentId, currentSessionId || '', d.startedAt || Date.now());
    } else if (!d.active && (d.status === 'done' || d.status === 'error') && d.finishedAt && (!window.__lastSyncedFinishTs || d.finishedAt > window.__lastSyncedFinishTs)) {
      window.__lastSyncedFinishTs = d.finishedAt;
      await selectAgent(currentId, currentSessionId);
    }
  } catch (e) {}
});
let pendingModalAvatar = '';
const DEFAULT_AVATAR_SVG = '<svg width="100%" height="100%" viewBox="0 0 24 24" fill="currentColor" style="display:block;opacity:.45"><circle cx="12" cy="8.0" r="4.3"/><path d="M3 22.6c1-5.1 4.5-8.0 9-8.0s8 2.9 9 8.0z"/></svg>';
const SIDE_AVATAR_PLACEHOLDER_SVG = '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" style="display:block;opacity:.42"><circle cx="12" cy="8.8" r="4.3"/><path d="M3.5 22c.8-4.8 4.1-7.6 8.5-7.6s7.7 2.8 8.5 7.6z"/></svg>';
function syncModalAvatarPreview() {
  const prev = $('fAvatarPreview'), clr = $('fClearAvatarBtn');
  if (!prev) return;
  if (pendingModalAvatar) {
    prev.classList.add('has-img');
    prev.innerHTML = '<img src="' + pendingModalAvatar + '" alt="" />';
    if (clr) clr.style.display = 'inline-flex';
  } else {
    prev.classList.remove('has-img');
    prev.innerHTML = DEFAULT_AVATAR_SVG;
    if (clr) clr.style.display = 'none';
  }
}
function openModal(a) {
  pendingModalAvatar = a ? effectiveAvatarOf(a) : '';
  if (a && a.id) {
    editingId = a.id;
    modalTitleEl.textContent = '编辑角色卡';
    fOkEl.textContent = '保存';
    fNameEl.value = a.name || '';
    fSettingEl.value = a.setting || '';
    if ($('fFirstMes')) $('fFirstMes').value = a.firstMes || '';
    if ($('fImportTavern')) $('fImportTavern').style.display = 'none';
    const boundWbs = (typeof worldbooks !== 'undefined' ? worldbooks : []).filter(w => w.boundAgentId === a.id);
    if ($('fBoundWbRow') && $('fBoundWbName')) {
      if (boundWbs.length) {
        $('fBoundWbName').textContent = boundWbs.map(w => w.name).join('、');
        $('fBoundWbRow').style.display = 'block';
      } else {
        $('fBoundWbRow').style.display = 'none';
      }
    }
  } else {
    editingId = null;
    modalTitleEl.textContent = '新建角色卡';
    fOkEl.textContent = '创建';
    fNameEl.value = ''; fSettingEl.value = ''; if ($('fFirstMes')) $('fFirstMes').value = '';
    if ($('fImportTavern')) $('fImportTavern').style.display = '';
    if ($('fBoundWbRow')) $('fBoundWbRow').style.display = 'none';
  }
  syncModalAvatarPreview();
  $('agFormTip').textContent = '';
  modalEl.style.display = 'flex';
  const _mb = modalEl.querySelector('.modal-box');
  if (_mb) _mb.scrollTop = 0;
}
function openEdit() {
  if (!currentId) return;
  const a = agents.find(x => x.id === currentId);
  if (a) openModal(a);
}
function closeModal() {
  editingId = null;
  modalEl.style.display = 'none';
}
function toggleSidebar() { sidebarEl.classList.toggle('collapsed'); }
async function saveAgent() {
  const name = fNameEl.value.trim();
  if (!name) return;
  const setting = fSettingEl.value.trim();
  try {
    let r;
    const payload = {
      name: name,
      setting: setting,
      firstMes: ($('fFirstMes') ? $('fFirstMes').value.trim() : ''),
      avatar: pendingModalAvatar || ''
    };
    if (editingId) {
      r = await fetch(API + '/agents/' + editingId, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } else {
      r = await fetch(API + '/agents', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    }
    const data = await r.json();
    if (data.agent) {
      closeModal();
      await loadAgents();
      if (typeof renderRoleCardManager === 'function') renderRoleCardManager();
      await selectAgent(data.agent.id);
    } else if (r.status === 409 || data.error === 'name exists') {   // v1.1.22 #3：与技能同款，表单下方提示
      $('agFormTip').textContent = '智能体名已存在，请换一个名字';
    }
  } catch (e) { setStatus('保存失败', 'err'); }
}
/** v1.1.39 #2：顶栏「删除」改为删除当前会话（入口从列表迁移到此，二次确认文案与列表删会话完全一致）。
 *  删除智能体的入口改由需求3「长按拖到垃圾桶」承担。仅剩一个会话时不删除并提示。 */
async function deleteCurrentSession() {
  if (!currentId) return;
  const a = agents.find(x => x.id === currentId);
  const list = (a && a.sessions) || [];
  if (list.length <= 1) { notify('这是最后一个会话，无法删除'); return; }
  const sid = currentSessionId || list[0].id;
  if (!(await askConfirm('确定删除该会话吗？该会话的历史消息会一并删除，且不可恢复。', '删除', '取消'))) return;
  try {
    const drTop = await fetch(API + '/agents/' + encodeURIComponent(currentId) + '/sessions/' + encodeURIComponent(sid), { method: 'DELETE' });
    await drTop.text().catch(() => '');
    if (currentSessionId === sid) currentSessionId = '';
    await loadAgents();
    selectAgent(currentId, '');
  } catch (e) { setStatus('删除会话失败', 'err'); }
}
// ---------- v1.1.39 #3：长按拖拽删除智能体（垃圾桶 + 跟手幽灵 + 抖动 + 震动） ----------
let dragMode = false;       // 拖拽删除模式（一次长按后持续，直到返回键退出）
let dragActiveId = null;    // 当前正被手指拖着（幽灵跟手）的智能体 id
function vibrate(ms) {      // 震动 helper：优先原生 AppBridge.vibrate，回落 navigator.vibrate
  ms = ms || 15;
  try {
    if (window.AppBridge && window.AppBridge.vibrate) window.AppBridge.vibrate(ms);
    else if (navigator.vibrate) navigator.vibrate(ms);
  } catch (e) { /* 不支持则忽略 */ }
}
function overTrash(x, y) {
  const t = $('trashBtn'); if (!t || !t.getBoundingClientRect) return false;
  const tr = t.getBoundingClientRect();
  const g = $('dragGhost');
  if (g && g.classList && g.classList.contains('show') && g.getBoundingClientRect) {
    const gr = g.getBoundingClientRect();
    if (gr.width > 0 && gr.height > 0) {
      return !(gr.right < tr.left || gr.left > tr.right || gr.bottom < tr.top || gr.top > tr.bottom);
    }
  }
  return x >= tr.left && x <= tr.right && y >= tr.top && y <= tr.bottom;
}
function showGhost(a, x, y, srcEl) {
  const g = $('dragGhost'); if (!g || !a) return;
  g.innerHTML = '';
  if (srcEl && srcEl.getBoundingClientRect) {
    const r = srcEl.getBoundingClientRect();
    g.style.width = Math.round(r.width) + 'px';
    g.style.height = Math.round(r.height) + 'px';
  }
  const _totalCnt = (Array.isArray(a.sessions) && a.sessions.length) ? a.sessions.reduce((s, it) => s + (Number(it.count) || 0), 0) : (a.count || 0);
  g.className = 'show has-ava';
  const nm = document.createElement('div'); nm.className = 'aname'; nm.textContent = brief(a.name, 12);
  const ct = document.createElement('div'); ct.className = 'acount';
  ct.textContent = _totalCnt + ' 条';
  const _gAva = effectiveAvatarOf(a);
  if (_gAva) {
    const ava = document.createElement('img'); ava.className = 'ag-ava-sm'; ava.src = _gAva; ava.alt = '';
    g.appendChild(ava);
  } else {
    const ph = document.createElement('div'); ph.className = 'ag-ava-sm-ph'; ph.innerHTML = SIDE_AVATAR_PLACEHOLDER_SVG;
    g.appendChild(ph);
  }
  const tw = document.createElement('div');
  tw.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;gap:2px';
  tw.appendChild(nm); tw.appendChild(ct);
  g.appendChild(tw);
  g.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) translate(-50%,-50%)';
}
function moveGhost(x, y) {
  const g = $('dragGhost'); if (!g) return;
  g.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) translate(-50%,-50%)';
}
function hideGhost() { const g = $('dragGhost'); if (g) { g.classList.remove('show'); g.style.transform = ''; } }
function enterDragMode() {
  if (dragMode) return;
  dragMode = true;
  document.body.classList.add('dragging');
}
function stopDragMode() {
  dragMode = false; dragActiveId = null;
  document.body.classList.remove('dragging');
  const t = $('trashBtn'); if (t) { t.classList.remove('show'); t.classList.remove('armed'); }
  hideGhost();
  renderList();
}
async function persistAgentOrder() {
  try {
    const ids = agents.map(x => x.id);
    await fetch(API + '/agents/reorder', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids })
    });
  } catch (e) {}
}
async function dropDrag(aid) {   // 拖入红色垃圾桶 = 二次确认后才播放搅碎音效并真删
  const a = agents.find(x => x.id === aid); if (!a) return;
  vibrate(30);
  if (!(await askConfirm('确定删除该角色卡及其所有对话吗？', '删除', '取消'))) {
    const t = $('trashBtn'); if (t) t.classList.remove('armed');
    return;
  }
  vibrate(45);
  playTrashSound();
  const boundWbs = (typeof worldbooks !== 'undefined' && Array.isArray(worldbooks))
    ? worldbooks.filter(w => w && w.boundAgentId === aid)
    : [];
  const delName = a.name || '角色卡';
  try {
    await fetch(API + '/agents/' + aid, { method: 'DELETE' });
    if (currentId === aid) currentId = null;
    await loadAgents();
    if (typeof loadRoleResources === 'function') await loadRoleResources();
    if (!agents.length) { showEmpty(); stopDragMode(); }
    notifyDeletedAgentWithWorldbooks(delName, boundWbs);
  } catch (e) { setStatus('删除失败', 'err'); }
}
function bindAgentDrag(d, a) {   // 长按拖拽：进入抖动模式时不主动弹出卡片锁定手指，仅在手指真正拖动时才跟手显现
  if (!d || !d.addEventListener) return;
  d.dataset.agentId = a.id;
  let lpTimer = null, downX = 0, downY = 0, orderDirty = false, ghostShown = false, wasInTrash = false;
  d.addEventListener('contextmenu', (ev) => { if (ev.preventDefault) ev.preventDefault(); return false; });
  d.addEventListener('selectstart', (ev) => { if (ev.preventDefault) ev.preventDefault(); });
  d.addEventListener('touchstart', (ev) => {
    const t = ev.touches && ev.touches[0]; if (!t) return;
    downX = t.clientX; downY = t.clientY; orderDirty = false; ghostShown = false; wasInTrash = false;
    if (dragMode) {
      dragActiveId = a.id; vibrate(10);
    } else {
      lpTimer = setTimeout(() => {
        lpTimer = null; dragActiveId = a.id; enterDragMode(); vibrate();
      }, 480);
    }
  });
  d.addEventListener('touchmove', (ev) => {
    const t = ev.touches && ev.touches[0]; if (!t) return;
    if (!dragActiveId) {
      const dx = t.clientX - downX, dy = t.clientY - downY;
      if (dx * dx + dy * dy > 64 && lpTimer) { clearTimeout(lpTimer); lpTimer = null; d.classList.remove('dragging-src'); }
      return;
    }
    if (!ghostShown) {
      const dx = t.clientX - downX, dy = t.clientY - downY;
      if (dx * dx + dy * dy < 36) return;
      ghostShown = true;
      const trShow = $('trashBtn'); if (trShow) trShow.classList.add('show');
      if (expandedAgentId === a.id) { expandedAgentId = ''; renderList(); }
      const freshEl = agentListEl && agentListEl.querySelector('.agent-item[data-agent-id="' + a.id + '"]');
      if (freshEl) freshEl.classList.add('dragging-src');
      showGhost(a, t.clientX, t.clientY, freshEl || d);
    } else {
      moveGhost(t.clientX, t.clientY);
    }
    const inTrash = overTrash(t.clientX, t.clientY);
    if (inTrash && !wasInTrash) vibrate(18);
    wasInTrash = inTrash;
    const tr = $('trashBtn'); if (tr) tr.classList.toggle('armed', inTrash);
    // 仅当被拖拽角色卡左侧边缘落在其他角色卡左半部分内，才触发换位排序与震动（向右拖往垃圾桶绝不误触）
    const gEl = $('dragGhost');
    const gr = (gEl && gEl.classList && gEl.classList.contains('show') && gEl.getBoundingClientRect) ? gEl.getBoundingClientRect() : null;
    if (!inTrash && agentListEl && gr) {
      const srcEl = agentListEl.querySelector('.agent-item[data-agent-id="' + dragActiveId + '"]');
      const items = Array.from(agentListEl.querySelectorAll('.agent-item'));
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it === srcEl) continue;
        const rect = it.getBoundingClientRect();
        if (gr.left > rect.left + rect.width / 2) continue;
        const midY = rect.top + rect.height / 2;
        const srcIdx = agents.findIndex(x => x.id === dragActiveId);
        const tgtId = it.dataset.agentId;
        const tgtIdx = agents.findIndex(x => x.id === tgtId);
        if (srcIdx >= 0 && tgtIdx >= 0) {
          if ((srcIdx < tgtIdx && t.clientY > midY) || (srcIdx > tgtIdx && t.clientY < midY)) {
            const moved = agents.splice(srcIdx, 1)[0];
            agents.splice(tgtIdx, 0, moved);
            if (expandedAgentId === tgtId) {
              expandedAgentId = '';
              const openSess = agentListEl.querySelector('.agent-sessions.open');
              if (openSess) openSess.remove();
            }
            if (srcEl) {
              if (srcIdx < tgtIdx) agentListEl.insertBefore(srcEl, it.nextSibling);
              else agentListEl.insertBefore(srcEl, it);
            }
            orderDirty = true;
            haptic(6);
            break;
          }
        }
      }
    }
    if (ev.preventDefault) ev.preventDefault();
  });
  const end = (ev) => {
    if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    const srcEl = agentListEl && dragActiveId ? agentListEl.querySelector('.agent-item[data-agent-id="' + dragActiveId + '"]') : d;
    if (srcEl) srcEl.classList.remove('dragging-src');
    if (dragActiveId) {
      const t = (ev.changedTouches && ev.changedTouches[0]) || null;
      const x = t ? t.clientX : downX, y = t ? t.clientY : downY;
      const aid = dragActiveId; dragActiveId = null;
      const hitTrash = ghostShown && overTrash(x, y);
      hideGhost();
      const tr = $('trashBtn'); if (tr) { tr.classList.remove('armed'); tr.classList.remove('show'); }
      if (hitTrash) { dropDrag(aid); }
      else if (orderDirty) { persistAgentOrder(); }
    }
  };
  d.addEventListener('touchend', end);
  d.addEventListener('touchcancel', end);
}
/** 清除当前会话的历史上下文，会话本身保留。 */
async function clearChat() {
  if (!currentId) return;
  if (!(await askConfirm('确定清除该会话的历史上下文吗？此会话会保留', '清除', '取消'))) return;
  try {
    const r = await fetch(API + '/agents/' + currentId + '/clear', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId })
    });
    const data = await r.json();
    if (data.ok) {
      chatEl.innerHTML = '';
      await loadAgents();
      await selectAgent(currentId);
    }
  } catch (e) { setStatus('清除失败', 'err'); }
}
async function send() {
  const text = inputEl.value.trim();
  const hasAttach = pendingImages.length > 0 || pendingFiles.length > 0;
  if ((!text && !hasAttach) || busy) return;
  if (!currentId) { addMsg('请先创建或选择一个智能体', 'err'); return; }
  const reqAgentId = currentId;
  const reqSessionId = currentSessionId;
  autoFollowBottom = true;
  busy = true;
  closeAtList();   // v1.1.20 #2：发送时收起 @ 列表
  sendBtn.innerHTML = STOP_ICON_SVG; sendBtn.classList.add('cancel'); isModelOutputting = false; activeStreamPartial = ''; activeStreamThink = ''; sendBtn.disabled = false;
  const tStart = Date.now();
  pendingAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  const attNames = pendingImages.map(x => '🖼 ' + x.name).concat(pendingFiles.map(x => '📄 ' + x.name));
  const onlyImages = pendingImages.length > 0 && pendingFiles.length === 0;
  const onlyFiles = pendingFiles.length > 0 && pendingImages.length === 0;
  // v1.1.20 #1/#3：从「激活 token」(@\u200b名\u200b) 提取被点选的技能名，作为显式激活名单。
  // 只有点列表产生的 token 才算激活；手打 @1 无零宽标记 → 不激活、不高亮。
  const activeSkills = [];
  {
    const re = /@\u200b([^\u200b]+)\u200b/g;
    let mm; while ((mm = re.exec(text)) !== null) {
      const nm = mm[1]; if (activeSkills.indexOf(nm) < 0) activeSkills.push(nm);
    }
    const cleanTxt = text.replace(/\u200b/g, '');
    (skills || []).forEach(s => {
      const nm = s && s.name ? String(s.name).trim() : '';
      if (nm && activeSkills.indexOf(nm) < 0 && cleanTxt.indexOf('@' + nm) >= 0) {
        activeSkills.push(nm);
      }
    });
  }
  let bubbleText = text || (onlyImages ? '请查看图片' : (onlyFiles ? '请查看附件' : '请查看图片和附件'));
  if (attNames.length) bubbleText += (bubbleText ? '\n' : '') + attNames.join('\n');
  inputEl.value = ''; setControlRowHeight(0); renderInputMirror(); updateForceSendVisibility();
  const userBubble = addMsg(bubbleText, 'user');
  if (pendingImages.length && userBubble) {
    const imgGrid = document.createElement('div');
    imgGrid.className = 'msg-imgs';
    pendingImages.forEach(img => {
      const im = document.createElement('img');
      im.className = 'msg-img-thumb';
      im.src = img.data;
      im.alt = img.name || '图片';
      im.addEventListener('click', ev => {
        ev.stopPropagation();
        if ($('imgLightboxSrc') && $('imgLightbox')) {
          $('imgLightboxSrc').src = img.data;
          $('imgLightbox').style.display = 'flex';
        }
      });
      imgGrid.appendChild(im);
    });
    userBubble.insertBefore(imgGrid, userBubble.firstChild);
  }
  const typing = addTyping();              // 先「接收中...」（不带时间）
  // #6：不再用固定 260ms 定时假装思考。请求真正发出后立即切「思考中」+实时秒数，
  // 时长完全取决于上游，不写死、不忽悠。
  let fullPrompt = text;
  pendingFiles.forEach(f => {
    fullPrompt += (fullPrompt ? '\n\n' : '') + '--- 附件文件：' + f.name + ' ---\n' + f.text;
  });
  const images = pendingImages.map(x => x.data);
  pendingImages = []; pendingFiles = []; updateAttachHint();
  try {
    const compiledPreset = (typeof buildCompiledPresetPayload === 'function') ? buildCompiledPresetPayload(fullPrompt) : null;
    const reqBody = JSON.stringify({ prompt: fullPrompt, channelId: selectedChannelId, model: selectedModel,
      images: images, sessionId: currentSessionId,
      skills: activeSkills,
      reasoningEffort: reasoningParamMode ? reasoningEffort : '',
      renderedPresetMain: compiledPreset ? compiledPreset.renderedPresetMain : '',
      renderedPresetDepth: compiledPreset ? compiledPreset.renderedPresetDepth : [] });
    if (typing.parentNode) startThinkingTimer(typing, tStart);

    // v1.2.4：开启流式且运行环境支持 ReadableStream 时，优先走真 SSE 流式接口 /chat_stream
    let data = null;
    let usedRealStream = false;
    let streamConnected = false;
    let streamThinkOpen = false;
    let streamThinkMs = 0;
    if (typeof TextDecoder !== 'undefined') {
      try {
        const sr = await fetch(API + '/agents/' + currentId + '/chat_stream', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: reqBody, signal: pendingAbort ? pendingAbort.signal : undefined
        });
        if (sr && sr.ok && sr.body && typeof sr.body.getReader === 'function') {
          streamConnected = true;
          usedRealStream = true;
          stopTypingTimer();
          typing.className = 'msg ai streaming-bare';
          typing.innerHTML = '';
          bindLongPress(typing);
          const flowBox = document.createElement('div');
          flowBox.className = 'op-flow';
          // 风格：思考块恒定置顶（流式中和回答后位置/样式 100% 一致，绝不上下跳位）
          const thinkFold = document.createElement('div');
          thinkFold.className = 'op-think-fold thinking';
          thinkFold.style.display = 'none';
          thinkFold.innerHTML = '<div class="op-think-head"><span class="op-think-l"><span class="sse-dot"></span><span class="op-think-title">正在思考…</span></span><span class="op-think-chev"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span></div><div class="op-think-body"></div>';
          thinkFold.querySelector('.op-think-head').addEventListener('click', ev => {
            ev.stopPropagation();
            const prevTop = chatEl ? chatEl.scrollTop : 0;
            thinkFold.classList.toggle('open');
            if (chatEl) chatEl.scrollTop = prevTop;
          });
          const thinkTitleEl = thinkFold.querySelector('.op-think-title');
          const thinkBodyEl = thinkFold.querySelector('.op-think-body');
          const statusLine = document.createElement('div');
          statusLine.className = 'op-status-line';
          statusLine.innerHTML = '<span class="sse-dot"></span><span class="sse-txt">正在连接…</span>';
          const stTxt = statusLine.querySelector('.sse-txt');
          const stepsBox = document.createElement('div');
          stepsBox.style.cssText = 'display:flex;flex-direction:column;gap:5px';
          const liveAns = document.createElement('span');
          liveAns.className = 'ans';
          flowBox.appendChild(thinkFold);
          flowBox.appendChild(statusLine);
          flowBox.appendChild(stepsBox);
          typing.appendChild(flowBox);
          typing.appendChild(liveAns);

          const stepEls = {};
          let accThink = '', accText = '', shownLen = 0, thinkStartMs = 0, thinkEndMs = 0, rafId = 0, lastScrollAt = 0;
          const smartScroll = () => {
            if (!autoFollowBottom) return;
            const now = Date.now();
            if (now - lastScrollAt > 80) { lastScrollAt = now; scrollBottom(); }
          };
          // 丝滑逐字追赶引擎：SSE 分片到来时按帧平滑按字吐出，告别成块卡顿
          const pumpChars = () => {
            rafId = 0;
            if (shownLen < accText.length) {
              const backlog = accText.length - shownLen;
              const step = backlog > 60 ? Math.ceil(backlog * 0.25) : (backlog > 18 ? 3 : (backlog > 6 ? 2 : 1));
              shownLen = Math.min(accText.length, shownLen + step);
              const sliceTxt = accText.slice(0, shownLen);
              if (isCurrentTavernCard()) {
                const cleanTxt = filterStreamingTavernText(sliceTxt);
                liveAns.textContent = cleanTxt;
                if (!cleanTxt && sliceTxt.length > 0) {
                  statusLine.style.display = 'inline-flex';
                  stTxt.textContent = '正在推演剧情与状态…';
                } else if (cleanTxt) {
                  statusLine.style.display = 'none';
                }
              } else {
                liveAns.textContent = sliceTxt;
              }
              smartScroll();
              if (shownLen < accText.length) rafId = requestAnimationFrame(pumpChars);
            }
          };

          const reader = sr.body.getReader();
          const dec = new TextDecoder('utf-8');
          let buf = '', curEv = 'message';
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() || '';
            for (let li = 0; li < lines.length; li++) {
              const ln = lines[li].trim();
              if (ln.startsWith('event:')) { curEv = ln.slice(6).trim(); continue; }
              if (!ln.startsWith('data:')) continue;
              let evObj = null;
              try { evObj = JSON.parse(ln.slice(5).trim()); } catch (e) { continue; }
              if (curEv === 'status' && evObj.text) {
                statusLine.style.display = 'inline-flex';
                stTxt.textContent = evObj.text;
              } else if (curEv === 'tool' && evObj.id) {
                let row = stepEls[evObj.id];
                if (!row) {
                  row = document.createElement('div');
                  stepEls[evObj.id] = row;
                  stepsBox.appendChild(row);
                }
                const st = evObj.state || 'running';
                row.className = 'op-step ' + st;
                const icon = st === 'running' ? '🔄' : (st === 'done' ? '✓' : '✕');
                const actionLabel = evObj.label || '执行操作';
                const toolTag = showToolMode && evObj.tool ? (' · ' + evObj.tool) : '';
                const detail = (showToolMode && evObj.detail) ? ('「' + evObj.detail + '」') : '';
                const tail = st === 'running' ? '进行中…'
                  : ((evObj.elapsedMs ? ((evObj.elapsedMs / 1000).toFixed(1) + 's') : '完成')
                    + (showToolMode && evObj.summary ? (' · ' + evObj.summary) : ''));
                row.innerHTML = '<span>' + icon + ' ' + escHtml(actionLabel + toolTag) +
                  escHtml(detail) + '<span class="op-step-meta">' + escHtml(tail) + '</span></span>';
                statusLine.style.display = 'none';
                smartScroll();
              } else if (curEv === 'think' && evObj.text) {
                if (!thinkStartMs) thinkStartMs = Date.now();
                isModelOutputting = true; accThink += evObj.text; activeStreamThink = accThink; activeStreamBubble = typing; updateForceSendVisibility();
                if (streamMode) {
                  thinkFold.style.display = 'block';
                  thinkBodyEl.textContent = accThink;
                  statusLine.style.display = 'none';
                  if (thinkTitleEl) thinkTitleEl.textContent = '正在思考… ' + ((Date.now() - thinkStartMs) / 1000).toFixed(1) + 's';
                } else {
                  statusLine.style.display = 'inline-flex';
                  stTxt.textContent = '正在思考… ' + ((Date.now() - thinkStartMs) / 1000).toFixed(1) + 's';
                }
                smartScroll();
              } else if (curEv === 'delta' && evObj.text) {
                if (thinkStartMs && !thinkEndMs) {
                  thinkEndMs = Date.now();
                  thinkFold.classList.remove('thinking');
                  const dot = thinkFold.querySelector('.sse-dot');
                  if (dot) { dot.className = 'op-think-ico'; dot.textContent = '✦'; }
                  if (thinkTitleEl) thinkTitleEl.textContent = '思考过程';
                }
                isModelOutputting = true; accText += evObj.text; activeStreamPartial = accText; activeStreamBubble = typing; updateForceSendVisibility();
                if (streamMode) {
                  if (typing.classList.contains('streaming-bare')) {
                    typing.classList.remove('streaming-bare');
                  }
                  statusLine.style.display = 'none';
                  if (!rafId) rafId = requestAnimationFrame(pumpChars);
                } else {
                  statusLine.style.display = 'inline-flex';
                  stTxt.textContent = '正在生成回复…';
                }
              } else if (curEv === 'done') {
                data = evObj;
              } else if (curEv === 'error') {
                data = { error: evObj.error || '请求失败' };
              }
            }
          }
          if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
          streamThinkOpen = thinkFold.classList.contains('open');
          streamThinkMs = thinkStartMs ? ((thinkEndMs || Date.now()) - thinkStartMs) : 0;
          typing.classList.remove('streaming-bare');
          if (statusLine.parentNode) statusLine.remove();
          if (!data) data = { answer: accThink ? ('<think>\n' + accThink + '\n</think>\n' + accText) : accText };
        }
      } catch (se) {
        if ((se && se.name === 'AbortError') || document.hidden || streamConnected) throw se;
        usedRealStream = false;
      }
    }
    if (!usedRealStream) {
      const r = await fetch(API + '/agents/' + currentId + '/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: reqBody, signal: pendingAbort ? pendingAbort.signal : undefined
      });
      data = await r.json();
    }
    const tFirst = Date.now();
    stopTypingTimer();
    if (reqAgentId !== currentId || reqSessionId !== currentSessionId) return;
    // #14：直接把「思考中」气泡原地变成回答气泡，不删除再新建，消除消息刷新感
    typing.className = 'msg ai';
    typing.innerHTML = '';
    bindLongPress(typing);   // v1.1.15 #6：新回答气泡同样支持长按
    const parsed = parseAnswer(data.answer || '');
    const answer = parsed.body;
    const failed = !!data.error || answer.startsWith('请求失败')
      || answer === 'AI返回空内容' || answer.startsWith('未配置上游')
      || answer.startsWith('内置模型不支持图片识别');
    if (failed) {
      typing.remove();
      addMsg(data.error || answer, 'err');
    } else {
      const toolCalls = data.toolCalls || [];
      // v1.1.15 #4：耗时标注放在气泡「外」——独立 .msg-meta 行紧跟气泡，背景=聊天背景
      const attachMeta = (genMs) => {
        // v1.1.28 #2：无论当前是否显示耗时，都创建 meta 并存下真实毫秒，
        // 切换「模型回复时间」开关时可实时显示/隐藏，不必重进会话。
        const total = Math.max(0, (tFirst || Date.now()) - tStart) + Math.max(0, genMs || 0);
        let m = typing.nextSibling && typing.nextSibling.className === 'msg-meta'
          ? typing.nextSibling : null;
        if (!m) {
          m = document.createElement('div');
          m.className = 'msg-meta';
          if (typing.parentNode) typing.parentNode.insertBefore(m, typing.nextSibling);
        }
        const pt = Number((data && data.promptTokens) || 0);
        const ct = Number((data && data.completionTokens) || 0);
        if (total > 0) m.setAttribute('data-ms', String(total));
        if (pt > 0) m.setAttribute('data-pt', String(pt));
        if (ct > 0) m.setAttribute('data-ct', String(ct));
        m.textContent = fmtReplyMeta(total, pt, ct);
      };
      if (streamMode && !usedRealStream && answer.length > 0) {
        let pos = 0;
        const step = Math.max(2, Math.ceil(answer.length / 40));
        const genStart = Date.now();
        renderAnswerInto(typing, parsed, '', toolCalls);
        const iv = setInterval(() => {
          pos = Math.min(answer.length, pos + step);
          renderAnswerInto(typing, parsed, answer.slice(0, pos), toolCalls);
          scrollBottom();
          if (pos >= answer.length) {
            clearInterval(iv);
            // #8：用动画真实耗时，不再写 0.0 秒 / 估算值
            attachMeta(Date.now() - genStart);
          }
        }, 24);
      } else {
        renderAnswerInto(typing, parsed, undefined, toolCalls, { open: streamThinkOpen, durationMs: streamThinkMs, hitWorldbooks: data.hitWorldbooks || [] });
        attachMeta(0);
      }
      if (data.agent) {
        agents = agents.map(x => x.id === data.agent.id ? data.agent : x);
        renderList();
      }
      if (data.autoCompressedCount > 0) {
        showToast('已自动压缩早期 ' + data.autoCompressedCount + ' 条上下文');
        try { await selectAgent(currentId, currentSessionId); } catch (e) {}
      }
      if (typeof maybeAutoExtractMemTables === 'function') {
        maybeAutoExtractMemTables(currentId, currentSessionId);
      }
    }
  } catch (e) {
    stopTypingTimer();
    if (_viewerDetached) {
      _viewerDetached = false;
      return;
    }
    if (document.hidden) {
      busy = false;
      pendingAbort = null;
      isModelOutputting = false;
      return;
    }
    if (e && e.name === 'AbortError') {
      const partialFull = (activeStreamThink ? ('<think>\n' + activeStreamThink + '\n</think>\n') : '') + (activeStreamPartial || '');
      if (partialFull.trim()) {
        typing.className = 'msg ai';
        typing.innerHTML = '';
        bindLongPress(typing);
        renderAnswerInto(typing, parseAnswer(partialFull), undefined, []);
      } else {
        typing.remove();
      }
      const cn = document.createElement('div');
      cn.className = 'msg cancel-note';
      cn.textContent = '已取消生成';
      chatEl.appendChild(cn);
      scrollBottom();
    } else {
      typing.remove();
      addMsg('请求失败：' + (e && e.message ? e.message : e), 'err');
      setStatus('请求失败', 'err');
    }
  }
  busy = false; pendingAbort = null;
  sendBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>'; sendBtn.classList.remove('cancel'); sendBtn.disabled = false; isModelOutputting = false; activeStreamPartial = ''; activeStreamThink = ''; activeStreamBubble = null; updateForceSendVisibility();
  scrollBottom();
}
/** #8 回复底部标注：只显示真实可测的时间。非流式没有「生成」阶段就不写 0.0 秒；
 *  tokens 上下文因上游普遍不返回 usage，已按需求删掉该功能。 */
/** #8 回复底部标注：只显示真实可测的时间。v1.1.29：总耗时恢复精确到 0.1s。 */
function fmtReplyMeta(ms, pt, ct) {
  const parts = [];
  if (timingMode && ms > 0) parts.push('回复耗时 ' + (Math.max(0, ms) / 1000).toFixed(1) + 's');
  if (showTokenMode && (pt > 0 || ct > 0)) parts.push('输入 ' + pt + ' · 输出 ' + ct + ' tokens');
  return parts.join(' · ');
}
/** 切换「模型回复时间」或「回复显示 Token」开关后实时刷新当前会话所有标注（不需重进）。 */
function refreshTimingMetas() {
  const kids = chatEl ? chatEl.children : [];
  for (let i = 0; i < kids.length; i++) {
    const el = kids[i];
    if (el && el.className === 'msg-meta') {
      const ms = Number(el.getAttribute('data-ms') || '0');
      const pt = Number(el.getAttribute('data-pt') || '0');
      const ct = Number(el.getAttribute('data-ct') || '0');
      el.textContent = fmtReplyMeta(ms, pt, ct);
    }
  }
}
/** #12 点「取消」中断本次请求，并通知网关把「用户取消了本轮生成」写进上下文，
 *  让之后的 AI 确知这条用户消息存在但本轮未完成（消息本身在网关入口已落库）。 */
function onSendCancel(customNote) {
  if (!busy) return;
  _viewerDetached = false;
  const savedPartial = (activeStreamThink ? ('<think>\n' + activeStreamThink + '\n</think>\n') : '') + (activeStreamPartial || '');
  if (pendingAbort) { try { pendingAbort.abort(); } catch (e) {} }
  pendingAbort = null;
  if (_activeResumeAbort) { try { _activeResumeAbort.abort(); } catch (e) {} }
  _activeResumeAbort = null;
  stopTypingTimer();
  busy = false;
  isModelOutputting = false;
  if (sendBtn) {
    sendBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
    sendBtn.classList.remove('cancel');
    sendBtn.disabled = false;
  }
  if (typeof updateForceSendVisibility === 'function') updateForceSendVisibility();
  const stuckBubble = (activeStreamBubble && activeStreamBubble.parentNode)
    ? activeStreamBubble
    : (chatEl ? chatEl.querySelector('.msg.ai.streaming-bare, .msg.ai.typing, .msg.ai[data-resume-job="1"]') : null);
  if (stuckBubble) {
    stuckBubble.removeAttribute('data-resume-job');
    if (savedPartial.trim()) {
      stuckBubble.className = 'msg ai';
      stuckBubble.innerHTML = '';
      bindLongPress(stuckBubble);
      renderAnswerInto(stuckBubble, parseAnswer(savedPartial), undefined, []);
    } else {
      stuckBubble.remove();
    }
    const cn = document.createElement('div');
    cn.className = 'msg cancel-note';
    cn.textContent = '已取消生成';
    if (chatEl) chatEl.appendChild(cn);
  }
  activeStreamPartial = '';
  activeStreamThink = '';
  activeStreamBubble = null;
  if (currentId) {
    try {
      fetch(API + '/agents/' + encodeURIComponent(currentId) + '/cancel_task', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: currentSessionId })
      });
    } catch (e) {}
    try {
      fetch(API + '/agents/' + currentId + '/interrupt', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: currentSessionId,
          note: customNote || '用户取消了本轮生成',
          partialContent: savedPartial
        })
      });
    } catch (e) {}
  }
}


function applyRoleAura(avatarUrl) {
  const avaEl = $('chatHeaderAva');
  if (avaEl) {
    if (avatarUrl) { avaEl.src = avatarUrl; avaEl.style.display = 'block'; }
    else { avaEl.removeAttribute('src'); avaEl.style.display = 'none'; }
  }
  const st = document.body && document.body.style;
  if (!st) return;
  if (!avatarUrl) {
    st.removeProperty('--role-aura');
    st.removeProperty('--role-aura-soft');
    return;
  }
  try {
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = 24; cv.height = 24;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let rSum = 0, gSum = 0, bSum = 0, wSum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a < 120) continue;
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const sat = mx > 0 ? (mx - mn) / mx : 0;
          const w = 0.25 + sat * 2.5;
          rSum += r * w; gSum += g * w; bSum += b * w; wSum += w;
        }
        if (wSum > 0) {
          const r = Math.round(rSum / wSum), g = Math.round(gSum / wSum), b = Math.round(bSum / wSum);
          const dark = currentTheme === 'dark';
          st.setProperty('--role-aura', 'rgba(' + r + ',' + g + ',' + b + ',' + (dark ? '0.16' : '0.10') + ')');
          st.setProperty('--role-aura-soft', 'rgba(' + r + ',' + g + ',' + b + ',' + (dark ? '0.07' : '0.045') + ')');
        }
      } catch (e) {}
    };
    img.src = avatarUrl;
  } catch (e) {}
}

// v1.6.8+3: 尽早初始化宿主酒馆 API + 绑定「脚本运行诊断」面板
try { getHostTavernHelperApi(); } catch (e) {}
if ($('tavernDiagToggleBtn')) $('tavernDiagToggleBtn').addEventListener('click', () => {
  const p = $('tavernDiagPanel'), pre = $('tavernDiagPre');
  if (!p) return;
  const open = p.style.display === 'none';
  p.style.display = open ? 'block' : 'none';
  $('tavernDiagToggleBtn').textContent = open ? '收起' : '查看';
  if (open && pre) pre.textContent = (window.__tavernDiagLogs && window.__tavernDiagLogs.length) ? window.__tavernDiagLogs.join('\n') : '暂无脚本诊断记录';
});
if ($('tavernDiagCopyBtn')) $('tavernDiagCopyBtn').addEventListener('click', () => {
  const txt = (window.__tavernDiagLogs && window.__tavernDiagLogs.length) ? window.__tavernDiagLogs.join('\n') : '暂无脚本诊断记录';
  copyTextSafe(txt, $('tavernDiagCopyBtn'));
});
if ($('tavernDiagClearBtn')) $('tavernDiagClearBtn').addEventListener('click', () => {
  window.__tavernDiagLogs = [];
  if ($('tavernDiagPre')) $('tavernDiagPre').textContent = '暂无脚本诊断记录';
});

function notifyDeletedAgentWithWorldbooks(delName, boundWbs) {
  if (typeof showToast !== 'function') return;
  showToast('已删除角色卡「' + (delName || '角色卡') + '」');
  if (Array.isArray(boundWbs) && boundWbs.length > 0) {
    const wbMsg = boundWbs.length === 1
      ? ('已删除绑定的世界书「' + (boundWbs[0].name || '未命名') + '」')
      : ('已删除绑定的世界书（' + boundWbs.length + ' 本）');
    setTimeout(() => { showToast(wbMsg); }, 1700);
  }
}
