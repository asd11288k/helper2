// ---------- 渠道 ----------
function currentChannel() {
  return channels.find(c => c.id === selectedChannelId) || channels[0] || null;
}
function channelModels(c) {
  if (!c) return [];
  const list = (c.models || []).slice();
  if (c.model && list.indexOf(c.model) < 0) list.unshift(c.model);
  return list.length ? list : (c.locked ? [c.name || '内置模型'] : []);
}
/** #11 收起时按钮显示「当前模型名」首字符（gpt-4o→g）；内置模型显示「内」。 */
function channelInitial(c) {
  if (!c) return '内';
  if (c.locked || c.id === 'builtin' || !selectedModel) return '内';
  const name = String(selectedModel || '');
  return name ? Array.from(name)[0] : (Array.from(c.name || '')[0] || '内');
}
function currentModelLabel() {
  const c = currentChannel();
  const list = channelModels(c);
  if (!list.length) return '';
  return (list.indexOf(selectedModel) >= 0 ? selectedModel : (c && c.model) || list[0]) || '';
}
function updateModelSub() {
  const c = currentChannel();
  const m = currentModelLabel();
  if (!c || c.locked || c.id === 'builtin') { modelSubEl.textContent = '内置模型'; return; }
  modelSubEl.textContent = (m || c.name);
}
function renderChannelTrigger() {
  const c = currentChannel();
  const m = currentModelLabel();
  const shortLbl = (!c || c.locked || c.id === 'builtin') ? '内置模型' : brief(m || c.name, 14);
  channelTrigger.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M4.93 4.93l2.12 2.12m9.9 9.9 2.12 2.12M2 12h3m14 0h3M4.93 19.07l2.12-2.12m9.9-9.9 2.12-2.12"/></svg><span id="chTrigName">' + escHtml(shortLbl) + '</span><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="opacity:.6;flex-shrink:0"><polyline points="6 9 12 15 18 9"/></svg>';
  channelTrigger.title = (c ? c.name : '内置模型') + ' · ' + (m || '切换渠道模型');
  updateModelSub();
}
let pickerOutsideListener = null;
function closeChannelPicker() {
  channelPicker.style.display = 'none'; if (typeof syncSheetScrim === 'function') syncSheetScrim();
  channelTrigger.className = '';
  if (pickerOutsideListener && document.removeEventListener) {
    document.removeEventListener('click', pickerOutsideListener, true);
    pickerOutsideListener = null;
  }
}
function openChannelPicker() {
  closeChannelPicker();
  const outside = (ev) => {
    if (channelPicker.contains && channelPicker.contains(ev.target)) return;
    if (ev.target === channelTrigger || (channelTrigger.contains && channelTrigger.contains(ev.target))) return;
    const ms = $('modelSubWrap') || $('modelSub');
    if (ms && (ev.target === ms || (ms.contains && ms.contains(ev.target)))) return;
    closeChannelPicker();
  };
  pickerOutsideListener = outside;
  if (document.addEventListener) document.addEventListener('click', outside, true);
  channelPicker.innerHTML = '';

  // 固定顶栏（绝不随下方展开跳动）
  const hd = document.createElement('div');
  hd.className = 'pk-sheet-hd';
  hd.innerHTML = '<span class="pk-sheet-title">切换模型</span>';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'pk-sheet-close';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  closeBtn.addEventListener('click', closeChannelPicker);
  hd.appendChild(closeBtn);
  channelPicker.appendChild(hd);

  // 可滚动内容区（渠道严格向下展开）
  const body = document.createElement('div');
  body.className = 'pk-body';

  // 思考等级卡片
  const effortRow = document.createElement('div');
  effortRow.id = 'effortRow';
  const eHead = document.createElement('div');
  eHead.className = 'e-head';
  const eTitle = document.createElement('div');
  eTitle.className = 'e-title';
  eTitle.textContent = '模型思考等级';
  const eSwitch = document.createElement('div');
  eSwitch.id = 'effortSwitch';
  eSwitch.className = 'switch' + (reasoningParamMode ? ' on' : '');
  eSwitch.setAttribute('role', 'switch');
  eHead.appendChild(eTitle);
  eHead.appendChild(eSwitch);
  effortRow.appendChild(eHead);
  const eList = document.createElement('div');
  eList.className = 'e-list';
  const paintEffort = () => {
    Array.prototype.forEach.call(eList.children, x => {
      x.className = (!reasoningParamMode ? 'off' : (x.title === reasoningEffort ? 'on' : ''));
      x.disabled = !reasoningParamMode;
    });
    eSwitch.className = 'switch' + (reasoningParamMode ? ' on' : '');
  };
  EFFORT_LEVELS.forEach(lv => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = lv.t;
    b.title = lv.v;
    b.addEventListener('click', () => {
      if (!reasoningParamMode) return;
      reasoningEffort = lv.v;
      paintEffort();
      try {
        fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reasoningEffort: lv.v }) });
      } catch (e) {}
    });
    eList.appendChild(b);
  });
  effortRow.appendChild(eList);
  eSwitch.addEventListener('click', () => {
    reasoningParamMode = !reasoningParamMode;
    paintEffort();
    try {
      fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reasoningParamOn: reasoningParamMode }) });
    } catch (e) {}
  });
  paintEffort();
  body.appendChild(effortRow);

  // 渠道与模型列表
  const title = document.createElement('div');
  title.className = 'pk-title';
  title.textContent = '可用渠道';
  body.appendChild(title);

  const list = channels.filter(c => c.enabled || c.locked);
  list.forEach(c => {
    const isBuiltin = c.locked || c.id === 'builtin';
    const models = isBuiltin ? [] : channelModels(c);
    const isCurCh = c.id === selectedChannelId;

    const grp = document.createElement('div');
    grp.className = 'pk-group' + (isCurCh ? ' active' : '');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pk-ch' + (isCurCh ? ' on' : '');

    const left = document.createElement('span');
    left.className = 'pk-ch-left';
    left.innerHTML = '<span class="pk-ch-name">' + escHtml(c.name) + '</span>' +
      (!isBuiltin ? ('<span class="pk-ch-cnt">' + models.length + '</span>') : '');
    btn.appendChild(left);

    const arrow = document.createElement('span');
    arrow.className = 'arrow';
    if (isBuiltin) {
      arrow.innerHTML = isCurCh ? '<span class="pk-m-chk">✓</span>' : '';
    } else {
      arrow.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>';
    }
    btn.appendChild(arrow);

    btn.addEventListener('click', () => {
      if (isBuiltin) { chooseChannel(c.id, ''); closeChannelPicker(); return; }
      const box = grp.querySelector('.pk-models');
      if (box) {
        const open = box.classList.toggle('open');
        arrow.style.transform = open ? 'rotate(90deg)' : '';
      }
    });
    grp.appendChild(btn);

    if (!isBuiltin) {
      const wrap = document.createElement('div');
      wrap.className = 'pk-models';
      wrap.setAttribute('data-models-for', c.id);
      models.forEach(m => {
        const mb = document.createElement('button');
        mb.type = 'button';
        const isSelModel = (isCurCh && m === currentModelLabel());
        mb.className = 'pk-model' + (isSelModel ? ' on' : '');
        mb.innerHTML = '<span class="pk-m-dot"></span><span class="pk-m-txt">' + escHtml(m) + '</span>' + (isSelModel ? '<span class="pk-m-chk">✓</span>' : '');
        mb.addEventListener('click', () => { chooseChannel(c.id, m); closeChannelPicker(); });
        wrap.appendChild(mb);
      });
      grp.appendChild(wrap);
    }
    body.appendChild(grp);
  });

  channelPicker.appendChild(body);
  channelPicker.style.display = 'flex';
  if (typeof syncSheetScrim === 'function') syncSheetScrim();
  channelTrigger.className = 'on';
}
/** ④⑦ 选中渠道下任意模型；options 写入 /prefs，重启后恢复最后一次调用的选择。 */
function chooseChannel(id, model) {
  selectedChannelId = id;
  const c = currentChannel();
  const list = channelModels(c);
  selectedModel = model && list.indexOf(model) >= 0 ? model : (c && c.model) || (list[0] || '');
  renderChannelTrigger();
  try {
    fetch(API + '/prefs', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lastChannelId: selectedChannelId, lastModel: selectedModel })
    });
  } catch (e) { /* 网页预览版无此路由，忽略 */ }
}
async function loadChannels() {
  try {
    const r = await fetch(API + '/channels', { method: 'GET' });
    if (!r.ok) return;
    const data = await r.json();
    channels = data.channels || [];
    if (!channels.some(c => c.id === selectedChannelId)) selectedChannelId = data.defaultId || 'builtin';
    const c = currentChannel();
    const list = channelModels(c);
    if (list.indexOf(selectedModel) < 0) selectedModel = (c && c.model) || (list[0] || '');
    renderChannelTrigger();
    renderChannelList();
  } catch (e) { /* 网页预览版无此路由，忽略 */ }
}
/** 重启后从 /prefs 读回最后一次使用的渠道 + 模型。 */
async function loadLastChannel() {
  try {
    const r = await fetch(API + '/prefs', { method: 'GET' });
    if (!r.ok) return;
    const p = await r.json();
    if (p.lastChannelId) selectedChannelId = p.lastChannelId;
    if (p.lastModel) selectedModel = p.lastModel;
    renderChannelTrigger();
  } catch (e) { /* 网页预览版无此路由，忽略 */ }
}
function renderChannelList() {
  channelListEl.innerHTML = '';
  channels.forEach(c => {
    const row = document.createElement('div');
    row.className = 'ch-item';
    const main = document.createElement('div');
    main.className = 'ch-main';
    const nm = document.createElement('div');
    nm.className = 'ch-name';
    nm.textContent = c.name;
    if (c.locked) {
      const b = document.createElement('span');
      b.className = 'badge on'; b.textContent = '内置 · 默认启用';
      nm.appendChild(b);
    } else {
      const b = document.createElement('span');
      b.className = 'badge' + (c.enabled ? ' on' : '');
      b.textContent = c.enabled ? '已启用' : '已停用';
      nm.appendChild(b);
    }
    const meta = document.createElement('div');
    meta.className = 'ch-meta';
    meta.textContent = c.locked ? '直连本地网关，无需配置'
      : (c.baseUrl || '未填地址') + (c.model ? ' · ' + c.model : ' · 未填模型');
    main.appendChild(nm); main.appendChild(meta);
    row.appendChild(main);
    if (!c.locked) {
      const toggle = document.createElement('button');
      toggle.textContent = c.enabled ? '停用' : '启用';
      toggle.addEventListener('click', () => toggleChannel(c.id, !c.enabled));
      const edit = document.createElement('button');
      edit.textContent = '编辑';
      edit.addEventListener('click', () => openChannelForm(c));
      const del = document.createElement('button');
      del.className = 'danger'; del.textContent = '删除';
      del.addEventListener('click', () => deleteChannel(c.id));
      row.appendChild(toggle); row.appendChild(edit); row.appendChild(del);
    }
    channelListEl.appendChild(row);
  });
}
async function toggleChannel(id, enabled) {
  await fetch(API + '/channels/' + id + '/enable', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: enabled })
  });
  await loadChannels();
}
async function deleteChannel(id) {
  if (!(await askConfirm('确定删除这个渠道吗？', '删除', '取消'))) return;
  await fetch(API + '/channels/' + id, { method: 'DELETE' });
  await loadChannels();
}
async function openChannelForm(c) {
  editingChannelId = c ? c.id : null;
  // v1.1.21 #5：重新进入渠道表单时，候选勾选要恢复成「上次保存的全部 models」（而非仅当前启用模型），
  // 这样再次拉取模型时，上次勾选的模型才保持蓝色高亮、与保存时一致。
  candidateModels = [];
  if (c && Array.isArray(c.models)) {
    c.models.forEach(function (m) { if (m && candidateModels.indexOf(m) < 0) candidateModels.push(m); });
  }
  if (c && c.model && candidateModels.indexOf(c.model) < 0) candidateModels.unshift(c.model);
  // v1.1.20 #7：键盘弹起(adjustResize)下 WebView 偶发在 fixed 合成层之间露缝，
  // 透出下层设置页的「＋添加渠道」。打开表单时把下层 #settingsPage 直接 visibility
  // 隐藏——即使有重绘缝隙也只剩同色背景，不再透字。保留原 body 级 fixed 修复。
  settingsPageEl.style.visibility = 'hidden';
  $('chForm').style.display = 'block';
  $('chFormTitle').textContent = c ? '编辑渠道' : '添加渠道';
  $('chName').value = c ? c.name : '';
  $('chProvider').value = c ? (c.providerId || '') : '';
  if (typeof syncProviderBtnLabel === 'function') syncProviderBtnLabel(!!(c && c.providerId));
  $('chBaseUrl').value = c ? (c.baseUrl || '') : '';
  $('chApiKey').value = '';
  $('chApiKey').style.webkitTextSecurity = 'disc';
  renderKeyEye(true);    // #4 默认掩码（＊）→ 眼睛 + 红色右斜杠
  $('chModel').value = c ? modelsToText(c) : '';
  $('modelCandidateRow').style.display = 'none';
  $('modelCandidates').innerHTML = '';
  // ⑨ 编辑已有渠道时回显已存密钥（掩码显示，眼睛可切换明文）；列表接口仍不回显
  if (c && c.id) {
    try {
      const r = await fetch(API + '/channels/' + c.id + '/key', { method: 'GET' });
      const d = await r.json();
      if (d && d.apiKey) $('chApiKey').value = d.apiKey;
      $('chHint').textContent = '';   // #3 不再显示任何密钥提示文案
    } catch (e) { $('chHint').textContent = ''; }
  } else $('chHint').textContent = '';
}
function closeChannelForm() {
  editingChannelId = null;
  candidateModels = [];
  $('chForm').style.display = 'none';
  settingsPageEl.style.visibility = '';   // v1.1.20 #7：恢复下层设置页
  $('chApiKey').value = '';
}
/** ③ 点候选模型切换是否填入该渠道的 models 列表，可同时保留多个。 */
function toggleModelCandidate(m) {
  const i = candidateModels.indexOf(m);
  if (i >= 0) candidateModels.splice(i, 1);
  else candidateModels.push(m);
  if (candidateModels.length && candidateModels.indexOf($('chModel').value.trim()) < 0) {
    $('chModel').value = candidateModels[0];
  }
  const box = $('modelCandidates');
  Array.prototype.forEach.call(box.children, b => {
    b.className = candidateModels.indexOf(b.textContent) >= 0 ? 'on' : '';
  });
  $('chHint').textContent = candidateModels.length
    ? '已选 ' + candidateModels.length + ' 个模型：' + candidateModels.join('、')
    : '未选择模型，可手动填写模型名。';
}
function modelsToText(c) {
  const list = (c && c.models) ? c.models.slice() : [];
  const cur = c ? (c.model || '') : '';
  if (cur && list.indexOf(cur) < 0) list.unshift(cur);
  return list.join(',');
}
function textToModels(text) {
  return String(text || '').split(',').map(x => x.trim()).filter(x => x.length > 0);
}
async function saveChannel() {
  const name = $('chName').value.trim();
  if (!name) {
    $('chHint').textContent = '请填写渠道名称';
    if (typeof showToast === 'function') showToast('请先填写渠道名称');
    return;
  }
  const names = textToModels($('chModel').value);
  const model = names.length ? names[0] : '';
  const models = names;
  const payload = {
    name: name,
    providerId: $('chProvider').value || '',
    baseUrl: $('chBaseUrl').value.trim(),
    apiKey: $('chApiKey').value.trim(),
    model: model,
    models: models
  };
  const btn = $('chSaveBtn');
  if (btn && btn.disabled) return;
  if (btn) btn.disabled = true;
  try {
    const url = editingChannelId ? (API + '/channels/' + encodeURIComponent(editingChannelId)) : (API + '/channels');
    const r = await fetch(url, {
      method: editingChannelId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await r.json();
    if (!r.ok || data.error) {
      const msg = '保存失败：' + (data.error || r.status);
      $('chHint').textContent = msg;
      if (typeof showToast === 'function') showToast(msg);
      return;
    }
    closeChannelForm();
    await loadChannels();
  } catch (e) {
    const msg = '保存失败：' + e.message;
    $('chHint').textContent = msg;
    if (typeof showToast === 'function') showToast(msg);
  } finally {
    if (btn) btn.disabled = false;
  }
}
/** ③ 拉取上游 /models；点「拉取模型」后弹出滑动列表（需求⑥）：搜索/全选/重置/多选。 */
async function pullModels() {
  // v1.1.16：一律用「表单里当前填的 Base URL / Key」去探测。
  // 旧版编辑渠道时走 GET /channels/<id>/models，用的是库里已保存的旧地址，
  // 用户在输入框里改了地址完全不生效（表现为换任何 URL 都拿到同一份模型列表）。
  $('chHint').textContent = '正在拉取模型…';
  try {
    const r = await fetch(API + '/channels/probe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: $('chBaseUrl').value.trim(), apiKey: $('chApiKey').value.trim() })
    });
    const data = await r.json();
    if (!r.ok || data.error) { $('chHint').textContent = '拉取失败：' + (data.error || r.status); return; }
    pickerModels = data.models || [];
    const curTyped = textToModels($('chModel').value);
    const seed = curTyped.length ? curTyped : candidateModels;
    pickerSelected = seed.filter(m => pickerModels.indexOf(m) >= 0);
    $('mpTitle').textContent = '共 ' + pickerModels.length + ' 个模型，勾选后点确定';
    $('mpSearch').value = '';
    renderModelPicker();
    $('modelPicker').style.display = 'flex';
    $('chHint').textContent = pickerModels.length
      ? '共 ' + pickerModels.length + ' 个模型，可搜索/全选/重置，确定后保存到渠道。'
      : '上游未返回模型列表，可手动填写模型名。';
  } catch (e) { $('chHint').textContent = '拉取失败：' + e.message; }
}
/** 需求⑥：渲染模型浮层（搜索过滤 + 勾选高亮）。 */
function renderModelPicker() {
  const q = $('mpSearch').value.trim().toLowerCase();
  const box = $('mpList');
  box.innerHTML = '';
  const shown = pickerModels.filter(m => !q || m.toLowerCase().indexOf(q) >= 0);
  if (!shown.length) {
    const d = document.createElement('div');
    d.className = 'mp-empty';
    d.textContent = q ? '无匹配模型' : '列表为空';
    box.appendChild(d);
    return;
  }
  shown.forEach(m => {
    const b = document.createElement('button');
    b.textContent = m;
    if (pickerSelected.indexOf(m) >= 0) b.className = 'on';
    b.addEventListener('click', () => {
      const i = pickerSelected.indexOf(m);
      if (i >= 0) pickerSelected.splice(i, 1); else pickerSelected.push(m);
      b.className = pickerSelected.indexOf(m) >= 0 ? 'on' : '';
    });
    box.appendChild(b);
  });
}
function closeModelPicker(apply) {
  $('modelPicker').style.display = 'none';
  if (apply) {
    candidateModels = pickerSelected.filter(m => pickerModels.indexOf(m) >= 0);
    $('chModel').value = candidateModels.join(',');
    $('chHint').textContent = '';
  }
}

// ---------- 需求⑫1 提供商 + 需求③ 工具/插件页 + 需求⑨⑩ 聊天输入辅助 ----------
function syncProviderBtnLabel(picked) {
  const id = $('chProvider') ? $('chProvider').value : '';
  const p = providers.find(x => x.id === id);
  if ($('chProviderLabel')) $('chProviderLabel').textContent = p ? p.name : '请选择提供商';
  if ($('chProviderBtn')) {
    $('chProviderBtn').className = 'prov-pick-btn' + (p ? (picked ? ' picked' : '') : ' is-placeholder');
  }
}
function openProviderModal() {
  const m = $('providerModal'), list = $('providerModalList');
  if (!m || !list) return;
  // 先收起当前焦点输入框，防止软键盘收起/重排导致弹窗闪回
  const ae = document.activeElement;
  if (ae && ae.blur) { try { ae.blur(); } catch (e) {} }
  const curId = $('chProvider') ? $('chProvider').value : '';
  list.innerHTML = '';
  const groups = [
    { label: '通用兼容', items: providers.filter(p => p && p.general) },
    { label: '专用提供商', items: providers.filter(p => p && !p.general) }
  ];
  groups.forEach(g => {
    if (!g.items.length) return;
    const gt = document.createElement('div'); gt.className = 'prov-grp-title'; gt.textContent = g.label;
    list.appendChild(gt);
    g.items.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isOn = p.id === curId;
      btn.className = 'prov-opt' + (isOn ? ' on' : '');
      const subUrl = p.baseUrl || '自定义兼容 /chat/completions 中转地址';
      btn.innerHTML = '<div style="min-width:0;flex:1"><div class="po-name">' + escHtml(p.name) + '</div>' +
        '<div class="po-url">' + escHtml(subUrl) + '</div></div>' +
        (isOn ? '<span class="po-chk">✓</span>' : '');
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        $('chProvider').value = p.id;
        m.style.display = 'none';
        onProviderChange();
      });
      list.appendChild(btn);
    });
  });
  // 延迟一帧弹出，彻底避开键盘失焦抖动引起的闪回
  requestAnimationFrame(() => { m.style.display = 'flex'; });
}
async function loadProviders() {
  try {
    const r = await fetch(API + '/providers', { method: 'GET' });
    if (!r.ok) return;
    providers = (await r.json()).providers || [];
    syncProviderBtnLabel(!!($('chProvider') && $('chProvider').value));
  } catch (e) { /* 提供商接口不可用时保持空 */ }
}
/** 选提供商自动填官方默认 Base URL 与模型名（可手改）。 */
function onProviderChange() {
  const id = $('chProvider').value;
  syncProviderBtnLabel(true);
  const p = providers.find(x => x.id === id);
  if (!p) return;
  // 需求⑥：每次换提供商都刷新默认 URL 与模型，不保留上一家的残留
  $('chBaseUrl').value = p.baseUrl || '';
  $('chModel').value = p.model || '';
  if (p.id === 'anthropic-openai') {
    $('chHint').textContent = 'Anthropic 通用需填写支持 /chat/completions 的兼容中转地址；原生协议请选「Anthropic（Claude）」。';
  } else {
    $('chHint').textContent = p.baseUrl ? '已填入默认地址，可手动修改。' : '请填写 Base URL。';
  }
}
/** #4 密钥眼睛图标：显示时是眼睛，掩码（＊）时是眼睛 + 红色右斜杠。 */
function renderKeyEye(masked) {
  const eye = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" '
    + 'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/>'
    + '<circle cx="12" cy="12" r="2.6"/></svg>';
  const slash = '<path d="M4 20 L20 4" stroke="#ef4444" stroke-width="2.4" '
    + 'stroke-linecap="round"/>';
  $('chKeyEye').innerHTML = masked ? eye.replace('</svg>', slash + '</svg>') : eye;
  $('chKeyEye').title = masked ? '密钥已隐藏（点击显示）' : '密钥已显示（点击隐藏）';
}
/** 需求④：正常键盘输入 + 自定义掩码，眼睛按钮切换明文/密文。 */
function toggleKeyVisible() {
  const el = $('chApiKey');
  const masked = el.style.webkitTextSecurity !== 'none';
  el.style.webkitTextSecurity = masked ? 'none' : 'disc';
  renderKeyEye(!masked);
}
async function loadTools() {
  try {
    const r = await fetch(API + '/tools', { method: 'GET' });
    if (!r.ok) return;
    toolItems = (await r.json()).tools || [];
    renderToolList();
  } catch (e) { /* 忽略 */ }
}
function renderToolList() {
  const box = $('toolList');
  if (!box) return;
  box.innerHTML = '';
  const catMap = { web: '网络', file: '文件', memory: '记忆', system: '系统', plugin: '插件' };
  const list = toolItems.filter(t => t && t.category !== 'plugin' && !(t.id && String(t.id).startsWith('plg_')));
  if (!list.length) { box.innerHTML = '<div class="rc-empty-card">暂无内置工具。</div>'; return; }
  list.forEach(t => {
    const row = document.createElement('div');
    row.className = 'rc-item-card clickable expandable';
    const catLabel = catMap[t.category] || t.category || '内置工具';
    const detTxt = (t.id && t.id !== t.name ? ('工具 ID：' + t.id + '\n') : '') +
      '分类：' + catLabel + '\n说明：' + (t.desc || '暂无详细说明');
    row.innerHTML =
      '<div class="rc-card-top">' +
        '<div class="rc-ico-box"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.6 5.6a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.1-2.1 2.3-2.3z"/></svg></div>' +
        '<div class="rc-card-info">' +
          '<div class="rc-card-hd-row"><span class="rc-card-name">@' + escHtml(t.name) + '</span><span class="rc-badge accent">' + escHtml(catLabel) + '</span></div>' +
          '<div class="rc-card-desc">' + escHtml(t.desc || '暂无简介') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sk-detail">' + escHtml(detTxt) + '</div>';
    row.addEventListener('click', () => { row.classList.toggle('expanded'); });
    box.appendChild(row);
  });
}
async function loadWorkspaceFiles() {
  const box = $('wsFileList');
  if (!box) return;
  try {
    const r = await fetch(API + '/workspace/files');
    if (!r.ok) return;
    const files = (await r.json()).files || [];
    box.innerHTML = '';
    if (!files.length) {
      box.innerHTML = '<div class="tip" style="margin-top:6px">沙箱目录为空。让 AI 帮你写笔记或保存文件后，会显示在这里。</div>';
      return;
    }
    files.forEach(f => {
      const row = document.createElement('div');
      row.className = 'ws-row';
      const kb = f.size >= 1024 ? (f.size / 1024).toFixed(1) + 'KB' : (f.size + 'B');
      row.innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">📄 ' +
        escHtml(f.path) + ' <span style="color:var(--sub)">(' + kb + ')</span></span>';
      const ops = document.createElement('div');
      ops.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
      const view = document.createElement('button');
      view.className = 'pill-act'; view.textContent = '查看';
      view.addEventListener('click', async () => {
        try {
          const r2 = await fetch(API + '/workspace/file?path=' + encodeURIComponent(f.path));
          const d2 = await r2.json();
          $('wsPrevTitle').textContent = f.path;
          $('wsPrevContent').textContent = d2.content || d2.error || '（空文件）';
          $('wsPreviewModal').style.display = 'flex';
        } catch (e) {}
      });
      const del = document.createElement('button');
      del.className = 'pill-act danger'; del.textContent = '删除';
      del.addEventListener('click', async () => {
        if (!(await askConfirm('确定删除沙箱文件「' + f.path + '」吗？', '删除', '取消'))) return;
        const r3 = await fetch(API + '/workspace/file?path=' + encodeURIComponent(f.path), { method: 'DELETE' });
        if (r3.ok) loadWorkspaceFiles();
      });
      ops.appendChild(view); ops.appendChild(del);
      row.appendChild(ops);
      box.appendChild(row);
    });
  } catch (e) {}
}
if ($('wsRefreshBtn')) $('wsRefreshBtn').addEventListener('click', loadWorkspaceFiles);
if ($('wsPrevCloseBtn')) $('wsPrevCloseBtn').addEventListener('click', () => { $('wsPreviewModal').style.display = 'none'; });
if ($('wsPrevCopyBtn')) $('wsPrevCopyBtn').addEventListener('click', () => copyTextSafe($('wsPrevContent').textContent, $('wsPrevCopyBtn')));
['toolTestModal', 'backupModal', 'wsPreviewModal'].forEach(mid => {
  const el = $(mid);
  if (el) el.addEventListener('click', ev => { if (ev.target === el) el.style.display = 'none'; });
});
if ($('memorizeBtn')) $('memorizeBtn').addEventListener('click', () => { closeChatMore(); doMemorizeSession(); });
function openTools() {
  slideOpen($('toolsPage'));
  closeChannelPicker(); closePlusMenu(); closeAtList();
  ['tTabTools', 'tTabSkills', 'tTabPlugins'].forEach(id => { if ($(id)) $(id).scrollTop = 0; });
  if (typeof toolsPager !== 'undefined' && toolsPager && toolsPager.setTab) toolsPager.setTab(0, false);
  loadTools(); loadPlugins(); loadWorkspaceFiles();
}
function closeTools() { slideClose($('toolsPage')); }

