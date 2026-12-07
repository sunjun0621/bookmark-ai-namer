// options.js —— 设置：AI 接口 / 标签池 / 连接测试
const $ = id => document.getElementById(id);

let tags = [];
let cfg = Object.assign({}, DEFAULT_CFG);

const setStatus = (m, k) => setMsg($('status'), m, k);
const setTestStatus = (m, k) => setMsg($('testStatus'), m, k);
const collectCfg = () => ({ base: $('base').value.trim(), model: $('model').value.trim(), apiKey: $('apiKey').value.trim() });

function renderChips() {
  const box = $('chips');
  box.innerHTML = '';
  for (const t of tags) {
    const c = document.createElement('span'); c.className = 'chip';
    c.appendChild(document.createTextNode(t));
    const x = document.createElement('b'); x.textContent = '×'; x.title = '删除';
    x.addEventListener('click', () => { tags = tags.filter(v => v !== t); renderChips(); });
    c.appendChild(x); box.appendChild(c);
  }
  $('tagCount').textContent = tags.length + ' 个';
}

async function load() {
  ({ cfg, tags } = await loadCfgAndTags());
  $('base').value = cfg.base; $('model').value = cfg.model; $('apiKey').value = cfg.apiKey;
  renderChips();
}

$('addTag').addEventListener('click', () => {
  const v = $('newTag').value.trim();
  if (!v) return;
  if (v.length > 14) { setStatus('标签名最多 14 字', 'warn'); return; }
  if (/[【】｜]/.test(v)) { setStatus('标签名不能含【】｜', 'warn'); return; }
  if (tags.includes(v)) { setStatus('已存在：' + v, 'warn'); return; }
  tags.push(v); $('newTag').value = ''; renderChips(); setStatus('');
});
$('newTag').addEventListener('keydown', e => { if (e.key === 'Enter') $('addTag').click(); });

$('save').addEventListener('click', async () => {
  tags = tags.filter(t => t && t.trim());
  cfg = collectCfg();
  await chrome.storage.local.set({ cfg, tags });
  setStatus('已保存', 'ok');
});

$('test').addEventListener('click', async () => {
  const c = collectCfg();
  if (!c.apiKey) { setTestStatus('请先填 API Key', 'warn'); return; }
  if (!/^https?:\/\//i.test(c.base)) { setTestStatus('接口地址要以 http(s):// 开头', 'warn'); return; }
  const btn = $('test'), was = btn.textContent;
  busy(btn, '测试中…'); setTestStatus('');
  try {
    const r = await aiName('https://example.com', '示例网页 - 测试页面', tags, c);
    setTestStatus('✔ 连接正常，示例命名：' + buildTitle(r.prefix, r.name, r.kw), 'ok');
  } catch (e) {
    setTestStatus('✘ 测试失败：' + ((e && e.message) || e), 'warn');
  } finally {
    idle(btn, was);
  }
});

// 改动接口字段时清掉上次测试结果，避免误以为仍有效
for (const id of ['base', 'model', 'apiKey']) $(id).addEventListener('input', () => setTestStatus(''));

load();
