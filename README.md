# 书签 AI 命名

极简 Edge/Chrome 扩展：**手动**给网页用 AI 起名 `【标签】名称｜用途` 并写入书签。
核心原则：**只在用户点按钮时行动，后台绝不自动改书签标题**（这是上一代项目被 Edge 同步反复改坏的根因，务必不要破坏）。

## 文件结构
```
manifest.json   MV3；无 background/service worker；权限 bookmarks/storage/activeTab
common.js       共用逻辑：DEFAULT_TAGS/DEFAULT_CFG、loadCfgAndTags、buildTitle、cleanName、parseFormatted、aiName(带10s超时)、setMsg/fillSelect/busy/idle
common.css      popup 与 options 共用设计变量与基础样式（浅色/深色自适应、单一主色）
popup.html/.js  面板：AI 命名 → 确认 → 写入；预填名称、识别已收藏、目录选择、本地记录
options.html/.js设置：AI 接口/模型/Key、标签池增删、测试连接
tools/test.js   无头功能测试（见下）
icons/          16/32/48/128
```

## 本地加载（开发）
`edge://extensions` → 打开「开发人员模式」→「加载解压缩的扩展」→ 选本项目文件夹。
改完代码后点该扩展的 **↻ 重新加载** 生效（`edge://` 是特权页，无法脚本化点重载，需手点）。

## 改完自查（重点）
在项目文件夹里运行：
```
node tools/test.js
```
- 它用桩件模拟 `chrome.*` API、DOM 和 `fetch`，**真实加载 common.js + popup.js + options.js** 跑核心流程。
- 覆盖：buildTitle/cleanName/parseFormatted；init 预填与已收藏回填；写入新建 vs 更新+移动；本地记录；AI 成功/HTTP 错误/非法标签回落。
- 期望最后一行：`通过 32 / 失败 0`（全过退出码 0，有失败退出码 1）。
- 改了逻辑请同步增删断言；新增功能尽量在此加一条场景再上线。

### 加测试的套路
`tools/test.js` 里 `makeScenario(opts)` 造一个隔离环境：
```js
const s = makeScenario({
  url: 'https://x/', title: '页面标题',
  bookmarks: [{ id:'90', parentId:'3', url:'https://x/', title:'【邮箱】X｜旧' }], // 预置已收藏
  storage:   { cfg:{ apiKey:'sk', base:'https://api.deepseek.com/v1', model:'deepseek-chat' }, tags:['邮箱','AI'] },
  fetch:     { ok:true, json:{ choices:[{ message:{ content:'{"prefix":"AI","name":"某站","kw":"用途"}' } }] } } // AI 返回
});
await s.settle();                 // 等 init 跑完
await s.ctx.writeBookmark();      // 直接调 popup.js 里的函数
s.calls.create / s.calls.update / s.calls.move  // 断言对书签的副作用
s.store.records                   // 断言本地记录
s.els['name'].value               // 断言面板字段
```

## 版本号与发布
- 每次改动：同步更新 `manifest.json` 的 `version` 和 `options.html` 里 `<span class="ver">v…</span>` 两处。
- 出发布快照：把扩展文件（**不含 `tools/`**）复制到 `2-out\书签AI命名 vX.Y.Z\`，再压成同名 zip。`1-project\bookmark-ai-namer` 始终是带 `tools/` 的开发源。

## 注意
- 不要在 HTML 里给主操作按钮写死 `disabled` 初始态——按钮可用性一律由 JS 按页面状态控制（曾因此连踩两轮「点不动」）。
- 命名是手动的；如需批量/修复类功能，另开版本，别在 onCreated 等后台事件里自动写标题。

## v0.2 计划（暂缓，用一段时间后开工）
当前 **v0.1.12 已定并上线** https://github.com/sunjun0621/bookmark-ai-namer 。v0.2 等实际用一段时间、确认痛点后再做，初步范围：
1. **一键修复**：按本地 `records`（url→命名）把被同步/误改的书签批量改回；流程 预览 → 确认 → 执行 → 可中断（危险操作加二次确认）。
2. **预置记录**：首次从 `Bookmarks.bak` 把现有 44 标签命名灌进 `records`，让「修复」一上来就覆盖全部现有书签。
3. **标签下拉可搜索**：标签池条目多时，面板/设置里输入即过滤。
4. 可选：小尺寸（16/32）图标隐藏金色闪光，避免像杂点。

开工前先在 `tools/test.js` 补上「修复」相关用例，再改代码（保持回归全绿）。