let pluginItems = [];
async function loadPlugins() {
  try {
    const r = await fetch(API + '/plugins', { method: 'GET' });
    if (!r.ok) return;
    pluginItems = (await r.json()).plugins || [];
    if (typeof plugins !== 'undefined' && Array.isArray(plugins)) {
      plugins.length = 0;
      pluginItems.filter(p => p && p.enabled).forEach(p => plugins.push(p));
    }
    renderPluginList();
  } catch (e) {}
}
function renderPluginList() {
  const box = $('pluginList');
  const empty = $('pluginsEmpty');
  if (!box) return;
  box.innerHTML = '';
  if (empty) empty.style.display = pluginItems.length ? 'none' : '';
  pluginItems.forEach(p => {
    const row = document.createElement('div');
    row.className = 'sk-item';
    const main = document.createElement('div');
    main.className = 'sk-main';
    const nm = document.createElement('div');
    nm.className = 'sk-name';
    nm.innerHTML = escHtml(p.name) + '<span class="plg-type">' +
      (p.type === 'http_tool' ? 'HTTP工具' : '提示词钩子') + '</span>';
    const meta = document.createElement('div');
    meta.className = 'sk-meta';
    meta.textContent = p.description || (p.type === 'http_tool' ? (p.httpMethod + ' ' + p.httpUrl) : (p.content || '').slice(0, 60));
    main.appendChild(nm); main.appendChild(meta);
    row.appendChild(main);

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0';
    const sw = document.createElement('div');
    sw.className = 'switch' + (p.enabled ? ' on' : '');
    sw.addEventListener('click', async () => {
      try {
        const r = await fetch(API + '/plugins/' + encodeURIComponent(p.id) + '/enable', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: !p.enabled })
        });
        if (r.ok) { loadPlugins(); loadTools(); }
      } catch (e) {}
    });
    if (p.type === 'http_tool' && p.toolId) {
      const tst = document.createElement('button');
      tst.className = 'pill-act';
      tst.textContent = '测试';
      tst.addEventListener('click', () => openToolTest(p.toolId, p.name, p.paramsSpec || '{}'));
      actions.appendChild(tst);
    }
    const edt = document.createElement('button');
    edt.className = 'pill-act';
    edt.textContent = '编辑';
    edt.addEventListener('click', () => openPluginEdit(p));
    actions.appendChild(edt);
    const del = document.createElement('button');
    del.className = 'pill-act danger';
    del.textContent = '删除';
    del.addEventListener('click', async () => {
      if (!(await askConfirm('确定删除插件「' + p.name + '」吗？', '删除', '取消'))) return;
      try {
        const r = await fetch(API + '/plugins/' + encodeURIComponent(p.id), { method: 'DELETE' });
        if (r.ok) { loadPlugins(); loadTools(); }
      } catch (e) {}
    });
    actions.appendChild(sw); actions.appendChild(del);
    row.appendChild(actions);
    box.appendChild(row);
  });
}
function openPlugins() {
  slideOpen($('pluginsPage'));
  closeChannelPicker(); closePlusMenu(); closeAtList();
  if ($('pluginForm')) $('pluginForm').style.display = 'none';
  loadPlugins();
}
function closePlugins() { slideClose($('pluginsPage')); }
let editingPluginId = null;
function openPluginEdit(p) {
  editingPluginId = p ? p.id : null;
  $('plgName').value = p ? (p.name || '') : '';
  $('plgType').value = p ? (p.type || 'prompt_hook') : 'prompt_hook';
  $('plgDesc').value = p ? (p.description || '') : '';
  $('plgContent').value = p ? (p.content || '') : '';
  $('plgToolId').value = p ? (p.toolId || '') : '';
  $('plgMethod').value = p ? (p.httpMethod || 'GET') : 'GET';
  $('plgUrl').value = p ? (p.httpUrl || '') : '';
  $('plgParams').value = p ? (p.paramsSpec || '{}') : '{}';
  const isHttp = $('plgType').value === 'http_tool';
  $('plgHookFields').style.display = isHttp ? 'none' : '';
  $('plgHttpFields').style.display = isHttp ? '' : 'none';
  $('pluginForm').style.display = 'block';
}
if ($('pluginAddBtn')) $('pluginAddBtn').addEventListener('click', () => {
  if ($('pluginForm').style.display === 'block' && !editingPluginId) {
    $('pluginForm').style.display = 'none';
  } else {
    openPluginEdit(null);
  }
});
if ($('plgCancelBtn')) $('plgCancelBtn').addEventListener('click', () => {
  editingPluginId = null;
  $('pluginForm').style.display = 'none';
});
if ($('plgType')) $('plgType').addEventListener('change', () => {
  const isHttp = $('plgType').value === 'http_tool';
  $('plgHookFields').style.display = isHttp ? 'none' : '';
  $('plgHttpFields').style.display = isHttp ? '' : 'none';
});
if ($('plgSaveBtn')) $('plgSaveBtn').addEventListener('click', async () => {
  const name = ($('plgName').value || '').trim();
  if (!name) return;
  const type = $('plgType').value;
  const payload = {
    name, type,
    description: ($('plgDesc').value || '').trim(),
    enabled: true,
    content: ($('plgContent').value || '').trim(),
    toolId: ($('plgToolId').value || '').trim(),
    httpMethod: $('plgMethod').value,
    httpUrl: ($('plgUrl').value || '').trim(),
    paramsSpec: ($('plgParams').value || '{}').trim()
  };
  try {
    const url = editingPluginId ? (API + '/plugins/' + encodeURIComponent(editingPluginId)) : (API + '/plugins');
    const method = editingPluginId ? 'PUT' : 'POST';
    const r = await fetch(url, {
      method, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (r.ok) {
      editingPluginId = null;
      $('pluginForm').style.display = 'none';
      loadPlugins(); loadTools();
    }
  } catch (e) {}
});

let testingToolId = '', testingParamKeys = [];
const TOOL_FIELD_LABELS = {
  query: '输入要搜索的关键词', url: '输入网址（https://...）', path: '文件名（如 note.txt）',
  content: '要写入的文本内容', old_text: '要替换的原文字', new_text: '替换后的新文字',
  title: '记忆标题', tags: '标签（可选）', tz: '时区（默认 Asia/Shanghai）', dir: '子目录（留空查全部）'
};
function openToolTest(toolId, toolName, defaultParams) {
  testingToolId = toolId;
  testingParamKeys = [];
  $('ttTitle').textContent = (toolName || toolId) + ' · 体验测试';
  const box = $('ttFields');
  box.innerHTML = '';
  $('ttVisualResult').style.display = 'none';
  $('ttVisualResult').innerHTML = '';
  let sample = {};
  try { sample = JSON.parse(defaultParams || '{}'); } catch (e) {}
  const keys = Object.keys(sample);
  if (!keys.length) {
    $('ttHint').textContent = '此工具无需填写参数，直接点击下方「开始测试」即可查看效果。';
  } else {
    $('ttHint').textContent = '填写下面信息后点「开始测试」，马上看到真实结果：';
    keys.forEach(k => {
      if (k === 'offset' || k === 'limit') return;
      testingParamKeys.push(k);
      const wrap = document.createElement('div');
      wrap.className = 'vt-field';
      wrap.innerHTML = '<label>' + escHtml(TOOL_FIELD_LABELS[k] || k) + '</label>' +
        '<input id="tt_in_' + escHtml(k) + '" placeholder="' + escHtml(String(sample[k] || '')) + '" />';
      box.appendChild(wrap);
    });
  }
  $('toolTestModal').style.display = 'flex';
}
function renderVisualToolResult(toolId, d) {
  const vr = $('ttVisualResult');
  vr.style.display = 'block';
  if (!d || d.ok === false || d.error) {
    vr.innerHTML = '<div style="color:#ef4444;font-weight:600">✕ 执行未成功</div><div class="vt-res-s">' + escHtml((d && d.error) || '未知错误') + '</div>';
    return;
  }
  if (toolId === 'search_web') {
    const arr = d.results || [];
    if (!arr.length) { vr.innerHTML = '<div>未搜索到相关结果，请检查网络或换个关键词试试。</div>'; return; }
    vr.innerHTML = '<div style="font-weight:600;color:#10b981;margin-bottom:6px">✓ 共找到 ' + arr.length + ' 条真实结果（来源：' + escHtml(d.source || '综合') + '）</div>' +
      arr.slice(0, 5).map(it => '<div class="vt-res-item"><div class="vt-res-t">' + escHtml(it.title || '无标题') + '</div>' +
        (it.snippet ? '<div class="vt-res-s">' + escHtml(it.snippet.slice(0, 90)) + '</div>' : '') + '</div>').join('');
    return;
  }
  if (toolId === 'now') {
    vr.innerHTML = '<div style="font-size:18px;font-weight:700;color:var(--accent)">' + escHtml(d.formatted || d.iso || JSON.stringify(d)) + '</div>' +
      '<div class="vt-res-s">时区：' + escHtml(d.timezone || 'Asia/Shanghai') + '</div>';
    return;
  }
  if (toolId === 'list_files') {
    const fs = d.files || [];
    vr.innerHTML = '<div style="font-weight:600;margin-bottom:6px">沙箱共有 ' + fs.length + ' 个文件</div>' +
      (fs.length ? fs.map(f => '<div class="vt-res-s">📄 ' + escHtml(f.path) + ' (' + f.size + ' B)</div>').join('') : '<div class="vt-res-s">当前还没有文件</div>');
    return;
  }
  if (d.body) {
    vr.innerHTML = '<div style="font-weight:600;color:#10b981;margin-bottom:4px">✓ 接口返回成功 (HTTP ' + escHtml(String(d.status || 200)) + ')</div>' +
      '<div class="vt-res-s" style="white-space:pre-wrap;word-break:break-all">' + escHtml(String(d.body).slice(0, 500)) + '</div>';
    return;
  }
  vr.innerHTML = '<div style="font-weight:600;color:#10b981;margin-bottom:4px">✓ 执行成功</div>' +
    '<div class="vt-res-s" style="white-space:pre-wrap;word-break:break-all">' + escHtml(d.content || d.note || JSON.stringify(d, null, 2)) + '</div>';
}
if ($('ttCloseBtn')) $('ttCloseBtn').addEventListener('click', () => { $('toolTestModal').style.display = 'none'; });
if ($('ttRunBtn')) $('ttRunBtn').addEventListener('click', async () => {
  const args = {};
  testingParamKeys.forEach(k => {
    const inp = $('tt_in_' + k);
    if (inp && inp.value.trim()) args[k] = inp.value.trim();
  });
  const vr = $('ttVisualResult');
  vr.style.display = 'block';
  vr.innerHTML = '<div class="vt-res-s">正在测试运行中…</div>';
  try {
    const r = await fetch(API + '/tools', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: testingToolId, args })
    });
    renderVisualToolResult(testingToolId, await r.json());
  } catch (e) {
    renderVisualToolResult(testingToolId, { ok: false, error: e.message });
  }
});

