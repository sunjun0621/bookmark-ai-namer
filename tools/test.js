// tools/test.js —— 无头功能测试：桩件模拟 chrome API + DOM + fetch，真实加载 common.js/popup.js/options.js
// 用法：node tools/test.js
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, JSON.stringify(a) + ' vs ' + JSON.stringify(b));

// ── 极简 DOM ──
class El {
  constructor(id) { this.id = id; this.value = ''; this.textContent = ''; this._html = ''; this.className = ''; this.disabled = false; this.options = []; this._h = {}; }
  set innerHTML(v) { this._html = v; if (v === '') this.options = []; }
  get innerHTML() { return this._html; }
  addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); }
  appendChild(o) { this.options.push(o); }
  fire(t, ev) { (this._h[t] || []).forEach(f => f(ev || {})); }
}

function makeScenario(opts) {
  const els = {};
  const document = {
    getElementById: id => els[id] || (els[id] = new El(id)),
    createElement: () => ({ value: '', textContent: '', className: '' })
  };
  // 还原 HTML 里的按钮初始文案
  document.getElementById('write').textContent = '写入书签';
  document.getElementById('ai').textContent = '✦ AI 命名';

  // 书签数据
  const bar = { id: '1', title: '书签栏', children: [
    { id: '2', title: '工作｜学习', children: [] },
    { id: '3', title: '邮箱', children: [] }
  ] };
  const all = [];
  (function w(n) { all.push(n); (n.children || []).forEach(w); })(bar);
  function find(id) { return all.find(n => n.id === id); }
  const nodes = []; // 书签节点（含 url）
  for (const bm of (opts.bookmarks || [])) { nodes.push(bm); find(bm.parentId).children.push(bm); all.push(bm); }

  const store = Object.assign({}, opts.storage || {});
  const calls = { create: [], update: [], move: [] };

  const chrome = {
    storage: { local: {
      async get(k) { const o = {}; const ks = k == null ? Object.keys(store) : (Array.isArray(k) ? k : [k]); for (const key of ks) if (key in store) o[key] = store[key]; return o; },
      async set(o) { Object.assign(store, o); }
    } },
    bookmarks: {
      async getSubTree(id) { return [{ id: '1', title: '书签栏', children: bar.children }]; },
      async search(q) { return nodes.filter(n => n.url === q.url); },
      async create(bm) { const id = 'n' + (nodes.length + 100); const node = { id, ...bm, children: [] }; nodes.push(node); find(bm.parentId).children.push(node); all.push(node); calls.create.push({ id, ...bm }); return node; },
      async update(id, ch) { const n = find(id); Object.assign(n, ch); calls.update.push({ id, ...ch }); return n; },
      async move(id, dest) { const n = find(id); const oldP = n.parentId; const oi = find(oldP).children.indexOf(n); if (oi >= 0) find(oldP).children.splice(oi, 1); n.parentId = dest.parentId; find(dest.parentId).children.push(n); calls.move.push({ id, ...dest }); return n; }
    },
    tabs: { async query() { return [{ url: opts.url, title: opts.title }]; } },
    runtime: { openOptionsPage() {} }
  };

  // fetch 桩：按 opts.fetch 决定结果
  let fetchCalls = 0;
  const fetch = async () => {
    fetchCalls++;
    const f = opts.fetch || { ok: true, json: { choices: [{ message: { content: '{"prefix":"邮箱","name":"示例站","kw":"测试"}' } }] } };
    return { ok: f.ok !== false, status: f.status || 200, json: async () => f.json };
  };

  const ctx = vm.createContext({ chrome, document, fetch, console, setTimeout, clearTimeout, AbortController, Promise, JSON, Object, Array, String, Number, RegExp, Error, Math, BigInt });
  for (const f of ['common.js', 'popup.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });

  return { ctx, els, store, calls, find, nodes, getFetchCalls: () => fetchCalls, settle: () => new Promise(r => setTimeout(r, 30)) };
}

(async () => {
  console.log('\n[1] 纯逻辑：buildTitle / cleanName / parseFormatted');
  {
    const s = makeScenario({ url: 'https://a.com/', title: 'T' });
    const c = s.ctx;
    eq(c.buildTitle('邮箱', 'Outlook', '📧'), '【邮箱】Outlook｜📧', 'buildTitle 全形');
    eq(c.buildTitle('邮箱', 'Outlook', ''), '【邮箱】Outlook', 'buildTitle 无用途');
    eq(c.buildTitle('', 'X', 'y'), 'X', 'buildTitle 无标签→纯名');
    eq(c.parseFormatted('【邮箱】Outlook｜📧'), { prefix: '邮箱', name: 'Outlook', kw: '📧' }, 'parseFormatted 往返');
    eq(c.parseFormatted('普通标题'), null, 'parseFormatted 非格式→null');
    ok(c.cleanName('SocialBeta | 专注品牌营销').length <= 14, 'cleanName 截断 ≤14');
    eq(c.cleanName('QQ邮箱 - 登录'), 'QQ邮箱', 'cleanName 取分隔符前段');
  }

  console.log('\n[2] init：普通网页 → 预填名称 + 目录填充 + 写入可点');
  {
    const s = makeScenario({ url: 'https://newsite.example/x', title: '全新站点 - 官网' });
    await s.settle();
    eq(s.els['name'].value, '全新站点', '名称预填（剥掉“官网”）');
    ok(s.els['folder'].options.length >= 3, '目录下拉含书签栏+子文件夹', 'got ' + s.els['folder'].options.length);
    ok(s.els['write'].disabled === false, '写入按钮可点');
    ok(s.els['write'].textContent === '写入书签', '未收藏时按钮文案=写入书签', s.els['write'].textContent);
  }

  console.log('\n[3] init：该页已收藏【邮箱】… → 回填 + 选中目录 + 文案=更新');
  {
    const s = makeScenario({
      url: 'https://outlook.example/mail', title: 'Outlook',
      bookmarks: [{ id: '90', parentId: '3', url: 'https://outlook.example/mail', title: '【邮箱】Outlook｜网页邮箱' }]
    });
    await s.settle();
    eq(s.els['prefix'].value, '邮箱', '标签回填为邮箱');
    eq(s.els['name'].value, 'Outlook', '名称回填');
    eq(s.els['kw'].value, '网页邮箱', '用途回填');
    eq(s.els['folder'].value, '3', '目录选中其所在文件夹(邮箱)');
    eq(s.els['write'].textContent, '更新书签', '按钮文案=更新书签');
  }

  console.log('\n[4] writeBookmark：新页面 → 创建 + 写记录 + 记住目录');
  {
    const s = makeScenario({ url: 'https://brand-new.example/p', title: 'Brand New' });
    await s.settle();
    s.els['prefix'].value = 'AI'; s.els['name'].value = '品牌新站'; s.els['kw'].value = '营销'; s.els['folder'].value = '2';
    await s.ctx.writeBookmark();
    eq(s.calls.create.length, 1, '调用了 create');
    eq(s.calls.create[0].title, '【AI】品牌新站｜营销', '新书签标题正确');
    eq(s.calls.create[0].parentId, '2', '建到所选目录');
    ok(s.store.records && s.store.records['https://brand-new.example/p'], '记录已写入本地');
    eq(s.store.lastFolder, '2', '记住上次目录');
    eq(s.els['write'].textContent, '更新书签', '写入后按钮保持“更新书签”');
  }

  console.log('\n[5] writeBookmark：已存在同址 → 更新标题 + 移动目录（不新建）');
  {
    const s = makeScenario({
      url: 'https://outlook.example/mail', title: 'Outlook',
      bookmarks: [{ id: '90', parentId: '3', url: 'https://outlook.example/mail', title: '【邮箱】Outlook｜旧' }]
    });
    await s.settle();
    s.els['prefix'].value = '邮箱'; s.els['name'].value = 'Outlook'; s.els['kw'].value = '新用途'; s.els['folder'].value = '2';
    await s.ctx.writeBookmark();
    eq(s.calls.create.length, 0, '未新建');
    ok(s.calls.update.some(u => u.id === '90' && u.title === '【邮箱】Outlook｜新用途'), '更新了原书签标题');
    ok(s.calls.move.some(m => m.id === '90' && m.parentId === '2'), '移动到所选目录');
  }

  console.log('\n[6] callAI：成功 → 回填三字段');
  {
    const s = makeScenario({
      url: 'https://g.example/', title: 'Google',
      storage: { cfg: { base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'sk-test' }, tags: ['邮箱', 'AI', '工具'] },
      fetch: { ok: true, json: { choices: [{ message: { content: '{"prefix":"工具","name":"谷歌","kw":"搜索"}' } }] } }
    });
    await s.settle();
    await s.ctx.callAI();
    eq(s.els['prefix'].value, '工具', 'AI 回填标签');
    eq(s.els['name'].value, '谷歌', 'AI 回填名称');
    eq(s.els['kw'].value, '搜索', 'AI 回填用途');
    ok(/ok/.test(s.els['status'].className), '状态提示为成功', s.els['status'].className);
  }

  console.log('\n[7] callAI：接口 HTTP 500 → 报错不写脏数据');
  {
    const s = makeScenario({
      url: 'https://g.example/', title: 'Google',
      storage: { cfg: { base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'sk-test' }, tags: ['邮箱', 'AI'] },
      fetch: { ok: false, status: 500 }
    });
    await s.settle();
    await s.ctx.callAI();
    ok(/HTTP 500/.test(s.els['status'].textContent), '状态显示 HTTP 500', s.els['status'].textContent);
    eq(s.calls.create.length, 0, '未误写书签');
  }

  console.log('\n[8] aiName：AI 给了不存在的标签 → 回落首个标签');
  {
    const s = makeScenario({
      url: 'https://x/', title: 'T',
      storage: { cfg: { apiKey: 'sk', base: 'https://api.deepseek.com/v1', model: 'm' }, tags: ['邮箱', 'AI'] },
      fetch: { ok: true, json: { choices: [{ message: { content: '{"prefix":"不存在的标签","name":"某站","kw":"x"}' } }] } }
    });
    const r = await s.ctx.aiName('https://x/', 'T', ['邮箱', 'AI'], { apiKey: 'sk', base: 'https://api.deepseek.com/v1', model: 'm' });
    eq(r.prefix, '邮箱', '非法标签回落为池内首个');
  }

  console.log('\n通过 ' + pass + ' / 失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();
