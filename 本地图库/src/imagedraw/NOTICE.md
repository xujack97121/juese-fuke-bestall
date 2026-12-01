# Image Draw AI · Bestall 内嵌版

来源：[ctexthuang/imageDraw](https://github.com/ctexthuang/imageDraw)，固定版本 `c4181e20b679b3248ff5b4ae714598c4b005d8fd`。工作台界面、样式和项目标志来自 ctexthuang；本目录的嵌入适配按 GPL-3.0-only 提供，全文见 `LICENSE`。此许可不改变第三方图库素材的使用条件。

Bestall 修改了 `main.tsx`，使用宿主提供的图标、网络代理和本机 IndexedDB 适配层替换 Tauri 命令。保留文生图、参考图编辑、海报／二维码、参数选择和生成历史。导出方式为逐图下载，不包含原版独立应用的自动更新、文件夹迁移和批量压缩包导出。不会读取原版 SQLite 数据库。

开发：在 `本地图库` 安装锁定依赖，执行 `pnpm build`。入口 `assets/imagedraw/index.html`，宿主路由 `/ai-images`。授权供应商及其费用由使用者自行配置；没有内置 API Key。