if ($('openBackupBtn')) $('openBackupBtn').addEventListener('click', () => {
  $('backupTip').textContent = '';
  $('backupModal').style.display = 'flex';
});
if ($('bkCloseBtn')) $('bkCloseBtn').addEventListener('click', () => { $('backupModal').style.display = 'none'; });

if ($('bkCopyBtn')) $('bkCopyBtn').addEventListener('click', () => copyTextSafe(window.__lastBackupJson || $('backupText').value, $('bkCopyBtn')));
if ($('bkImportBtn')) $('bkImportBtn').addEventListener('click', async () => {
  const btn = $('bkImportBtn');
  if (btn.disabled) return;
  const raw = String(window.__pendingImportJson || $('backupText').value || '').trim();
  if (!raw || raw.startsWith('【')) { $('backupTip').textContent = '请先点击「选 JSON 文件」或粘贴备份 JSON'; return; }
  btn.disabled = true;
  $('backupTip').textContent = '正在恢复数据，请稍候…';
  try {
    await new Promise(r => setTimeout(r, 30));
    const r = await fetch(API + '/backup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw
    });
    const d = await r.json();
    if (r.ok && d.ok) {
      window.__pendingImportJson = '';
      $('backupTip').textContent = '✅ 恢复成功（共导入 ' + (d.restored || 0) + ' 项），已自动刷新！';
      loadPlugins(); loadTools(); loadSkills();
    } else {
      $('backupTip').textContent = '恢复失败：' + (d.error || '格式错误');
    }
  } catch (e) { $('backupTip').textContent = '恢复失败：' + e.message; }
  finally { btn.disabled = false; }
});
if ($('logsCopyBtn')) $('logsCopyBtn').addEventListener('click', async () => {
  try {
    const r = await fetch(API + '/logs');
    const d = await r.json();
    copyTextSafe(JSON.stringify(d.items || [], null, 2), $('logsCopyBtn'));
  } catch (e) {}
});

function openLogsPage() {
  slideOpen($('logsPage'));
  renderRuntimeLogs($('logsBody'), 'ALL');
}
function closeLogsPage() { slideClose($('logsPage')); }
if ($('logsBackBtn')) $('logsBackBtn').addEventListener('click', closeLogsPage);
if ($('logsRefreshBtn')) $('logsRefreshBtn').addEventListener('click', () => renderRuntimeLogs($('logsBody'), 'ALL'));
if ($('devRuntimeLogsBtn')) $('devRuntimeLogsBtn').addEventListener('click', openLogsPage);

