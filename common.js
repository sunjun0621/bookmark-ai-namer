// common.js —— popup 与 options 共用的常量与工具（无构建，两个页面各用 <script> 引入）
const DEFAULT_TAGS = ['邮箱','AI','游戏','私人','手游','影视','软件','工具','API','Android','工作','开发','导航','域名','DNS','壁纸','官方','学习','网盘','音乐','搜索','考试','求职','职称','论坛','服务器','硬件','路由','社交','社区','短剧','阅读','生活','其他','自建','辅助','影音','公文','写作','Switch','VPS','Cxr','Orz','orz'];
const DEFAULT_CFG = { base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '' };

// 读取配置与标签池；首次把默认标签落盘
async function loadCfgAndTags() {
  const s = await chrome.storage.local.get(['cfg', 'tags']);
  const cfg = Object.assign({}, DEFAULT_CFG, s.cfg || {});
  const tags = (Array.isArray(s.tags) && s.tags.length) ? s.tags.slice() : DEFAULT_TAGS.slice();
  if (!Array.isArray(s.tags) || !s.tags.length) await chrome.storage.local.set({ tags });
  return { cfg, tags };
}

function buildTitle(prefix, name, kw) {
  const n = (name || '').trim() || '未命名';
  const k = (kw || '').trim();
  if (!prefix) return n;
  return '【' + prefix + '】' + n + (k ? '｜' + k : '');
}

// 从网页标题剥出一个干净的“站点名”候选（去 emoji/括号、取分隔符前段、去尾部噪音、截 14）
function cleanName(raw) {
  let t = String(raw || '').trim();
  t = t.replace(/[\u2600-\u27BF\uFE0F\u2B00-\u2BFF]/g, '');
  t = t.replace(/[【】《》「」『』（）(){}［］\[\]"'’‘]/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  const parts = t.split(/[|｜\-–—_·•:：,，]/).map(x => x.trim()).filter(Boolean);
  if (parts.length) t = parts[0];
  t = t.replace(/(官方网站|官网|首页|最新版|免费在线观看|在线观看|下载)$/g, '').trim();
  if (t.length > 14) t = t.slice(0, 14);
  return t || '未命名';
}

// 解析已命名标题【tag】name｜kw → {prefix,name,kw}；不是该格式返回 null
function parseFormatted(title) {
  const m = /^【([^】]{1,14})】(.+)$/.exec(String(title || ''));
  if (!m) return null;
  const prefix = m[1].trim();
  let rest = m[2].trim();
  let kw = '';
  const k = /｜([^｜]+)$/.exec(rest);
  if (k) { kw = k[1].trim(); rest = rest.slice(0, rest.length - k[0].length).trim(); }
  return { prefix, name: rest, kw };
}

// 调 AI 命名（带超时），成功返回 {prefix,name,kw}，失败抛错
async function aiName(url, title, tags, cfg, timeoutMs) {
  if (!cfg.apiKey) throw new Error('未填写 API Key');
  const base = String(cfg.base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new Error('接口地址要以 http(s):// 开头');
  const body = {
    model: cfg.model, temperature: 0.2, response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: '你是浏览器书签命名器，只输出 JSON，无其他文字。' },
      { role: 'user', content: `网页标题：${title}\n网址：${url}\n\n从标签中选一个最合适的：${tags.join('、')}\n输出 JSON：{"prefix":"标签","name":"简洁站点名，≤14字，不含【】｜","kw":"用途关键词，≤8字，可空"}` }
    ]
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 10000);
  let r;
  try {
    r = await fetch(base + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
      body: JSON.stringify(body), signal: ctrl.signal
    });
  } catch (e) {
    throw new Error(e && e.name === 'AbortError' ? '请求超时（10s）' : ('请求失败：' + ((e && e.message) || e)));
  } finally { clearTimeout(timer); }
  if (!r.ok) throw new Error('接口返回 HTTP ' + r.status);
  const j = await r.json();
  const txt = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('模型没按格式返回 JSON');
  let o; try { o = JSON.parse(m[0]); } catch (e) { throw new Error('返回的 JSON 解析失败'); }
  const prefix = tags.includes(o.prefix) ? o.prefix : (tags[0] || '待整理');
  const name = String(o.name || title || '').replace(/[【】｜]/g, '').trim().slice(0, 14) || '未命名';
  const kw = String(o.kw || '').replace(/[【】｜\s]/g, '').slice(0, 8);
  return { prefix, name, kw };
}

// ── UI 小工具（popup / options 共用）──────────────────
function setMsg(el, msg, kind) { if (!el) return; el.textContent = msg || ''; el.className = 'status' + (kind ? ' ' + kind : ''); }

// items: [{value,label}]；selId 命中则选中
function fillSelect(el, items, selId) {
  el.innerHTML = '';
  for (const it of items) { const o = document.createElement('option'); o.value = it.value; o.textContent = it.label; el.appendChild(o); }
  if (selId && [...el.options].some(o => o.value === selId)) el.value = selId;
}

function busy(btn, text) { btn.disabled = true; btn.textContent = text; }
function idle(btn, text) { btn.disabled = false; if (text != null) btn.textContent = text; }
