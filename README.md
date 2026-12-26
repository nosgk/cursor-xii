# Cursor XII — Cat Cursor for Windows 11

一个面向 **Windows 11** 平台、基于 **Tauri v2（Rust Win32 原生引擎 + TypeScript 3D 投影骨骼 Canvas 渲染引擎）** 净室 1:1 复刻的桌面鼠标宠物与骨骼精灵表应用。

- **在线试玩（GitHub Pages）**：https://nosgk.github.io/cursor-xii/
- **Windows 11 客户端下载（Releases）**：https://github.com/nosgk/cursor-xii/releases

---

## 核心特性

### 1. Windows 11 原生全局桌面宠物覆盖层
- **透明穿透多屏覆盖层**：原生 Win32 `WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE`，跨多显示器虚拟桌面渲染，不抢焦点、不拦截点击。
- **全局低级鼠标钩子（`WH_MOUSE_LL`）**：全桌面实时响应移动追随（慢走 `Walk` / 快跑 `Run`）、左键拍左爪、右键拍右爪、中键双爪起跳、按住拖拽伸展、滚轮团球翻滚、轻摇鼠标呼噜撒娇、猛摇鼠标眩晕仰摔、静置自动打盹 `Zzz`。
- **Windows 系统加载态联动（`GetCursorInfo`）**：检测到系统光标变为 `IDC_WAIT` / `IDC_APPSTARTING`（转圈忙碌）时，小猫自动端坐并在额头显示旋转加载圆点。
- **Windows Core Audio 音量联动**：监听系统主音量与静音变化（`IAudioEndpointVolume`），调节音量时宠物即时张嘴发声并弹出漫画气泡。
- **安全系统光标替换模式**：支持“伴随模式（保留系统箭头）”与“替换模式（隐藏系统指针 + 黑底白边精准点击圆点）”，在暂停、退出或异常崩溃时自动通过 `SystemParametersInfoW(SPI_SETCURSORS)` 恢复原版 Windows 光标。
- **系统托盘 & 全局快捷键**：Windows 11 托盘右键菜单一键切换角色/开关覆盖层/暂停/退出，支持全局 `Ctrl + Alt + P` 随时暂停与恢复，以及 `HKCU\...\Run` 开机自启。

### 2. 1:1 Play 游乐场 & Sprite Sheet 3D 骨骼检视器
- **7 种内置 3D 骨骼猫咪 + 精选「艾尔登法环·黑剑大狗狗（玛利喀斯）」+ 自定义 `.zip` 动物导入系统**：
  - 内置 7 种 3D SDF 骨骼猫咪与自定义毛色工坊（黑猫 / 橘猫 / 银渐层 / 俄蓝 / 奶油 / 摩卡 / 雪猫）。
  - **精选宠物「黑剑大狗狗 · 玛利喀斯」（`public/animals/maliketh-black-blade.zip`）**：基于艾尔登法环「黑剑」玛利喀斯风格使用 Banana 3 制作多视角透明精灵（3/4 正面站姿、背面视角、四足行走、命定之死黑红奔跑、黑剑挥斩、死亡卢恩爪击、乖巧端坐、蜷缩打盹、团球翻滚、独立黑剑掉落道具与专属狼嚎音效）。
- **开放自定义动物 `.zip` 接口**：
  - 支持直接拖拽 `.zip` 到窗口、点击顶部 `+` 按钮、在 `#desktop` 面板导入/导出/下载模板，或通过开放 JS 接口调用：
    - `await window.CursorXII.importAnimalZip(fileOrBytesOrUrl)`
    - `window.CursorXII.parseAnimalZip(uint8Array)`
    - `window.CursorXII.exportAnimalZip(id)` / `window.CursorXII.downloadTemplateZip()`
    - `window.CursorXII.listAnimals()` / `selectAnimal(id)` / `removeAnimal(id)`
  - 支持 `manifest.json` 完整配置与**零配置自动解析**（自动识别图片目录/文件名中的 8 方向与 16 动作、精灵表 `colsxrows` 切片、以及 `sounds/` 自定义音效），并支持 Windows 11 Tauri 控制中心与桌面覆盖层跨窗口持久同步。
- **Play 游乐场（`#play`）**：可拖拽物理毛线球（Verlet 拖尾毛线）、拟真桌面文件 `meow.txt`（支持拖拽、右键菜单、打开窗口、重命名、压缩 `.zip`、复制、别名、7 色标签、移至废纸篓与恢复）、左侧浮出式音量滑条、底部 11 项实时动态动作栏。
- **Sprite Sheet 检视器（`#sheet`）**：16 组完整 3D 骨骼动画片段、8 方向罗盘与刻度圆盘、逐帧播放/进度条、`0.25x / 0.5x / 1x` 倍速、`Show bones` 分色 3D 骨骼透视（琥珀脊柱 / 翠绿头耳 / 青蓝左肢 / 珊瑚粉右肢 / 薰衣草紫 12 节样条尾），以及下方 16 条完整可点击精灵带。

---

## 在 Windows 11 上运行与打包

### 前置依赖（Windows 11）
1. [Node.js 22+](https://nodejs.org/)
2. [Rust Toolchain (rustup)](https://rustup.rs/)（含 MSVC Build Tools）
3. Windows 11 已自带 Edge WebView2 Runtime（无需额外安装）

### 本地开发与调试
```bash
npm install

# 方式一：启动完整 Windows 11 原生 Tauri 应用（含全局桌面宠物覆盖层与托盘）
npm run tauri:dev

# 方式二：仅在浏览器中快速预览 Play / Sprite Sheet / Win11 控制面板
npm run dev
```

### 打包 Windows 11 安装包（`.exe` / `.msi`）
```bash
npm run tauri:build
```
生成的安装包位于：
- `src-tauri/target/release/bundle/nsis/`（NSIS 安装程序 `.exe`）
- `src-tauri/target/release/bundle/msi/`（Windows Installer `.msi`）

仓库同时内置 [`.github/workflows/build.yml`](.github/workflows/build.yml) 与 [`.github/workflows/next_version.py`](.github/workflows/next_version.py)，支持在 GitHub Actions 页面通过中文菜单手动触发构建（`预发布 / 正式发布`、`安装包 + 便携版 / 全套 NSIS+MSI / Debug`、`SemVer 自动递增`、SHA-256 校验与自动发布 Release）。

### 运行自动化测试
```bash
npm test
npm run build
```