// ---------- 需求⑩：+ 菜单 ----------
let plusOutsideListener = null;
function openPlusMenu() {
  closePlusMenu();
  $('plusMenu').style.display = 'flex';
  $('plusBtn').className = 'on';
  const outside = (ev) => {
    if ($('plusMenu').contains && $('plusMenu').contains(ev.target)) return;
    if (ev.target === $('plusBtn') || ($('plusBtn') && $('plusBtn').contains && $('plusBtn').contains(ev.target))) return;
    closePlusMenu();
  };
  plusOutsideListener = outside;
  if (document.addEventListener) document.addEventListener('click', outside, true);
}
function closePlusMenu() {
  if ($('plusMenu')) $('plusMenu').style.display = 'none';
  if ($('plusBtn')) $('plusBtn').className = '';
  if (plusOutsideListener && document.removeEventListener) {
    document.removeEventListener('click', plusOutsideListener, true);
    plusOutsideListener = null;
  }
}
function pickImage() {
  closePlusMenu();
  if (window.AppBridge && window.AppBridge.pickImage) {
    window.AppBridge.pickImage('onImagePicked');
  } else { addMsg('当前环境不支持选择图片', 'err'); }
}
function pickFile() {
  closePlusMenu();
  if (window.AppBridge && window.AppBridge.pickFile) {
    window.AppBridge.pickFile('onFilePicked');
  } else { addMsg('当前环境不支持选择文件', 'err'); }
}
/** 原生回调：图片 data URL 入队。 */
function onImagePicked(payload) {
  if (!payload) { addMsg('图片过大或读取失败', 'err'); return; }
  const obj = typeof payload === 'string' ? { name: 'image.jpg', data: payload } : payload;
  if (!obj.data) { addMsg('图片过大或读取失败', 'err'); return; }
  pendingImages.push(obj);
  updateAttachHint();
}
/** 原生回调：文件内容入队（payload 可为字符串或 {name,text,error}）。 */
function onFilePicked(payload) {
  const obj = typeof payload === 'string' ? { name: '附件.txt', text: payload } : payload;
  if (!obj || obj.error) { addMsg(obj && obj.error ? obj.error : '文件读取失败', 'err'); return; }
  pendingFiles.push(obj);
  updateAttachHint();
}
/** 需求⑧：发送后清空提示；未发送时列出附件名，便于回看历史。 */
function updateAttachHint() {
  const bar = $('attachBar');
  if (!bar) return;
  bar.innerHTML = '';
  if (!pendingImages.length && !pendingFiles.length) {
    bar.style.display = 'none';
    return;
  }
  bar.style.display = 'flex';
  pendingImages.forEach((img, idx) => {
    const chip = document.createElement('div');
    chip.className = 'att-chip';
    chip.innerHTML = '<img class="att-thumb" src="' + escHtml(img.data) + '" alt="" />' +
      '<span class="att-name">' + escHtml(img.name || '图片') + '</span>';
    const th = chip.querySelector && chip.querySelector('.att-thumb');
    if (th) th.addEventListener('click', () => {
      if ($('imgLightboxSrc') && $('imgLightbox')) {
        $('imgLightboxSrc').src = img.data;
        $('imgLightbox').style.display = 'flex';
      }
    });
    const del = document.createElement('button');
    del.className = 'att-del'; del.textContent = '×'; del.title = '取消这张图片';
    del.addEventListener('click', () => { pendingImages.splice(idx, 1); updateAttachHint(); });
    chip.appendChild(del);
    bar.appendChild(chip);
  });
  pendingFiles.forEach((f, idx) => {
    const chip = document.createElement('div');
    chip.className = 'att-chip';
    chip.innerHTML = '<span style="font-size:15px">📄</span><span class="att-name">' + escHtml(f.name || '文件') + '</span>';
    const del = document.createElement('button');
    del.className = 'att-del'; del.textContent = '×'; del.title = '取消这个文件';
    del.addEventListener('click', () => { pendingFiles.splice(idx, 1); updateAttachHint(); });
    chip.appendChild(del);
    bar.appendChild(chip);
  });
}
/** + 菜单里的技能/工具/插件：把引用名填入输入框（技能为 @名，工具/插件为 @名 说明需在工具页了解用法）。 */
function quickInsert(kind) {
  closePlusMenu();
  // #18 插件与技能/工具一样弹列表（暂无插件时显示「暂无插件」），不再跳插件页
  inputEl.value += '@';
  inputEl.focus();
  showAtList('', kind === '工具' ? '工具' : (kind === '插件' ? '插件' : '技能'));
}

// ---------- 需求⑨：@ 引用列表（需求② 类型标识、需求③ 按入口分类） ----------
let atScope = '';   // '' = 全部（输入 @ 触发）；'技能' / '工具' = + 菜单指定入口
// v1.1.20 #2：列表弹出后，点空白/发送/其它键即收起（不再只能点列表项才关）。
let atOutsideListener = null;
function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function renderInputMirror() {
  const m = $('inputMirror');
  if (!m) return;
  const v = inputEl.value;
  let out = '';
  let p = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '@' && i + 1 < v.length && v[i + 1] === '\u200b') {
      const end = v.indexOf('\u200b', i + 2);
      if (end > i + 1) {
        out += escHtml(v.slice(p, i));
        out += '<span class="hl">' + escHtml(v.slice(i, end + 1)) + '</span>';
        i = end; p = end + 1;
      }
    }
  }
  out += escHtml(v.slice(p)) + '\u200b';   // 末尾零宽：保证换行与 textarea 完全一致
  m.innerHTML = out;
  m.scrollTop = inputEl.scrollTop;
}
function ensureAtOutside() {
  if (atOutsideListener) return;
  atOutsideListener = (ev) => {
    const list = $('atList');
    if (list.contains && list.contains(ev.target)) return;
    if (ev.target === inputEl) return;   // 点输入框继续打字由 input 事件管理
    closeAtList();
  };
  if (document.addEventListener) document.addEventListener('click', atOutsideListener, true);
}
// ---------- v1.1.24 #2：技能列表节流刷新 ----------
// 进入 App 后首次弹 @/加号 列表时，若从未拉过技能就会显示「暂无技能」；
// 启动预载（见文件末尾 boot）+ 每次弹列表按 3s 节流向后台刷新，刷新完成后重绘。
let lastSkillsFetch = 0;
let atLastFilter = '';
function refreshSkillsThrottled() {
  const now = Date.now();
  if (now - lastSkillsFetch <= 3000) return;
  lastSkillsFetch = now;
  Promise.all([loadSkills(), loadPlugins(), loadTools()]).then(() => {
    if ($('atList').style.display === 'block') showAtList(atLastFilter);
  }).catch(() => { /* 忽略 */ });
}
function collectAtItems() {
  const items = [];
  // #18 '插件' 作用域只返回插件（当前为空），不能把技能/工具混进来
  if (!atScope || atScope === '技能') skills.forEach(s => items.push({ name: s.name, kind: '技能', cls: 'k-skill' }));
  if (!atScope || atScope === '工具') toolItems.filter(t => t && t.category !== 'plugin' && !(t.id && String(t.id).startsWith('plg_'))).forEach(t => items.push({ name: t.name, kind: '工具', cls: 'k-tool' }));
  if (!atScope || atScope === '插件') (plugins || []).forEach(p => items.push({ name: p.name, kind: '插件', cls: 'k-plugin' }));
  return items;
}
function showAtList(filter, scope) {
  if (typeof scope === 'string') atScope = scope;
  atLastFilter = filter || '';
  // v1.1.24 #2：每次弹列表节流刷新技能缓存（3s 内不重复请求）
  refreshSkillsThrottled();
  const list = $('atList');
  const q = (filter || '').toLowerCase();
  const items = collectAtItems().filter(x => !q || x.name.toLowerCase().indexOf(q) >= 0);
  list.innerHTML = '';
  if (!items.length) {
    // #18 插件入口即便为空也要弹列表，明确显示「暂无插件」
    if (atScope === '插件' || atScope === '技能' || atScope === '工具') {
      const empty = document.createElement('div');
      empty.className = 'at-title';
      empty.textContent = '暂无' + atScope;
      list.appendChild(empty); list.style.display = 'block'; ensureAtOutside();
    } else list.style.display = 'none';
    return;
  }
  const title = document.createElement('div');
  title.className = 'at-title';
  title.textContent = atScope ? ('选择要引用的' + atScope + '（仅显示' + atScope + '）')
    : '选择要引用的技能 / 工具';
  list.appendChild(title);
  items.forEach(x => {
    const b = document.createElement('button');
    b.innerHTML = x.name + ' <span class="at-kind ' + x.cls + '">' + x.kind + '</span>';
    b.addEventListener('click', () => {
      // v1.1.20 #1/#3：仅"点列表项"才把光标前的 @片段 替换成「激活 token」——
      // 形式为 @(零宽空格)技能名(零宽空格)。零宽空格是激活标记：
      //   ① 镜像层据此渲染黄色高亮；② 后端据此精确注入提示词（手打 @1 无此标记不触发）；
      //   ③ 随消息 content 持久化，切会话后历史气泡仍能重建高亮。
      const pos = inputEl.selectionStart;
      const before = inputEl.value.slice(0, pos);
      const at = before.lastIndexOf('@');
      const token = '@\u200b' + x.name + '\u200b';
      if (at >= 0) {
        inputEl.value = before.slice(0, at) + token + ' ' + inputEl.value.slice(pos);
        inputEl.selectionStart = inputEl.selectionEnd = at + token.length + 1;
      } else {
        inputEl.value = inputEl.value.slice(0, pos) + token + ' ' + inputEl.value.slice(pos);
        inputEl.selectionStart = inputEl.selectionEnd = pos + token.length + 1;
      }
      renderInputMirror();
      list.style.display = 'none';
      closeAtList();   // v1.1.20 #2：选中后收起列表
      inputEl.focus();
    });
    list.appendChild(b);
  });
  list.style.display = 'block'; ensureAtOutside();
}
function closeAtList() {
  $('atList').style.display = 'none';
  if (atOutsideListener && document.removeEventListener) {
    document.removeEventListener('click', atOutsideListener, true);
    atOutsideListener = null;
  }
}
// 需求⑤：软键盘弹起时底栏三选项不占位，避免遮住正在输入的字段
function bindKeyboardGuard() {
  const setKbd = (on) => { document.body.classList[on ? 'add' : 'remove']('kbd-open'); };
  let baseVh = (window.visualViewport ? window.visualViewport.height : window.innerHeight) || 640;
  let kbdShownOnce = false;
  const checkKbdHeight = () => {
    const vh = (window.visualViewport ? window.visualViewport.height : window.innerHeight) || 640;
    if (vh > baseVh) baseVh = vh;
    if (vh < baseVh - 100) {
      kbdShownOnce = true;
      setKbd(true);
    } else if (kbdShownOnce && vh >= baseVh - 60) {
      kbdShownOnce = false;
      setKbd(false);
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.id !== 'input' && a.blur) {
        try { a.blur(); } catch (e) {}
      }
    }
  };
  document.addEventListener('focusin', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) setKbd(true);
  });
  document.addEventListener('focusout', (e) => {
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) setKbd(false);
    }, 120);
  });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', checkKbdHeight);
  window.addEventListener('resize', checkKbdHeight);
}
inputEl.addEventListener('input', () => {
  const pos = inputEl.selectionStart;
  const before = inputEl.value.slice(0, pos);
  const at = before.lastIndexOf('@');
  if (at >= 0 && !/\s/.test(before.slice(at + 1))) showAtList(before.slice(at + 1), '');
  else closeAtList();
});

