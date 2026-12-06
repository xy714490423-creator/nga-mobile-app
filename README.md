# NGA 玩家社区手机客户端 (Expo React Native · Android)

基于 **React Native (Expo SDK 58)** 与 **TypeScript** 构建的 NGA 玩家社区手机端 App，直连 `https://bbs.nga.cn` 官方接口。

## 已实现功能

1. **账号登录与凭证管理 (`src/app/login.tsx`)**
   - **内置网页登录 (WebView)**：直接加载 NGA 官方通行证登录页，登录成功后自动拦截并保存 `ngaPassportUid` 与 `ngaPassportCid`。
   - **Cookie / UID+CID 导入**：支持粘贴浏览器 Cookie 或分别输入 UID/CID 并校验有效性。
2. **账号收藏夹 (`src/app/(tabs)/favorites.tsx`)**
   - 登录后同步个人收藏夹分组（`topic_favor_v2`）与收藏主题列表，支持下拉刷新、翻页、取消收藏及在看帖页一键收藏/取消收藏。
3. **历史浏览 (`src/app/(tabs)/history.tsx`)**
   - 自动记录本地浏览过的帖子、所在版面、访问时间及上次阅读页码，支持搜索筛选、单条删除、清空及续读上次页码。
4. **消息互动：`别人回复我的` 与 `我回复的` (`src/app/(tabs)/messages.tsx`)**
   - **别人回复我**：解析 `nuke.php?__lib=noti&__act=get_all`，展示回复、赞踩与私信提醒，支持未读标记并点击直达目标帖子与楼层。
   - **我回复的 / 我发布的**：查询 `thread.php?searchpost=1&authorid=<uid>` 与 `thread.php?authorid=<uid>`，支持查看回帖摘要与跳转原帖。
5. **基础论坛与帖子阅读 (`src/app/(tabs)/index.tsx`, `src/app/board/[fid].tsx`, `src/app/thread/[tid].tsx`, `src/app/compose.tsx`)**
   - 全站版块分类目录、常用版面置顶、版块搜索、TID 直达。
   - 版面帖子列表：子版面导航、最新回复/最新发布/只看精华筛选、版内关键词搜索、下拉刷新与加载更多。
   - 帖子详情阅读器：完整 BBCode 解析（引用、折叠块、删除线、颜色字号、NGA 官方 AC娘/NG娘/潘斯特等表情图、附件图片全屏预览、只看楼主、跳页器、楼层赞踩、贴条评论、引用回复与发新帖）。
   - 经典 NGA 羊皮纸浅色主题与夜间模式切换。

## 在 Android 手机上运行

1. 在 Android 手机上安装 **Expo Go**。
2. 在电脑项目根目录运行：
   ```bash
   npm install
   npm start
   ```
   （如果手机与电脑不在同一局域网，可运行 `npx expo start --tunnel`）
3. 打开手机端 **Expo Go** 扫描终端二维码即可在真机体验。

## 本地检查与测试

```bash
npm test
npx tsc --noEmit
```

## 云端打包 Android APK（EAS Build）

无需在本机安装 Android Studio 或 JDK，直接通过 Expo 云端编译生成 `.apk`：

```bash
npx eas-cli login
npm run build:apk
```

构建完成后在终端输出的链接下载 `.apk` 安装包即可。
