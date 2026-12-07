// popup.js —— 书签 AI 命名（极简·纯手动·无后台自动写）
const $ = id => document.getElementById(id);

let cfg = Object.assign({}, DEFAULT_CFG);
let tags = [];
let tab = { url: '', title: '' };

const setStatus = (m, k) => setMsg($('status'), m, k);
const openOptions = () => chrome.runtime.openOptionsPage();

function refreshPreview() {
  $('preview').textContent = buildTitle($('prefix').value, $('name').value.trim() || '未命名', $('kw').value.trim());
}

async function loadFolders() {
  const out = [{ id: '1', label: '书签栏' }];
  const walk = (nodes, depth) => {
    for (const n of nodes) if (n && !n.url) { out.push({ id: n.id, label: '　'.repeat(depth) + (n.title || '未命名') }); walk(n.children || [], depth + 1); }
  };
  try { const [bar] = await chrome.bookmarks.getSubTree('1'); walk(bar.children || [], 1); } catch (e) {}
  return out;
}

async function getActiveTab() {
  try { const l = await chrome.tabs.query({ active: true, currentWindow: true }); return l && l[0] || {}; }
  catch (e) { return {}; }
}

async function callAI() {
  if (!cfg.apiKey) { setStatus('先填写 API Key（右下「设置」）', 'warn'); openOptions(); return; }
  const btn = $('ai'), was = btn.textContent;
  busy(btn, 'AI 命名中…'); setStatus('');
  try {
    const r = await aiName(tab.url, tab.title, tags, cfg);
    if (tags.includes(r.prefix)) $('prefix').value = r.prefix;
    $('name').value = r.name; $('kw').value = r.kw;
    $('write').disabled = false;
    refreshPreview();
    setStatus('AI 已填好，可修改后写入', 'ok');
  } catch (e) {
    setStatus('命名失败：' + ((e && e.message) || e), 'warn');
  } finally {
    idle(btn, was);
  }
}

async function writeBookmark() {
  if (!/^https?:/i.test(tab.url)) { setStatus('只有普通网页可以收藏', 'warn'); return; }
  const prefix = $('prefix').value, name = $('name').value.trim() || '未命名', kw = $('kw').value.trim();
  const fullTitle = buildTitle(prefix, name, kw);
  const btn = $('write'), was = btn.textContent;
  busy(btn, '写入中…'); setStatus('');
  try {
    const folderId = $('folder').value || '1';
    const found = await chrome.bookmarks.search({ url: tab.url });
    if (found.length) {
      const bm = found[0];
      await chrome.bookmarks.update(bm.id, { title: fullTitle });
      if (bm.parentId !== folderId) await chrome.bookmarks.move(bm.id, { parentId: folderId });
    } else {
      await chrome.bookmarks.create({ parentId: folderId, url: tab.url, title: fullTitle });
    }
    const rec = await chrome.storage.local.get('records');
    const map = rec.records || {};
    map[tab.url] = { prefix, name, kw, title: fullTitle, folder: folderId, ts: Date.now() };
    await chrome.storage.local.set({ records: map, lastFolder: folderId });
    idle(btn, '更新书签');   // 成功后保持“更新书签”，不再被还原
    setStatus('已' + (found.length ? '更新' : '写入') + '：' + fullTitle, 'ok');
  } catch (e) {
    idle(btn, was);
    setStatus('写入失败：' + ((e && e.message) || e), 'warn');
  }
}

(async function init() {
  ({ cfg, tags } = await loadCfgAndTags());
  fillSelect($('prefix'), tags.map(t => ({ value: t, label: t })));
  tab = await getActiveTab();
  $('pageTitle').textContent = tab.title || '（无标题）';
  $('pageUrl').textContent = tab.url || '';

  const folders = await loadFolders();
  const s = await chrome.storage.local.get('lastFolder');
  fillSelect($('folder'), folders.map(f => ({ value: f.id, label: f.label })), s.lastFolder);

  if (!/^https?:/i.test(tab.url)) {
    $('ai').disabled = true; $('write').disabled = true;
    $('name').value = ''; $('kw').value = ''; refreshPreview();
    setStatus('这个页面不能命名（只有普通网页可以）', 'warn');
    return;
  }
  $('write').disabled = false;
  $('name').value = cleanName(tab.title); $('kw').value = '';

  try {
    const found = await chrome.bookmarks.search({ url: tab.url });
    if (found.length) {
      const bm = found[0], pf = parseFormatted(bm.title);
      if (pf) { if (tags.includes(pf.prefix)) $('prefix').value = pf.prefix; $('name').value = pf.name; $('kw').value = pf.kw; }
      fillSelect($('folder'), folders.map(f => ({ value: f.id, label: f.label })), bm.parentId);
      $('write').textContent = '更新书签';
      setStatus('此页已收藏，可修改后更新', 'ok');
    }
  } catch (e) { /* 查询失败不影响手动命名 */ }
  refreshPreview();

  $('name').addEventListener('input', refreshPreview);
  $('kw').addEventListener('input', refreshPreview);
  $('prefix').addEventListener('change', refreshPreview);
  $('name').addEventListener('keydown', e => { if (e.key === 'Enter') writeBookmark(); });
  $('kw').addEventListener('keydown', e => { if (e.key === 'Enter') writeBookmark(); });
  $('ai').addEventListener('click', callAI);
  $('write').addEventListener('click', writeBookmark);
  $('opt').addEventListener('click', e => { e.preventDefault(); openOptions(); });
})();