// ---------- 设置页 / 个性化 / 关于 ----------
// v1.1.45 #1：三分区改为"常驻物理并排轨道"。可见性由 #settingsTrack 的 translateX 决定，
// .on 只作当前分区逻辑标记。点击=无动画瞬移到目标格；拖拽=轨道 1:1 跟手；松手=吸附。
const SETTINGS_TABS = ['Models', 'Personal', 'About'];
function trackEl() { return $('settingsTrack'); }
function settingsIdx() {
  for (let i = 0; i < SETTINGS_TABS.length; i++) {
    const e = $('tab' + SETTINGS_TABS[i]);
    if (e && e.classList && e.classList.contains('on')) return i;
  }
  return 0;
}
function settingsW() {
  const b = $('settingsBody');
  return (b && b.clientWidth) || winW();
}
// 把轨道摆到第 i 格（px 可为小数用于跟手）；anim=false → 无过渡（秒切/跟手）
function trackPlace(px, anim) {
  const t = trackEl(); if (!t || !t.style) return;
  t.style.transition = anim ? 'transform .22s ease' : 'none';
  t.style.transform = 'translateX(' + px + 'px)';
}
function switchTab(name, snap) {   // snap=true → 轨道带动画吸附到目标格（手势松手用）；默认 false → 瞬移（点底栏秒切）
  SETTINGS_TABS.forEach(n => {
    const on = n === name;
    const sec = $('tab' + n);
    if (sec) sec.className = on ? 'sec on' : 'sec';
    $('tabBtn' + n).className = on ? 'on' : '';
  });
  trackPlace(-settingsIdx() * settingsW(), !!snap);
}
// v1.1.45 #1：转屏/窗口尺寸变化后按新格宽重定位轨道，避免错位（无动画，直接对齐）
if (window.addEventListener) window.addEventListener('resize', function () {
  try { trackPlace(-settingsIdx() * settingsW(), false); } catch (e) {}
});
/** 用 /channels 探测：只有 App 本地网关有此路由，网页预览版自动隐藏设置入口。 */
async function loadSettings() {
  try {
    const r = await fetch(API + '/channels', { method: 'GET' });
    if (!r.ok) return;
    await r.json();
    settingsBtnEl.style.display = 'block';
  } catch (e) { /* 探测失败即隐藏，网页版不受影响 */ }
}
function openSettings() {
  slideOpen(settingsPageEl);
  closeChannelPicker(); closePlusMenu(); closeAtList();
  ['tabModels', 'tabPersonal', 'tabAbout'].forEach(id => { if ($(id)) $(id).scrollTop = 0; });
  requestAnimationFrame(() => setTimeout(loadSettingsData, 40));
}
function loadSettingsData() { switchTab('Models'); loadChannels(); loadPrefs(); loadAbout(); }   // v1.1.42 #5：跟手进入设置时单独加载数据(不走 slideOpen 的 CSS 动画)
function closeSettings() { slideClose(settingsPageEl); setTimeout(() => switchTab('Models', false), 240); }
function applyTheme(theme) {
  currentTheme = theme === 'dark' ? 'dark' : 'light';
  document.body.className = currentTheme === 'dark' ? 'dark' : '';
  $('themeLightBtn').className = currentTheme === 'light' ? 'on' : '';
  $('themeDarkBtn').className = currentTheme === 'dark' ? 'on' : '';
  applyAccent(currentAccent);          // v1.1.30 #1：深浅切换时主题色按对应深浅版重算；v1.1.32 #1：并同步状态栏色(收口于 applyAccent)
  renderAccentChoices();               // 色块背景跟随当前深浅模式
}
async function loadPrefs() {
  try {
    const r = await fetch(API + '/prefs', { method: 'GET' });
    if (!r.ok) { applyTheme('light'); return; }
    const d = await r.json();
    const nextTheme = (d.theme === 'dark') ? 'dark' : 'light';
    const nextAccent = accentPreset(d.accentColor || '').id;
    if (nextTheme !== currentTheme || nextAccent !== currentAccent) {
      currentAccent = nextAccent;
      applyTheme(nextTheme);
    } else {
      $('themeLightBtn').className = currentTheme === 'light' ? 'on' : '';
      $('themeDarkBtn').className = currentTheme === 'dark' ? 'on' : '';
      renderAccentChoices();
    }
    applyAccent(currentAccent);
    renderAccentChoices();
    // #8 个性化开关默认全开（老 prefs 里显式写 false 才关）
    streamMode = d.stream !== false;
    agentLoopMode = d.agentLoop !== false;
    timingMode = d.showTiming !== false;
    showTokenMode = d.showTokenOn === true;
    reasoningEffort = d.reasoningEffort || 'high';
    // v1.1.15 #5：思考等级传参开关默认关，用独立键避免旧 prefs 干扰
    reasoningParamMode = d.reasoningParamOn === true;
    // v1.1.15 #4：显示工具调用默认关（旧 prefs 里显式 true 才开）
    showToolMode = d.showToolCalls === true;
    userProfileOn = d.userProfileOn !== false;
    // v1.1.24 #1：测试模式三级开关（默认关）
    testMode = d.testMode === true;
    promptViewerOn = d.promptViewerOn === true;
    promptHistoryOn = d.promptHistoryOn === true;
    applyTestModeUI();
    $('streamSwitch').className = 'switch' + (streamMode ? ' on' : '');
    $('loopSwitch').className = 'switch' + (showToolMode ? ' on' : '');
    $('timingSwitch').className = 'switch' + (timingMode ? ' on' : '');
    if ($('tokenSwitch')) $('tokenSwitch').className = 'switch' + (showTokenMode ? ' on' : '');
    window.replyNotifyOn = d.replyNotifyOn !== false;
    if ($('replyNotifySwitch')) $('replyNotifySwitch').className = 'switch' + (window.replyNotifyOn ? ' on' : '');
  } catch (e) { applyTheme('light'); }
}
async function togglePref(key, val) {
  try {
    await fetch(API + '/prefs', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [key]: val })
    });
  } catch (e) { /* 忽略 */ }
}
function bindOptionSwitches() {
  $('streamSwitch').addEventListener('click', () => {
    streamMode = !streamMode;
    $('streamSwitch').className = 'switch' + (streamMode ? ' on' : '');
    togglePref('stream', streamMode);
  });
  // v1.1.15 #4：工具自动执行已内置开启不提醒，此开关只控制「显示工具调用」
  $('loopSwitch').addEventListener('click', () => {
    showToolMode = !showToolMode;
  if (currentId) selectAgent(currentId, currentSessionId);
    $('loopSwitch').className = 'switch' + (showToolMode ? ' on' : '');
    togglePref('showToolCalls', showToolMode);
  });
  $('timingSwitch').addEventListener('click', () => {
    timingMode = !timingMode;
    $('timingSwitch').className = 'switch' + (timingMode ? ' on' : '');
    togglePref('showTiming', timingMode);
    refreshTimingMetas();   // v1.1.28 #2：实时刷新当前会话耗时标注，不再需要切换会话
  });
  if ($('tokenSwitch')) $('tokenSwitch').addEventListener('click', () => {
    showTokenMode = !showTokenMode;
    $('tokenSwitch').className = 'switch' + (showTokenMode ? ' on' : '');
    togglePref('showTokenOn', showTokenMode);
    refreshTimingMetas();
  });
  if ($('replyNotifySwitch')) $('replyNotifySwitch').addEventListener('click', () => {
    window.replyNotifyOn = !(window.replyNotifyOn !== false);
    $('replyNotifySwitch').className = 'switch' + (window.replyNotifyOn ? ' on' : '');
    togglePref('replyNotifyOn', window.replyNotifyOn);
  });
}
async function chooseTheme(theme) {
  applyTheme(theme);
  try {
    await fetch(API + '/prefs', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: currentTheme })
    });
    $('themeHint').textContent = currentTheme === 'dark' ? '已切换为深色' : '已切换为浅色';
  } catch (e) { $('themeHint').textContent = '主题已临时切换，保存失败：' + e.message; }
}
async function loadAbout() {
  try {
    const r = await fetch(API + '/about', { method: 'GET' });
    if (!r.ok) return;
    const d = await r.json();
    $('aboutUrl').textContent = d.projectUrl || 'https://github.com/asd11288k/helper2';
    $('aboutAuthor').textContent = d.author || '子兮';
    $('aboutVersion').textContent = d.version || '1.1.45';
    fetch(API + '/runtime/info').then(r2 => r2.ok ? r2.json() : null).then(rt => {
      if (rt && $('aboutKernel')) {
        $('aboutKernel').textContent = '小助手内核 ' + (rt.kernelVersion || '1.4.2') +
          ' · ' + (rt.toolsCount || 0) + ' 工具 · ' + (rt.enabledPluginsCount || 0) + '/' + (rt.pluginsCount || 0) + ' 插件';
      }
    }).catch(() => {});
  } catch (e) { /* 保留 HTML 里的默认值 */ }
}

// ---------- #17 用户设定 ----------
async function loadMemories() {
  const box = $('memList');
  if (!box) return;
  try {
    const r = await fetch(API + '/memory');
    if (!r.ok) return;
    const items = (await r.json()).memories || [];
    box.innerHTML = '';
    if (!items.length) {
      box.innerHTML = '<div class="rc-empty-card">暂无长期记忆。聊天时说“记住……”或点击右上角「记一条」添加。</div>';
      return;
    }
    items.forEach(m => {
      const el = document.createElement('div');
      el.className = 'rc-item-card clickable expandable';
      const firstTag = m.tags ? String(m.tags).split(/[,，]/).map(t => t.trim()).filter(Boolean)[0] : '';
      const tagBadge = firstTag ? ('<span class="rc-badge accent">#' + escHtml(firstTag) + '</span>') : '';
      const fullTags = m.tags ? ('\n标签：' + String(m.tags).split(/[,，]/).map(t => t.trim()).filter(Boolean).map(t => '#' + t).join(' ')) : '';
      el.innerHTML =
        '<div class="rc-card-top">' +
          '<div class="rc-ico-box"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg></div>' +
          '<div class="rc-card-info">' +
            '<div class="rc-card-hd-row"><span class="rc-card-name">' + escHtml(m.title || '未命名记忆') + '</span>' + tagBadge + '</div>' +
            '<div class="rc-card-desc">' + escHtml(m.content || '暂无内容') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sk-detail"><div class="mem-det-txt">' + escHtml((m.content || '') + fullTags) + '</div><div class="mem-det-ops"></div></div>';
      el.querySelector('.rc-card-top').addEventListener('click', () => { el.classList.toggle('expanded'); });
      const ops = el.querySelector('.mem-det-ops');
      const ed = document.createElement('button');
      ed.className = 'pill-act';
      ed.textContent = '编辑';
      ed.addEventListener('click', ev => {
        ev.stopPropagation();
        editingMemoryId = m.id;
        $('memTitle').value = m.title || '';
        $('memContent').value = m.content || '';
        $('memTags').value = m.tags || '';
        if ($('memModalTitle')) $('memModalTitle').textContent = '编辑长期记忆';
        $('memSaveBtn').textContent = '更新记忆';
        $('memModal').style.display = 'flex';
        const _mmb = $('memModal').querySelector('.modal-box');
        if (_mmb) _mmb.scrollTop = 0;
      });
      const del = document.createElement('button');
      del.className = 'pill-act danger';
      del.textContent = '删除';
      del.addEventListener('click', async ev => {
        ev.stopPropagation();
        if (!(await askConfirm('确定删除这条长期记忆吗？', '删除', '取消'))) return;
        const r2 = await fetch(API + '/memory/' + encodeURIComponent(m.id), { method: 'DELETE' });
        if (r2.ok) loadMemories();
      });
      ops.appendChild(ed);
      ops.appendChild(del);
      box.appendChild(el);
    });
  } catch (e) {}
}
let editingMemoryId = '';
if ($('memAddToggleBtn')) $('memAddToggleBtn').addEventListener('click', () => {
  editingMemoryId = '';
  if ($('memModalTitle')) $('memModalTitle').textContent = '新建长期记忆';
  $('memTitle').value = '';
  $('memContent').value = '';
  $('memTags').value = '';
  $('memSaveBtn').textContent = '保存记忆';
  $('memModal').style.display = 'flex';
  const _mmb = $('memModal').querySelector('.modal-box');
  if (_mmb) _mmb.scrollTop = 0;
});
if ($('memCancelBtn')) $('memCancelBtn').addEventListener('click', () => { $('memModal').style.display = 'none'; });
if ($('memSaveBtn')) $('memSaveBtn').addEventListener('click', async () => {
  const title = ($('memTitle').value || '').trim();
  const content = ($('memContent').value || '').trim();
  const tags = ($('memTags').value || '').trim();
  if (!title && !content) return;
  try {
    const url = editingMemoryId ? (API + '/memory/' + encodeURIComponent(editingMemoryId)) : (API + '/memory');
    const method = editingMemoryId ? 'PUT' : 'POST';
    const r = await fetch(url, {
      method: method, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, content, tags })
    });
    if (r.ok) {
      editingMemoryId = '';
      $('memSaveBtn').textContent = '保存记忆';
      $('memTitle').value = ''; $('memContent').value = ''; $('memTags').value = '';
      $('memModal').style.display = 'none';
      loadMemories();
    }
  } catch (e) {}
});
if (typeof chatEl !== 'undefined' && chatEl && chatEl.addEventListener && $('scrollBottomBtn')) {
  chatEl.addEventListener('scroll', () => {
    const gap = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight;
    $('scrollBottomBtn').style.display = gap > 180 ? 'flex' : 'none';
  });
  $('scrollBottomBtn').addEventListener('click', () => {
    chatEl.scrollTop = chatEl.scrollHeight;
    $('scrollBottomBtn').style.display = 'none';
  });
}
function openUserPage() {
  if (typeof _userSettingSnap !== 'undefined') _userSettingSnap = $('userSetting') ? $('userSetting').value : '';
  loadMemories();
  slideOpen($('userPage'));
  closeChannelPicker(); closePlusMenu(); closeAtList();
  if ($('userBody')) $('userBody').scrollTop = 0;
  loadUserProfile();
}
function closeUserPage() { slideClose($('userPage')); }
async function loadUserProfile() {
  try {
    const r = await fetch(API + '/profile', { method: 'GET' });
    if (!r.ok) return;
    const d = await r.json();
    userProfileOn = d.enabled !== false;
    $('userSetting').value = d.content || '';
    _userSettingSnap = $('userSetting').value;
    $('userProfileSwitch').className = 'switch' + (userProfileOn ? ' on' : '');
  } catch (e) { /* 网页预览版无此路由，忽略 */ }
}
async function saveUserProfile() {
  const content = $('userSetting').value;
  try {
    const r = await fetch(API + '/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: content, enabled: userProfileOn }) });
    const d = await r.json();
    if (r.ok && typeof _userSettingSnap !== 'undefined') _userSettingSnap = content;
    $('userHint').textContent = r.ok ? '已保存' : '保存失败';
  } catch (e) { $('userHint').textContent = '保存失败：' + e.message; }
}

// ---------- v1.1.27 #4：测试模式修改系统提示词 ----------
function openPromptOverridePage() {
  slideOpen($('promptOverridePage'));
  closeChannelPicker(); closePlusMenu(); closeAtList();
  loadPromptOverride();
}
function closePromptOverridePage() { slideClose($('promptOverridePage')); }
async function loadPromptOverride() {
  try {
    const r = await fetch(API + '/prompt_override');
    const d = await r.json();
    $('poGuide').value = d.guide || '';
    $('poManual').value = d.manual || '';
    $('poHint').textContent = d.overridden
      ? '（已自定义：保存即覆盖；点「恢复默认」还原内置内容）'
      : '（当前为内置默认内容，修改保存后即覆盖）';
  } catch (e) { /* 网页预览版无此路由，忽略 */ }
}
async function savePromptOverride() {
  const g = $('poGuide').value;
  const m = $('poManual').value;
  try {
    const r = await fetch(API + '/prompt_override', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guide: g, manual: m }) });
    $('poHint').textContent = r.ok ? '已保存，下次对话起生效' : '保存失败';
  } catch (e) { $('poHint').textContent = '保存失败：' + e.message; }
}
async function resetPromptOverride() {
  try {
    const r = await fetch(API + '/prompt_override', { method: 'DELETE' });
    const d = await r.json();
    if (r.ok) {
      $('poGuide').value = d.guide || '';
      $('poManual').value = d.manual || '';
      $('poHint').textContent = '已恢复默认';
    } else { $('poHint').textContent = '恢复失败'; }
  } catch (e) { $('poHint').textContent = '恢复失败：' + e.message; }
}

