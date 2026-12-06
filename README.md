<p align="center">
  <img src="assets/images/icon.png" width="128" height="128" alt="NGA 玩家社区客户端图标" style="border-radius: 28px;" />
</p>

<h1 align="center">NGA 玩家社区 · Liquid Glass 客户端</h1>

<p align="center">
  一款<strong>零广告、支持每日静默自动签到、可自由更换猫娘/相册壁纸并实时调节真高斯模糊液态玻璃透明度</strong>，且集成了帖子列表看图、子版面自由筛选、完整站内私信、手势左右滑翻页与循环切页的高颜值纯净版 NGA 客户端。
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo" alt="Expo SDK 58" />
  <img src="https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react" alt="React Native 0.88" />
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Version-v1.1.3-AC3326" alt="v1.1.3" />
</p>

---

## 核心亮点

- **纯净零广告**：无开屏摇一摇、无信息流广告、无推广杂项，启动即进论坛。
- **真·硬件高斯模糊 & 液态玻璃主题**：
  - 底部悬浮导航栏采用 Android 硬件级高斯模糊（`expo-blur` `dimezisBlurView`），切换带弹性滑块动效。
  - 内置 4 套主题立绘壁纸 + 4 套护眼纯色底图 + **相册自定义壁纸**，支持 **25%～100% 实时拖动调节卡片通透度**（主题面板默认折叠防误触）。
  - 版面图标与标题融合磨砂卡片，并针对国产安卓系统自定义字体（MIUI / HyperOS / ColorOS 等）做全局防尾字裁剪加固。
- **打开即自动签到**：支持启动与跨天切回前台自动静默签到（带独立开关），并实时展示连续/累计签到天数与铜币/N币资产。
- **官方同款实用功能**：
  - **帖子列表进帖前看图**：并行拉取预览附件，支持 1～3 张轻缩略图圆角网格（超过 3 张显示 `+N` 角标），优先加载 ~10KB 轻图省流量且不卡顿。
  - **子版面自由筛选**：支持按版面单独勾选/隐藏子版面，本地持久化记忆习惯，并自动补页防止筛选后列表过短。
  - **完整站内私信**：支持私信列表、发起新私信、对话流阅读与直接回复，消息 Tab 带微信红点未读角标。
- **丝滑手势与防误触体验**：
  - 帖子详情页支持左右滑动翻页 + 悬浮圆泡跳页器；`回复与私信` 与 `我的收藏夹` 支持**首尾无缝循环左右滑动切换**（带方向预览浮标与边缘返回安全区）。
  - 主页/历史页搜索按系统返回键逐级回退，不会直接最小化退出 App。
- **三层防截断全楼阅读引擎**：`app_api.php` → `read.php?__output=11` → `read.php` HTML 三层兜底解析；支持完整 BBCode（引用、折叠块、表格、官方表情、贴条评论）、老旧失效图床自动迁移修复，以及相册选图直传发帖/回帖。

## 下载安装

前往右侧 **[Releases](../../releases)** 页面下载最新签名安装包（如 `nga-mobile-app-v1.1.3.apk`）即可直接安装使用。

## 本地开发与校验

```bash
# 安装依赖
npm install

# 启动 Expo 开发服务
npm start

# TypeScript 类型检查 & 单元测试（28 项核心解析/手势/存储测试）
npx tsc --noEmit
npm test
```

## 云端编译 Android APK（EAS Build）

无需本地安装 Android Studio / JDK，直接使用 Expo EAS 云端构建：

```bash
npx eas-cli login
npm run build:apk
```

## 目录结构

```text
src/
├── app/
│   ├── (tabs)/        # 论坛首页、收藏夹、历史浏览、回复与私信、账号与设置
│   ├── board/[fid]    # 版面帖子列表、子版面筛选、版内搜索
│   ├── thread/[tid]   # 帖子详情、手势翻页、楼层互动
│   ├── pm/[mid]       # 站内私信对话详情与回复
│   ├── compose.tsx    # 发新帖 / 引用回复 / 相册传图
│   └── login.tsx      # WebView 登录与 Cookie/UID+CID 导入
├── components/        # 液态玻璃容器、帖子卡片与预览图、BBCode 渲染器、跳页器等
├── constants/         # 主题配色引擎、版块目录、表情映射、安卓字体防裁配置
├── context/           # 全局状态、登录态、自动签到、主题壁纸与未读数同步
└── services/          # NGA 接口封装、GB18030 解码、三层拉楼解析、二进制传图、本地存储
tests/                 # 解析器、手势与存储单元测试
```

## 免责声明

本项目为基于公开网页/接口实现的第三方 NGA 玩家社区学习与个人使用客户端，与 NGA 官方无隶属关系。请遵守社区规范合理使用。
