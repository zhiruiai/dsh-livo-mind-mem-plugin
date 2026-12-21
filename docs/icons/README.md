# MindMem 图标

**[下载整套图标 · ZIP](https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/icons/MindMem-Icons.zip)**　·　[查看 SVG 图标集](sprite.svg)

解压后打开 `index.html` 即可离线切换尺寸和深浅色，点击任一图标即可下载 SVG 或复制代码。包内含透明 PNG、Windows ICO、macOS ICNS 和网站图标。ICNS 已核对文件结构和图像帧，尚未在 macOS 上实机验证。

<p align="center">
  <img src="../mindmem.svg" width="80" alt="标准标志">
  <img src="app-dark.svg" width="80" alt="石墨黑应用图标">
  <img src="app-light.svg" width="80" alt="浅灰应用图标">
</p>

[标准标志](../mindmem.svg)用于 README 和 DSH。图案把书签留在最前面一页的空白处，深浅主题下自动切换颜色。[小尺寸版](compact.svg)在 16 至 20 像素时合并一道折页，加大书签开口。[深色](app-dark.svg)和[浅色](app-light.svg)应用图标使用固定底色。

## 功能图标

![20 个功能的线框和实心图标对照](sprite.svg)

每组左侧是线框，右侧是实心。24 × 24 的画布使用 2 单位线宽。切换选中状态时保持尺寸和位置不变，同时提供文字或无障碍状态。

| 场景 | 图标名 |
| --- | --- |
| 记忆操作 | `memory` 记忆 · `capture` 写入 · `recall` 召回 · `edit` 更正 · `forget` 遗忘 |
| 对话来源 | `dialogue` 对话 · `quote` 引用 · `history` 历史 · `link` 关联 · `profile` 身份 |
| 存储组织 | `workspace` 工作区 · `layers` 分层 · `archive` 归档 · `tag` 标签 · `database` 本地库 |
| 数据管理 | `import` 导入 · `export` 导出 · `restore` 恢复 · `privacy` 隐私 · `settings` 设置 |

## 在网页中使用

将 [sprite.svg](sprite.svg) 放在站点同源的 `/icons/` 目录。线框图标的 ID 为 `mm-图标名`，实心图标追加 `-solid`。图标使用 `currentColor`，颜色跟随父元素。

```html
<button type="button" aria-label="召回记忆">
  <svg width="24" height="24" aria-hidden="true">
    <use href="/icons/sprite.svg#mm-recall" />
  </svg>
</button>

<svg width="24" height="24" role="img" aria-label="已归档">
  <use href="/icons/sprite.svg#mm-archive-solid" />
</svg>
```

浏览器可能限制从本地文件直接跨文件引用 SVG，开发预览请使用同源 HTTP 服务。图标展示的是功能含义，不代表宿主提供同名按钮。

本版图标采用 [MITNC-1.0（MIT + NO CLAUDE）](../../LICENSE)。分发时请保留随包的 `LICENSE`，衍生作品也须遵守第 2 条排除条款。

[返回首页](../../README.md) · [许可说明](../../README.md#许可证)