// ---------- ⑤ 技能管理 ----------
function openSkills() {
  slideOpen(skillsPageEl);
  $('skForm').style.display = 'none';
  $('skillsBody').style.display = '';   // v1.1.19 #1：进入技能页确保列表可见（防御上次遗留）
  closeChannelPicker();
  loadSkills();
}
function closeSkills() { slideClose(skillsPageEl); }
async function loadSkills() {
  try {
    const r = await fetch(API + '/skills', { method: 'GET' });
    if (!r.ok) return;
    skills = (await r.json()).skills || [];
    renderSkillList();
  } catch (e) { /* 网页预览版无此路由，忽略 */ }
}
function renderSkillList() {
  skillListEl.innerHTML = '';
  skills.forEach(s => {
    const row = document.createElement('div');
    row.className = 'sk-item';
    const main = document.createElement('div');
    main.className = 'sk-main';
    const nm = document.createElement('div');
    nm.className = 'sk-name';
    nm.textContent = '@' + s.name;
    const meta = document.createElement('div');
    meta.className = 'sk-meta';
    meta.textContent = (s.note || '无备注') + ' · ' + (s.prompt || '').slice(0, 30);
    meta.title = s.prompt || '';
    main.appendChild(nm); main.appendChild(meta);
    row.appendChild(main);
    const edit = document.createElement('button');
    edit.textContent = '编辑';
    edit.addEventListener('click', () => openSkillForm(s));
    const del = document.createElement('button');
    del.className = 'danger'; del.textContent = '删除';
    del.addEventListener('click', () => deleteSkill(s.id));
    row.appendChild(edit); row.appendChild(del);
    skillListEl.appendChild(row);
  });
}
function openSkillForm(s) {
  editingSkillId = s ? s.id : null;
  // v1.1.19 #1：技能表单为 #skillsPage 内 flex:1 覆盖卡片——打开时隐藏技能列表区
  // (#skillsBody)，表单占满顶栏以下并内部滚动；返回栏 #skillsBar 始终露出、不被遮挡。
  $('skillsBody').style.display = 'none';
  $('skForm').style.display = 'block';
  $('skFormTitle').textContent = s ? '编辑技能' : '新建技能';
  $('skName').value = s ? s.name : '';
  $('skNote').value = s ? (s.note || '') : '';
  $('skPrompt').value = s ? (s.prompt || '') : '';
  $('skFormTip').textContent = '';
}
function closeSkillForm() {
  editingSkillId = null;
  $('skForm').style.display = 'none';
  $('skillsBody').style.display = '';   // v1.1.19 #1：表单收起后恢复技能列表区
}
async function saveSkill() {
  const name = $('skName').value.trim();
  const prompt = $('skPrompt').value.trim();
  if (!name) { $('skFormTip').textContent = '请填写技能名称'; return; }
  if (!prompt) { $('skFormTip').textContent = '请填写提示词'; return; }
  const payload = { name: name, note: $('skNote').value.trim(), prompt: prompt };
  try {
    const url = editingSkillId ? API + '/skills/' + editingSkillId : API + '/skills';
    const r = await fetch(url, {
      method: editingSkillId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await r.json();
    if (!r.ok || data.error) {
      // v1.1.21 #2：重名时给出明确提示
      $('skFormTip').textContent = (r.status === 409 || data.error === 'name exists')
        ? '技能名已存在，请换一个名字' : '保存失败：' + (data.error || r.status);
      return;
    }
    closeSkillForm();
    await loadSkills();
  } catch (e) { $('skFormTip').textContent = '保存失败：' + e.message; }
}
async function deleteSkill(id) {
  if (!(await askConfirm('确定删除这个技能吗？', '删除', '取消'))) return;
  await fetch(API + '/skills/' + id, { method: 'DELETE' });
  await loadSkills();
}

// ---------- ⑥ 手机返回键状态机 ----------
/** 由 MainActivity.onKeyDown 通过 javascript: 调用：逐级关闭，聊天页才二次确认退出。 */
function onHardwareBack() {
  // v1.4.9：统一收口后的系统返回键状态机（零多层劫持包装）
  if ($('htmlPreviewModal') && $('htmlPreviewModal').style.display === 'flex') {
    if (typeof closeDailyCodePreview === 'function') closeDailyCodePreview();
    else { $('htmlPreviewModal').style.display = 'none'; if ($('htmlPreviewFrame')) $('htmlPreviewFrame').srcdoc = ''; }
    return;
  }
  if (typeof multiDelMode !== 'undefined' && multiDelMode) { exitMultiDeleteMode(); return; }
  if (typeof _selectingBubble !== 'undefined' && _selectingBubble) { exitInlineSelectionMode(); return; }
  if ($('notifyModal') && $('notifyModal').style.display === 'flex') { closeNotify(); return; }
  if ($('imgLightbox') && $('imgLightbox').style.display === 'flex') { $('imgLightbox').style.display = 'none'; return; }
  if ($('fullInputModal') && $('fullInputModal').style.display === 'flex') { closeFullInput(true); return; }
  if ($('providerModal') && $('providerModal').style.display === 'flex') { $('providerModal').style.display = 'none'; return; }
  const guardedModals = ['memModal', 'wbModal', 'piModal', 'skModal', 'plgModal', 'modal', 'msgEdit'];
  for (let i = 0; i < guardedModals.length; i++) {
    const mid = guardedModals[i], el = $(mid);
    if (el && el.style.display === 'flex') {
      if (typeof tryCloseModalGuarded === 'function') tryCloseModalGuarded(mid, () => { el.style.display = 'none'; });
      else el.style.display = 'none';
      return;
    }
  }
  const plainModals = ['toolTestModal', 'backupModal', 'wsPreviewModal'];
  for (let i = 0; i < plainModals.length; i++) {
    const el = $(plainModals[i]);
    if (el && el.style.display === 'flex') { el.style.display = 'none'; return; }
  }
  if ($('userPage') && $('userPage').style.display === 'flex') {
    if (typeof tryCloseUserPageGuarded === 'function') tryCloseUserPageGuarded();
    else closeUserPage();
    return;
  }
  if ($('wbNewBookModal') && $('wbNewBookModal').style.display === 'flex') { $('wbNewBookModal').style.display = 'none'; return; }
  if ($('wbEntriesPage') && $('wbEntriesPage').style.display === 'flex') { slideClose($('wbEntriesPage')); return; }
  if ($('avatarCropModal') && $('avatarCropModal').style.display === 'flex') { $('avatarCropModal').style.display = 'none'; return; }
  if ($('mtCellModal') && $('mtCellModal').style.display === 'flex') { $('mtCellModal').style.display = 'none'; return; }
  if ($('mtTableModal') && $('mtTableModal').style.display === 'flex') { $('mtTableModal').style.display = 'none'; return; }
  if ($('mtModelModal') && $('mtModelModal').style.display === 'flex') { $('mtModelModal').style.display = 'none'; return; }
  if ($('memTablePage') && $('memTablePage').style.display === 'flex') { slideClose($('memTablePage')); return; }
  if ($('roleCenterPage') && $('roleCenterPage').style.display === 'flex') { slideClose($('roleCenterPage')); return; }
  if ($('logsPage') && $('logsPage').style.display === 'flex') { slideClose($('logsPage')); return; }
  if ($('wsFilesPage') && $('wsFilesPage').style.display === 'flex') { closeWsFilesPage(); return; }
  // v1.1.39 #3：长按拖拽删除模式是顶层临时态，返回键优先结束它（停止抖动、收起垃圾桶，页面返回原样）
  if (dragMode) { stopDragMode(); return; }
  // ⑪ 渠道表单是覆盖式浮层，返回键必须先收它
  if ($('msgEdit').style.display === 'flex') { $('msgEdit').style.display = 'none'; return; }
  if ($('msgMenu').style.display === 'block') { closeMsgMenu(); return; }
  if ($('skForm').style.display === 'flex' || $('skForm').style.display === 'block') { closeSkillForm(); return; }
  if ($('userPage').style.display === 'flex') { closeUserPage(); return; }
  if ($('promptOverridePage').style.display === 'flex') { closePromptOverridePage(); return; }
  if ($('modelPicker').style.display === 'flex') { closeModelPicker(false); return; }
  if ($('chForm').style.display === 'block') { closeChannelForm(); return; }
  if (channelPicker.style.display === 'flex' || channelPicker.style.display === 'block') { closeChannelPicker(); return; }
  if ($('plusMenu').style.display === 'flex' || $('plusMenu').style.display === 'grid' || $('plusMenu').style.display === 'block') { closePlusMenu(); return; }
  if ($('atList').style.display === 'block') { closeAtList(); return; }
  if (modalEl.style.display === 'flex') { closeModal(); return; }
  if ($('logsPage') && $('logsPage').style.display === 'flex') { closeLogsPage(); return; }
  if ($('wsFilesPage') && $('wsFilesPage').style.display === 'flex') { closeWsFilesPage(); return; }
  if ($('promptPage').style.display === 'flex') { closePromptPage(); return; }
  if ($('toolsPage').style.display === 'flex') { closeTools(); return; }
  if ($('pluginsPage').style.display === 'flex') { closePlugins(); return; }
  if (skillsPageEl.style.display === 'flex') { closeSkills(); return; }
  if (settingsPageEl.style.display === 'flex') { closeSettings(); return; }
  if (!sidebarEl.classList.contains('collapsed')) { sidebarEl.classList.add('collapsed'); return; }
  if (window.AppBridge && window.AppBridge.exitApp) window.AppBridge.exitApp();   // v1.1.42 #1：交原生→回调前端统一对话框(确定后 doExit)
  else askConfirm('确定退出小助手吗？', '退出', '取消').then((ok) => { if (ok) window.close(); });   // 网页预览版走前端对话框
}

// v1.1.42 #1：原生 exitApp() 回调此函数，用前端统一对话框替代系统退出框，确认后调 doExit()。
function helperExitConfirm() {
  askConfirm('确定退出小助手吗？', '退出', '取消').then((ok) => {
    if (ok && window.AppBridge && window.AppBridge.doExit) window.AppBridge.doExit();
  });
}

// ---------- 事件绑定 ----------
newAgentBtn.addEventListener('click', openModal);
fOkEl.addEventListener('click', saveAgent);
fCancelEl.addEventListener('click', closeModal);
toggleBtn.addEventListener('click', toggleSidebar);
editAgentBtn.addEventListener('click', openEdit);
delAgentBtn.addEventListener('click', deleteCurrentSession);   // v1.1.39 #2：顶栏删除键改删当前会话
$('notifyOk').addEventListener('click', () => closeNotify(true));      // v1.1.42 #1：确定/我知道了 → resolve(true)
if ($('notifyCancel')) $('notifyCancel').addEventListener('click', () => closeNotify(false));   // 取消 → resolve(false)
clearChatBtn.addEventListener('click', clearChat);
sendBtn.addEventListener('click', () => { if (busy) onSendCancel(); else send(); });
inputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  else if (e.key === 'Escape') { closeAtList(); }   // v1.1.20 #2：Esc 收起 @ 列表
});
/** v1.1.26 #2：输入栏唯一高度收口。四个控件（+/渠道/输入框框子/发送）共用 #row 的
 *  --ctlH，只有这一个写入点；任何改动整排一起变，杜绝「改了没效果」。 */
function setControlRowHeight(contentHeight) {
  const wrap = $('inputWrap'); if (!wrap) return;
  const h = Math.max(38, Math.min(Math.max(contentHeight || 0, 38), 108));
  wrap.style.height = h + 'px';
}
function measureInputContentHeight() {
  const wrap = $('inputWrap');
  if (!wrap) return 38;
  const prev = wrap.style.height;
  wrap.style.height = '38px';
  const h = inputEl.scrollHeight;
  wrap.style.height = prev;
  return h;
}
inputEl.addEventListener('input', () => {
  setControlRowHeight(measureInputContentHeight());   // v1.1.30 #2：先复位再量，删空自动恢复原高
  renderInputMirror(); updateForceSendVisibility();
});
inputEl.addEventListener('scroll', () => {
  const m = $('inputMirror'); if (m) m.scrollTop = inputEl.scrollTop;   // 镜像层跟随滚动
});
channelTrigger.addEventListener('click', (ev) => {
  ev.stopPropagation();
  if (channelPicker.style.display === 'flex' || channelPicker.style.display === 'block') closeChannelPicker();
  else { closePlusMenu(); openChannelPicker(); }
});
settingsBtnEl.addEventListener('click', openSettings);
settingsBackBtn.addEventListener('click', closeSettings);
skillBtnEl.addEventListener('click', openSkills);
$('userBtn').addEventListener('click', openUserPage);
$('userBackBtn').addEventListener('click', closeUserPage);
$('userSaveBtn').addEventListener('click', saveUserProfile);
$('devPromptOverrideBtn').addEventListener('click', openPromptOverridePage);
$('poBackBtn').addEventListener('click', closePromptOverridePage);
$('poSaveBtn').addEventListener('click', savePromptOverride);
$('poResetBtn').addEventListener('click', resetPromptOverride);
$('userProfileSwitch').addEventListener('click', () => {
  userProfileOn = !userProfileOn;
  $('userProfileSwitch').className = 'switch' + (userProfileOn ? ' on' : '');
  try { fetch(API + '/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: userProfileOn }) }); } catch (e) { /* 忽略 */ }
});
if ($('mmCopyAll')) $('mmCopyAll').addEventListener('click', () => { copyMsgText(msgMenuText()); closeMsgMenu(); });
if ($('mmSelectCopy')) $('mmSelectCopy').addEventListener('click', () => {
  const targetBubble = msgMenuBubble;
  const px = window._msgMenuX || 0, py = window._msgMenuY || 0;
  closeMsgMenu();
  if (targetBubble) enterInlineSelectionMode(targetBubble, px, py);
});
$('mmEdit').addEventListener('click', () => {
  $('meText').value = msgMenuText();
  $('msgEdit').style.display = 'flex';
  closeMsgMenu();
});
if ($('mmRegen')) $('mmRegen').addEventListener('click', async () => {
  const idx = msgMenuIdx;
  closeMsgMenu();
  if (!currentId || idx < 0 || busy) return;
  try {
    const r = await fetch(API + '/agents/' + currentId);
    const d = await r.json();
    const ag = d.agent || {};
    const ss = ag.sessions || [];
    const curS = ss.find(s => s.id === currentSessionId) || ss[0] || {};
    const msgs = curS.messages || ag.messages || [];
    if (!msgs[idx]) return;
    let userIdx = -1;
    if (msgs[idx].role === 'user') {
      userIdx = idx;
    } else {
      for (let i = idx - 1; i >= 0; i--) {
        if (msgs[i] && msgs[i].role === 'user') { userIdx = i; break; }
      }
    }
    if (userIdx < 0) { showToast('未找到对应的用户提问'); return; }
    const userText = String(msgs[userIdx].content || '').replace(/\u200b/g, '').trim();
    if (!userText) return;
    if (!(await askConfirm('重新生成将会清空该消息之后的所有对话，确定继续重试吗？', '继续重试', '取消'))) return;
    const tr = await fetch(API + '/agents/' + currentId + '/messages/' + userIdx + '/truncate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: currentSessionId })
    });
    if (!tr.ok) { showToast('重置消息失败'); return; }
    await selectAgent(currentId, currentSessionId);
    if (inputEl) { inputEl.value = userText; send(); }
  } catch (e) { showToast('重新生成失败'); }
});
$('mmDel').addEventListener('click', () => {
  const idx = msgMenuIdx; closeMsgMenu(); enterMultiDeleteMode(idx);
});
$('meCancel').addEventListener('click', () => { $('msgEdit').style.display = 'none'; });
$('meSave').addEventListener('click', saveMsgEdit);
skillsBackBtn.addEventListener('click', closeSkills);
$('addSkillBtn').addEventListener('click', () => openSkillForm(null));
$('skCancelBtn').addEventListener('click', closeSkillForm);
$('skSaveBtn').addEventListener('click', saveSkill);
$('tabBtnModels').addEventListener('click', () => switchTab('Models'));   // v1.1.43 #2：点底栏按钮=秒切，绝不带过渡动画(dir 只属于手势路径)
$('tabBtnPersonal').addEventListener('click', () => switchTab('Personal'));
$('tabBtnAbout').addEventListener('click', () => switchTab('About'));
$('addChannelBtn').addEventListener('click', () => openChannelForm(null));
$('chCancelBtn').addEventListener('click', closeChannelForm);
$('chSaveBtn').addEventListener('click', saveChannel);
$('pullModelsBtn').addEventListener('click', pullModels);
$('themeLightBtn').addEventListener('click', () => chooseTheme('light'));
$('themeDarkBtn').addEventListener('click', () => chooseTheme('dark'));
// 需求③：工具/插件入口
$('toolBtn').addEventListener('click', openTools);
$('toolsBackBtn').addEventListener('click', closeTools);
$('pluginBtn').addEventListener('click', openPlugins);
$('pluginsBackBtn').addEventListener('click', closePlugins);
// 需求⑩：+ 菜单
$('plusBtn').addEventListener('click', (ev) => {
  ev.stopPropagation();
  const pm = $('plusMenu');
  if (pm && (pm.style.display === 'flex' || pm.style.display === 'grid' || pm.style.display === 'block')) closePlusMenu();
  else { closeAtList(); closeChannelPicker(); openPlusMenu(); }
});
$('pmImage').addEventListener('click', pickImage);
$('pmFile').addEventListener('click', pickFile);
$('pmSkill').addEventListener('click', () => quickInsert('技能'));
$('pmTool').addEventListener('click', () => quickInsert('工具'));
$('pmPlugin').addEventListener('click', () => quickInsert('插件'));

// ---------- v1.1.24 #1：测试模式 + 提示词查看器（B 预览 / A 历史） ----------
let testMode = false;          // 总开关（关→两子开关行与菜单入口全隐藏）
let promptViewerOn = false;    // B：提示词查看器
let promptHistoryOn = false;   // A：提示词查看器（历史）
let devUnlocked = false;       // 本次运行是否已连点版本号 7 次（testMode 为 true 时自动解锁）
let devTapCount = 0, devTapLast = 0;

/** 三个 prefs 开关 + 解锁状态 → UI：关于页 dev 区显隐、加号菜单两入口显隐。 */
function applyTestModeUI() {
  if (testMode) devUnlocked = true;   // 测试模式开着，进入关于页就能看到开关
  else devUnlocked = false;           // 关闭测试模式：三个功能选项整体收回，需再点满 7 次解锁
  $('devSection').style.display = devUnlocked ? '' : 'none';
  $('devModeSwitch').className = 'switch' + (testMode ? ' on' : '');
  $('devPromptViewerSwitch').className = 'switch' + (promptViewerOn ? ' on' : '');
  $('devPromptHistorySwitch').className = 'switch' + (promptHistoryOn ? ' on' : '');
  $('devRowPromptViewer').style.display = testMode ? '' : 'none';
  $('devRowPromptHistory').style.display = testMode ? '' : 'none';
  $('devRowPromptOverride').style.display = testMode ? '' : 'none';
  if ($('devRowRuntimeLogs')) $('devRowRuntimeLogs').style.display = testMode ? '' : 'none';
  if ($('devRowWsFiles')) $('devRowWsFiles').style.display = testMode ? '' : 'none';
  $('pmPrompt').style.display = (testMode && promptViewerOn) ? '' : 'none';
  $('pmPromptHist').style.display = (testMode && promptHistoryOn) ? '' : 'none';
}
function putDevPref(k, v) {
  try {
    const b = {}; b[k] = v;
    fetch(API + '/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(b) });
  } catch (e) { /* 忽略 */ }
}
$('aboutVersion').style.cursor = 'pointer';
$('aboutVersion').addEventListener('click', () => {
  if (testMode && devUnlocked) {
    if (typeof showToast === 'function') showToast('测试模式已开启');
    return;
  }
  const now = Date.now();
  if (now - devTapLast > 2000) devTapCount = 0;
  devTapLast = now;
  devTapCount += 1;
  const remain = 7 - devTapCount;
  if (remain > 0) {
    if (typeof showToast === 'function') showToast('再点击 ' + remain + ' 次开启测试模式');
  } else {
    devTapCount = 0;
    if (!testMode) { testMode = true; putDevPref('testMode', true); }
    applyTestModeUI();
    if (typeof showToast === 'function') showToast('已开启测试模式');
  }
});
$('devModeSwitch').addEventListener('click', () => {
  testMode = !testMode;
  putDevPref('testMode', testMode);
  if (!testMode) {           // 退出测试模式：子开关同时关闭、菜单入口消失
    promptViewerOn = false; promptHistoryOn = false;
    putDevPref('promptViewerOn', false); putDevPref('promptHistoryOn', false);
  }
  applyTestModeUI();
});
$('devPromptViewerSwitch').addEventListener('click', () => {
  promptViewerOn = !promptViewerOn;
  putDevPref('promptViewerOn', promptViewerOn);
  applyTestModeUI();
});
$('devPromptHistorySwitch').addEventListener('click', () => {
  promptHistoryOn = !promptHistoryOn;
  putDevPref('promptHistoryOn', promptHistoryOn);
  applyTestModeUI();
});
$('pmPrompt').addEventListener('click', () => openPromptPage('preview'));
$('pmPromptHist').addEventListener('click', () => openPromptPage('history'));

function segHtml(title, text, open) {
  return '<div class="pr-item' + (open ? ' open' : '') + '"><div class="pr-head"><b>' + escHtml(title) + '</b>' +
         '<span class="pr-sum">' + escHtml(String(text || '').replace(/\s+/g, ' ').trim().slice(0, 30)) +
         ((text || '').length > 30 ? '…' : '') + '</span></div>' +
         '<div class="pr-detail"><pre>' + escHtml(text || '') + '</pre></div></div>';
}
function collectActiveSkills(text) {
  const names = [];
  const re = /@\u200b([^\u200b]+)\u200b/g;
  let mm; while ((mm = re.exec(text || '')) !== null) { if (names.indexOf(mm[1]) < 0) names.push(mm[1]); }
  return names;
}
/** v1.1.26 #1：提示词查看器唯一渲染器。
 *  按 AI 真实收到的先后顺序输出「一份」完整清单：
 *  ① 常驻设定（全局指南→操作手册→智能体设定→用户设定→思考等级→本轮技能）
 *  ② 对话历史（逐条，标明用户/AI）
 *  ③ 本轮消息（用户真正输入的那条，永远在最后）
 *  外壳伪装轮（后端已标 shell=true）不再单独成段，因其内容已完整包含在 ① 中。 */
let toastTimer = null;
function showToast(msg) {
  const el = $('appToast');
  if (!el) return;
  el.textContent = String(msg || '');
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}
function haptic(ms) {
  try { if (window.AppBridge && AppBridge.vibrate) AppBridge.vibrate(ms || 10); } catch (e) {}
}
function copyTextSafe(txt, btn) {
  const s = String(txt || '');
  const done = () => {
    haptic(10);
    showToast('已复制到剪贴板');
    if (!btn) return;
    const old = btn.textContent;
    btn.textContent = '已复制';
    setTimeout(() => { btn.textContent = old; }, 1200);
  };
  if (window.AppBridge && AppBridge.copyText) {
    try { AppBridge.copyText(s); done(); return; } catch (e) {}
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(s).then(done).catch(() => done());
  } else {
    try {
      const ta = document.createElement('textarea');
      ta.value = s; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) {}
    done();
  }
}
function renderRuntimeLogs(host, levelFilter, kwFilter) {
  host.innerHTML = '<div class="tip">正在读取内核运行日志…</div>';
  const q = levelFilter && levelFilter !== 'ALL' ? ('?level=' + encodeURIComponent(levelFilter)) : '';
  fetch(API + '/logs' + q).then(r => r.json()).then(d => {
    const allItems = (d.items || []).slice().reverse();
    const kw = (kwFilter || '').trim().toLowerCase();
    const items = kw ? allItems.filter(it => JSON.stringify(it).toLowerCase().indexOf(kw) >= 0) : allItems;
    host.innerHTML = '';
    const searchIn = document.createElement('input');
    searchIn.placeholder = '按关键词或模块筛选日志（如 TOOL / LLM / CHAT）…';
    searchIn.value = kwFilter || '';
    searchIn.style.cssText = 'width:100%;box-sizing:border-box;padding:8px 12px;border:1px solid var(--line);border-radius:999px;background:var(--panel);color:var(--text);font-size:12.5px;margin-bottom:8px';
    searchIn.addEventListener('change', () => renderRuntimeLogs(host, levelFilter, searchIn.value));
    host.appendChild(searchIn);

    const bar = document.createElement('div');
    bar.className = 'pv-toolbar';
    ['ALL', 'INFO', 'WARN', 'ERROR'].forEach(lv => {
      const b = document.createElement('button');
      b.className = 'pv-btn' + ((levelFilter || 'ALL') === lv ? ' active' : '');
      b.textContent = lv === 'ALL' ? '全部 (' + allItems.length + ')' : lv;
      b.addEventListener('click', () => renderRuntimeLogs(host, lv, searchIn.value));
      bar.appendChild(b);
    });
    const clr = document.createElement('button');
    clr.className = 'pv-btn';
    clr.textContent = '清空';
    clr.addEventListener('click', () => {
      fetch(API + '/logs', { method: 'DELETE' }).then(() => renderRuntimeLogs(host, 'ALL', ''));
    });
    bar.appendChild(clr);
    host.appendChild(bar);
    if (!items.length) {
      const emp = document.createElement('div');
      emp.className = 'tip';
      emp.textContent = '暂无匹配的运行日志。';
      host.appendChild(emp);
      return;
    }
    items.forEach(it => {
      const lv = String(it.level || 'INFO');
      const hh = String(it.time || '').slice(11, 19) || '';
      const row = document.createElement('div');
      row.className = 'op-log-line lv-' + lv;
      row.innerHTML = '<div><span style="color:var(--sub)">[' + escHtml(hh) + ']</span> ' +
        '<b>[' + escHtml(lv) + '/' + escHtml(it.tag || 'CORE') + ']</b> ' +
        escHtml(it.message || '') + '</div>' +
        (it.meta ? '<div style="color:var(--sub);margin-top:3px;font-size:11px">' + escHtml(JSON.stringify(it.meta)) + '</div>' : '');
      host.appendChild(row);
    });
  }).catch(() => { host.innerHTML = '<div class="tip">读取运行日志失败</div>'; });
}
function renderPromptFlow(host, d) {
  const segs = d.segments || [];
  const msgs = (d.messages || []).filter(m => m && !m.shell);
  if (!segs.length && !msgs.length) { host.innerHTML = '<div class="tip">返回为空</div>'; return; }

  // 风格总览仪表盘
  const totalChars = d.totalChars || String(d.system || '').length || segs.reduce((a, s) => a + String(s.text || '').length, 0);
  const estTokens = d.estimatedTokens || Math.max(1, Math.ceil(totalChars / 2.2));
  const summary = document.createElement('div');
  summary.className = 'pv-summary';
  summary.innerHTML =
    '<div class="pv-stat"><span class="k">估算 Token</span><span class="v">~' + escHtml(String(estTokens)) + '</span></div>' +
    '<div class="pv-stat"><span class="k">系统字数 / 段数</span><span class="v">' + escHtml(String(totalChars)) + ' 字 · ' + segs.length + ' 段</span></div>' +
    '<div class="pv-stat"><span class="k">协议 / 内核</span><span class="v">' + escHtml(String(d.protocol || 'openai')) + (d.kernelVersion ? ' · ' + escHtml(String(d.kernelVersion).replace('2.0.0-', '')) : '') + '</span></div>';
  host.appendChild(summary);

  // 快捷工具栏（展开/收起/复制全文/运行日志）
  const tb = document.createElement('div');
  tb.className = 'pv-toolbar';
  const itemEls = [];
  const logWrap = document.createElement('div');
  logWrap.style.display = 'none';

  const btnExpand = document.createElement('button');
  btnExpand.className = 'pv-btn'; btnExpand.textContent = '全部展开';
  btnExpand.addEventListener('click', () => {
    itemEls.forEach(el => el.classList.add('open'));
  });
  const btnCollapse = document.createElement('button');
  btnCollapse.className = 'pv-btn'; btnCollapse.textContent = '全部收起';
  btnCollapse.addEventListener('click', () => {
    itemEls.forEach(el => el.classList.remove('open'));
  });
  const btnCopyAll = document.createElement('button');
  btnCopyAll.className = 'pv-btn'; btnCopyAll.textContent = '复制完整提示词';
  btnCopyAll.addEventListener('click', () => {
    const full = d.system || segs.map(s => '【' + s.title + '】\n' + (s.text || '')).join('\n\n');
    copyTextSafe(full, btnCopyAll);
  });
  const btnLogs = document.createElement('button');
  btnLogs.className = 'pv-btn'; btnLogs.textContent = '运行日志';
  btnLogs.addEventListener('click', () => {
    const showingLogs = logWrap.style.display !== 'none';
    if (showingLogs) {
      logWrap.style.display = 'none';
      itemEls.forEach(el => { el.style.display = ''; });
      btnLogs.classList.remove('active');
    } else {
      itemEls.forEach(el => { el.style.display = 'none'; });
      logWrap.style.display = '';
      btnLogs.classList.add('active');
      renderRuntimeLogs(logWrap, 'ALL');
    }
  });
  tb.appendChild(btnExpand);
  tb.appendChild(btnCollapse);
  tb.appendChild(btnCopyAll);
  tb.appendChild(btnLogs);
  host.appendChild(tb);
  host.appendChild(logWrap);

  function add(label, text, open, badge, metaTxt) {
    const el = document.createElement('div');
    el.className = 'pr-item' + (open ? ' open' : '');
    const head = document.createElement('div');
    head.className = 'pr-head';
    head.innerHTML = '<span>' + (badge ? '<span class="pv-badge">' + escHtml(badge) + '</span>' : '') +
      '<b>' + escHtml(label) + '</b></span>' +
      (metaTxt ? '<span class="pv-meta">' + escHtml(metaTxt) + '</span>' : '');
    const cp = document.createElement('button');
    cp.className = 'pv-copy';
    cp.textContent = '复制';
    cp.addEventListener('click', ev => { ev.stopPropagation(); copyTextSafe(text, cp); });
    head.appendChild(cp);
    const detail = document.createElement('div');
    detail.className = 'pr-detail';
    detail.innerHTML = '<pre>' + escHtml(text || '') + '</pre>';
    head.addEventListener('click', () => el.classList.toggle('open'));
    el.appendChild(head);
    el.appendChild(detail);
    itemEls.push(el);
    host.appendChild(el);
  }

  let n = 0;
  segs.forEach(sg => {
    const len = String(sg.text || '').length;
    const tk = sg.estimatedTokens || Math.max(1, Math.ceil(len / 2.2));
    const badge = sg.priority ? ('P' + sg.priority) : '';
    add('第' + (++n) + '部分 · ' + sg.title, sg.text, false, badge, len + '字/~' + tk + 't');
  });
  if (msgs.length) {
    const merged = msgs.map(m => {
      const role = /^(user|human|google-user)$/.test(String(m.role || '')) ? '用户' : 'AI';
      return '【' + role + '】' + String(m.content || '');
    }).join('\n\n');
    add('第' + (++n) + '部分 · 对话上下文（共 ' + msgs.length + ' 条，含本轮消息）', merged, false, 'CTX', msgs.length + '条');
  }
}
function estimateTokensSmart(str) {
  const s = String(str || '');
  if (!s.length) return 0;
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x4E00 && c <= 0x9FFF) sum += 0.67;
    else if (c > 0x7F) sum += 0.75;
    else sum += 0.27;
  }
  return Math.max(1, Math.ceil(sum));
}

function renderRealPayloadCards(container, snap, isHistory) {
  container.innerHTML = '';
  if (!snap) {
    container.innerHTML = '<div class="card"><div class="tip">本次启动后还没有发送过对话。先向 AI 发一条消息，这里就会原样展示模型收到的全部真实内容。</div></div>';
    return;
  }
  const msgs = snap.messages || [];
  const tools = snap.tools || [];
  const rawJson = JSON.stringify({ model: snap.model || '', messages: msgs, tools: tools }, null, 2);
  const dt = new Date(snap.ts || Date.now());
  const tsStr = ('0' + dt.getHours()).slice(-2) + ':' + ('0' + dt.getMinutes()).slice(-2) + ':' + ('0' + dt.getSeconds()).slice(-2);
  const msgEstTotal = msgs.reduce((acc, m) => acc + estimateTokensSmart(typeof (m && m.content) === 'string' ? m.content : JSON.stringify(m ? m.content : '')), 0)
    + (tools.length ? estimateTokensSmart(JSON.stringify(tools)) : 0);
  const exactIn = Number(snap.promptTokens || 0);
  const exactOut = Number(snap.completionTokens || 0);
  const exactTotal = Number(snap.totalTokens || 0) || (exactIn + exactOut);
  const hasExact = isHistory && (exactIn > 0 || exactOut > 0 || exactTotal > 0);

  const bar = document.createElement('div');
  bar.className = 'pv-toolbar';
  const bCopy = document.createElement('button');
  bCopy.className = 'pv-btn active';
  bCopy.textContent = '复制完整 JSON';
  bCopy.addEventListener('click', () => copyTextSafe(rawJson, bCopy));
  bar.appendChild(bCopy);
  container.appendChild(bar);

  const sum = document.createElement('div');
  sum.className = 'pv-summary';
  const tokLabel = isHistory ? (hasExact ? '精确 Tokens' : '历史 Tokens') : '预估 Tokens';
  const tokVal = hasExact
    ? ('入 ' + exactIn + ' · 出 ' + exactOut + ' · 共 ' + exactTotal)
    : ('~' + (snap.estimatedTokens || msgEstTotal) + ' tokens');
  sum.innerHTML = '<div class="pv-stat"><span class="k">实际模型</span><span class="v">' + escHtml(snap.model || snap.channel || '-') + '</span></div>'
    + '<div class="pv-stat"><span class="k">消息 / 工具</span><span class="v">' + msgs.length + ' 条 / ' + tools.length + ' 工具</span></div>'
    + '<div class="pv-stat"><span class="k">' + tokLabel + '</span><span class="v">' + escHtml(tokVal) + '</span></div>';
  container.appendChild(sum);

  msgs.forEach((m, i) => {
    const card = document.createElement('div');
    card.className = 'pr-item open';
    const role = (m && m.role) ? String(m.role) : 'unknown';
    const txt = (m && typeof m.content === 'string') ? m.content : JSON.stringify(m ? m.content : '', null, 2);
    const mTok = estimateTokensSmart(txt);
    card.innerHTML = '<div class="pr-head"><span><span class="pv-badge">' + escHtml(role.toUpperCase()) + '</span>第 ' + (i + 1) + ' 条</span><span class="pv-meta">~' + mTok + ' tokens</span></div>'
      + '<div class="pr-detail"><pre>' + escHtml(txt) + '</pre></div>';
    card.querySelector('.pr-head').addEventListener('click', () => card.classList.toggle('open'));
    container.appendChild(card);
  });

  if (tools.length) {
    const tCard = document.createElement('div');
    tCard.className = 'pr-item';
    const tJson = JSON.stringify(tools, null, 2);
    const tTok = estimateTokensSmart(tJson);
    tCard.innerHTML = '<div class="pr-head"><span><span class="pv-badge">TOOLS</span>附带工具定义（' + tools.length + ' 个，点击展开）</span><span class="pv-meta">~' + tTok + ' tokens</span></div>'
      + '<div class="pr-detail"><pre>' + escHtml(tJson) + '</pre></div>';
    tCard.querySelector('.pr-head').addEventListener('click', () => tCard.classList.toggle('open'));
    container.appendChild(tCard);
  }
}

function openPromptPage(mode) {
  closePlusMenu();
  slideOpen($('promptPage'));
  $('promptTitle').textContent = mode === 'history' ? '提示词历史' : '提示词预览';
  $('promptClearBtn').style.display = mode === 'history' ? '' : 'none';
  const body = $('promptBody');
  if (mode === 'preview') {
    body.innerHTML = '<div class="tip">正在读取提示词内容…</div>';
    const runVirtualPreview = () => {
      const vtext = inputEl ? inputEl.value : '';
      fetch(API + '/prompt_preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: currentId || '', sessionId: currentSessionId || '',
          channelId: selectedChannelId || '', model: selectedModel || '',
          prompt: vtext, skills: collectActiveSkills(vtext) })
      }).then(r => r.json())
        .then(pv => renderRealPayloadCards(body, pv, false))
        .catch(() => renderRealPayloadCards(body, null, false));
    };
    runVirtualPreview();
    return;
  }
  body.innerHTML = '<div class="tip">加载中…</div>';
  fetch(API + '/prompt_log').then(r => r.json()).then(d => {
    const items = (d.items || []).slice().reverse();
    if (!items.length) {
      body.innerHTML = '<div class="tip">暂无历史留档。请先在 设置→关于→测试模式 中开启「提示词历史」。</div>';
      return;
    }
    body.innerHTML = '';
    items.forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = 'pr-item';
      const t = new Date(it.ts || 0);
      const hh = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2);
      const pT = Number(it.promptTokens || 0), cT = Number(it.completionTokens || 0), totT = Number(it.totalTokens || 0);
      const tokBadge = (pT > 0 || cT > 0)
        ? ('入 ' + pT + ' / 出 ' + cT + ' tokens')
        : ((totT > 0 ? totT : (it.estimatedTokens || 0)) + ' tokens');
      const head = document.createElement('div');
      head.className = 'pr-head';
      head.innerHTML = '<span>第 ' + (items.length - idx) + ' 轮 · ' + hh + ' · ' + escHtml(it.model || it.channel || '') + '</span>'
        + '<span class="pr-sum">' + escHtml(tokBadge) + '</span>';
      const detail = document.createElement('div');
      detail.className = 'pr-detail';
      let rendered = false;
      head.addEventListener('click', () => {
        const openNow = row.classList.toggle('open');
        if (openNow && !rendered) {
          rendered = true;
          renderRealPayloadCards(detail, it, true);
        }
      });
      row.appendChild(head);
      row.appendChild(detail);
      body.appendChild(row);
    });
  }).catch(() => { body.innerHTML = '<div class="tip">加载失败</div>'; });
}
function closePromptPage() { slideClose($('promptPage')); }
$('promptBackBtn').addEventListener('click', closePromptPage);
$('promptClearBtn').addEventListener('click', async () => {
  if (!(await askConfirm('确定清空全部提示词留档吗？', '清空', '取消'))) return;
  fetch(API + '/prompt_log', { method: 'DELETE' }).then(() => openPromptPage('history'));
});
// ---------- v1.1.24 #1 结束 ----------
// 需求⑥：模型浮层
$('mpSearch').addEventListener('input', renderModelPicker);
$('mpAllBtn').addEventListener('click', () => {
  const q = $('mpSearch').value.trim().toLowerCase();
  pickerModels.filter(m => !q || m.toLowerCase().indexOf(q) >= 0).forEach(m => {
    if (pickerSelected.indexOf(m) < 0) pickerSelected.push(m);
  });
  renderModelPicker();
});
$('mpResetBtn').addEventListener('click', () => {
  const q = $('mpSearch').value.trim().toLowerCase();
  if (q) {
    pickerSelected = pickerSelected.filter(m => m.toLowerCase().indexOf(q) < 0);
  } else pickerSelected = [];
  renderModelPicker();
});
$('mpOkBtn').addEventListener('click', () => closeModelPicker(true));
if ($('mpCancelBtn')) $('mpCancelBtn').addEventListener('click', () => closeModelPicker(false));
// 需求⑫1：提供商变更自动填默认
if ($('chProviderBtn')) $('chProviderBtn').addEventListener('click', ev => { ev.stopPropagation(); openProviderModal(); });
if ($('provCancelBtn')) $('provCancelBtn').addEventListener('click', () => { if ($('providerModal')) $('providerModal').style.display = 'none'; });
if ($('providerModal')) {
  $('providerModal').addEventListener('touchstart', ev => { ev.stopPropagation(); }, { passive: true });
  $('providerModal').addEventListener('touchmove', ev => { ev.stopPropagation(); }, { passive: true });
  $('providerModal').addEventListener('click', ev => { if (ev.target === $('providerModal')) $('providerModal').style.display = 'none'; });
}
$('chKeyEye').addEventListener('click', toggleKeyVisible);
bindKeyboardGuard();
bindOptionSwitches();

checkHealth();
loadSettings();
loadChannels();
loadLastChannel();
loadPrefs();
loadAgents();
loadProviders();
loadTools();
// v1.1.24 #2：启动预载技能列表，避免首次 @/加号 弹出时显示「暂无技能」
loadSkills();
loadPlugins();
