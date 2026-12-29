import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { encodeGb18030 } from '../src/services/gb18030';

import {
  buildNgaPalette,
  clampAppBrightness,
  clampCardOpacity,
  clampFontScale,
  getCardShadow,
  getFontScaleLabel,
} from '../src/constants/ngaTheme';
import { resolveNgaSmileUrl } from '../src/constants/smiles';
import {
  bbCodeToPlainPreview,
  extractImagesFromBbNodes,
  normalizeBbColor,
  parseBbCode,
  parseNgaInternalLink,
  type BbNode,
} from '../src/services/bbcodeParser';
import {
  buildMultipartUploadBody,
  computeBoardThreadHotScore,
  computeHasMorePages,
  extractApiError,
  extractAppApiThreadThumbnails,
  extractPreviewThumbnailsFromDetail,
  isNoSearchMatchMessage,
  parseAppApiThreadDetailPayload,
  parseBoardHotThreadsPayload,
  parseCheckInStatPayload,
  parseFavoriteBoardsPayload,
  parseFavorFoldersPayload,
  parseMissionClaimPayload,
  parseNotificationsPayload,
  parsePmDetailPayload,
  parsePmListPayload,
  parseReadHtmlThreadDetail,
  parseSearchBoardsPayload,
  parseThreadDetailPayload,
  parseThreadListPayload,
  parseToppedTopicIds,
  parseUploadAttachmentResponse,
  rankBoardHotThreads,
  summarizeCheckInRewards,
} from '../src/services/ngaApi';
import {
  clearAllNgaDialogs,
  inferDialogTone,
  ngaAlert,
  popCurrentNgaDialog,
  subscribeNgaDialog,
} from '../src/services/ngaDialog';
import {
  buildNgaRouteFromShare,
  computeDialedPage,
  decodeNgaBuffer,
  evaluateVerticalPull,
  formatNgaTime,
  formatThreadRowTime,
  getAnonyName,
  isThreadScrollAtBottom,
  NGA_DEFAULT_BOARD_ICON_URL,
  normalizeObjectList,
  parseCookieString,
  parseNgaJson,
  parseNgaShareLink,
  parseTitleFont,
  resolveBoardIconCandidates,
  resolveCyclicSwipeIndex,
  resolveImageCandidates,
  resolveImageUrl,
  resolveSwipePageTarget,
  sanitizeNgaJsonText,
} from '../src/services/ngaJson';
import {
  buildAcceleratedUrl,
  compareSemver,
  isNewerRelease,
  isPrivateOrLocalHostname,
  isValidApkFileName,
  isValidHttpsUrl,
  isValidOfficialReleaseUrl,
  isValidSha256,
  normalizeMirrorPrefix,
  parseGitHubReleasePayload,
  parseManifestPayload,
  pickNewestManifestCandidate,
} from '../src/services/updater';
import { applyBoardOrder, createNgaStorage, getBjtDayKey, type KeyValueStorage } from '../src/services/storageCore';

function createMemoryAdapter(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    async getItem(k) {
      return map.get(k) ?? null;
    },
    async setItem(k, v) {
      map.set(k, v);
    },
    async removeItem(k) {
      map.delete(k);
    },
  };
}

test('sanitizeNgaJsonText handles script prefix, raw tabs, unquoted numeric keys, and preserves time strings', () => {
  const raw = `window.script_muti_get_var_store={data:{0:[{1:100,2:"用户A",5:"标题\t含制表符",9:"10:00"}]},encode:"utf8"};`;
  const cleaned = sanitizeNgaJsonText(raw);
  const parsed = JSON.parse(cleaned) as {
    data: { '0': Array<{ '1': number; '2': string; '5': string; '9': string }> };
    encode: string;
  };
  assert.equal(parsed.data['0'][0]['1'], 100);
  assert.equal(parsed.data['0'][0]['5'], '标题\t含制表符');
  assert.equal(parsed.data['0'][0]['9'], '10:00');
  assert.equal(parsed.encode, 'utf8');
});

test('decodeNgaBuffer decodes GB18030 post.php response without mojibake', () => {
  const text = 'window.script_muti_get_var_store={"error":{"0":"2048:你没有登录"},"encode":"gbk"};';
  const buf = encodeGb18030(text);
  const ab = new Uint8Array(buf).buffer;
  const decoded = decodeNgaBuffer(ab, 'text/javascript; charset=GBK');
  const parsed = parseNgaJson<{ error: { '0': string } }>(decoded);
  assert.equal(parsed.error['0'], '2048:你没有登录');
});

test('getAnonyName matches official NGA anonymous mapping', () => {
  const res = getAnonyName('#anony_8905635a3dc3a79511fc6217423df746');
  assert.equal(res.isAnonymous, true);
  assert.equal(res.displayName, '壬柯顾己蓝应 (匿名)');
});

test('resolveImageUrl resolves relative NGA attachments and upgrades HTTP to HTTPS', () => {
  assert.equal(
    resolveImageUrl('./mon_202612/04/7Q56-kw8iK1dT3cSt5-80.jpg'),
    'https://img.nga.cn/attachments/mon_202612/04/7Q56-kw8iK1dT3cSt5-80.jpg'
  );
  assert.equal(
    resolveImageUrl('http://img4.nga.cn/ngabbs/post/smile/ac18.png'),
    'https://img4.nga.cn/ngabbs/post/smile/ac18.png'
  );
});

test('parseCookieString extracts ngaPassportUid, ngaPassportCid, and extra cookies', () => {
  const res = parseCookieString('Cookie: guestJs=123; ngaPassportUid=61363705; ngaPassportCid=abcDEF123; other=foo');
  if (!res) assert.fail('Expected cookie to parse');
  assert.equal(res.uid, '61363705');
  assert.equal(res.cid, 'abcDEF123');
  assert.equal(res.extraCookie, 'guestJs=123; other=foo');
  assert.equal(parseCookieString('ngaPassportUid=123'), null);
});

test('resolveNgaSmileUrl resolves official NGA smile packs', () => {
  assert.equal(resolveNgaSmileUrl('ac:喷')?.url, 'https://img4.nga.cn/ngabbs/post/smile/ac18.png');
  assert.equal(resolveNgaSmileUrl('a2:goodjob')?.url, 'https://img4.nga.cn/ngabbs/post/smile/a2_02.png');
  assert.equal(resolveNgaSmileUrl('ng:吃瓜')?.url, 'https://img4.nga.cn/ngabbs/post/smile/ng_17.png');
  assert.equal(resolveNgaSmileUrl('1')?.url, 'https://img4.nga.cn/ngabbs/post/smile/smile.gif');
});

test('parseBbCode handles reply headers, quotes, collapse, smiles, images, and unclosed tags safely', () => {
  const sample =
    '[b]Reply to [pid=889865809,48037370,1]Reply[/pid] Post by [uid=39346790]饶舌阿柱[/uid] (2026-12-04 14:01)[/b]<br/>' +
    '[quote]引用内容[del]吐槽[/del][/quote]' +
    '[collapse=剧透慎点]真相[s:ac:喷][/collapse]' +
    '[img]./mon_202612/04/test.jpg[/img]' +
    '[b]未闭合标签';

  const nodes = parseBbCode(sample);
  assert.equal(nodes[0]?.type, 'replyHeader');
  assert.ok(nodes.some((n) => n.type === 'quote'));
  const collapse = nodes.find((n) => n.type === 'collapse');
  if (!collapse || collapse.type !== 'collapse') assert.fail('Expected collapse node');
  assert.equal(collapse.title, '剧透慎点');
  assert.ok(collapse.children.some((c) => c.type === 'smile'));

  const imgs = extractImagesFromBbNodes(nodes);
  assert.deepEqual(imgs, ['https://img.nga.cn/attachments/mon_202612/04/test.jpg']);
  assert.ok(bbCodeToPlainPreview(sample).includes('真相'));
});

test('parseThreadListPayload & parseThreadDetailPayload parse NGA __T, __P, __R, __U, comments', () => {
  const listRes = parseThreadListPayload({
    data: {
      __ROWS: 1,
      __T__ROWS_PAGE: 35,
      __F: {
        fid: 7,
        name: '艾泽拉斯议事厅',
        topped_topic: 100,
        sub_forums: { '533': [533, '大秘境集合石', null, 9810209, 40] },
      },
      __T: {
        '0': {
          tid: 100,
          fid: 7,
          subject: '置顶帖 &amp; 精华',
          author: '张三',
          authorid: 1,
          postdate: 1700000000,
          lastpost: 1700000100,
          lastposter: '李四',
          replies: 12,
          type: 16,
          __P: { pid: 999, content: '我的回复[s:ac:blink]', postdate: 1700000100 },
        },
      },
    },
  });

  assert.equal(listRes.threads.length, 1);
  assert.equal(listRes.threads[0].isTopped, true);
  assert.equal(listRes.threads[0].isDigest, true);
  assert.equal(listRes.threads[0].subject, '置顶帖 & 精华');
  assert.equal(listRes.threads[0].replySnippet?.pid, 999);
  assert.equal(listRes.subForums[0].fid, '533');

  const detailRes = parseThreadDetailPayload({
    data: {
      __GLOBAL: { _ATTACH_BASE_VIEW: 'img.nga.cn/attachments' },
      __F: { fid: 7, name: '议事厅' },
      __T: { tid: 100, fid: 7, subject: '测试帖', author: '楼主A', authorid: 1, replies: 1 },
      __U: {
        '1': { uid: 1, username: 'UID:1', avatar: 'http://img.nga.cn/a.jpg|.a', honor: '先锋' },
        '2': { uid: 2, username: 'UID:2' },
        '-12': { uid: -12, username: '#anony_8905635a3dc3a79511fc6217423df746' },
      },
      __R: {
        '0': {
          pid: 0,
          tid: 100,
          fid: 7,
          lou: 0,
          authorid: 1,
          content: '主楼正文 [uid=2]热心坛友[/uid]',
          postdate: '2026-12-06 08:00',
          recommend: 5,
          attachs: { '0': { attachurl: 'mon_202612/06/demo.png', name: 'demo.png', type: 'img', size: 10 } },
          comment: [{ pid: 222, tid: 100, authorid: -12, content: '贴条!', postdate: '2026-12-06 08:05' }],
        },
        '1': {
          pid: 101,
          tid: 100,
          fid: 7,
          lou: 1,
          authorid: 2,
          content: '回复内容',
          postdate: '2026-12-06 08:02',
        },
      },
      __PAGE: 1,
      __ROWS: 2,
      __R__ROWS_PAGE: 20,
    },
  });

  assert.equal(detailRes.posts.length, 2);
  assert.equal(detailRes.posts[0].author, '楼主A');
  assert.equal(detailRes.posts[1].author, '热心坛友');
  assert.equal(detailRes.posts[0].avatar, 'https://img.nga.cn/a.jpg');
  assert.equal(detailRes.posts[0].attachs[0].url, 'https://img.nga.cn/attachments/mon_202612/06/demo.png');
  assert.equal(detailRes.posts[0].comments[0].author, '壬柯顾己蓝应 (匿名)');
});

test('parseNotificationsPayload & parseFavorFoldersPayload & extractApiError', () => {
  const noti = parseNotificationsPayload({
    data: {
      '0': {
        '0': [
          {
            '1': 888,
            '2': '回复者',
            '3': 100,
            '4': '我',
            '5': '测试主题',
            '6': 48049081,
            '7': 890017409,
            '8': 0,
            '9': 1796498550,
            '10': 2,
          },
        ],
      },
    },
  });
  assert.equal(noti.replies.length, 1);
  assert.equal(noti.replies[0].authorName, '回复者');
  assert.equal(noti.replies[0].tid, 48049081);
  assert.equal(noti.replies[0].page, 2);

  const folders = parseFavorFoldersPayload({ data: { '0': { '1': { id: 1, name: '默认', length: 5 } } } });
  assert.equal(folders[0].id, '1');
  assert.equal(folders[0].count, 5);

  const err = extractApiError({ error: ['2048:你必须登录'], data: { __MESSAGE: { '0': 2048, '1': '你必须登录' } } });
  if (!err) assert.fail('Expected NgaApiError');
  assert.equal(err.isAuthError, true);
});

test('normalizeObjectList handles both arrays and numeric-keyed maps', () => {
  assert.deepEqual(normalizeObjectList({ '2': 'b', '0': 'a' }), ['a', 'b']);
  assert.deepEqual(normalizeObjectList(['x', null, 'y']), ['x', 'y']);
});

test('createNgaStorage persists session, deduplicated history, and preferences', async () => {
  const storage = createNgaStorage(createMemoryAdapter());
  await storage.saveSession({ uid: '100', cid: 'tok', updatedAt: 1 });
  assert.equal((await storage.loadSession())?.uid, '100');

  await storage.upsertHistory({
    tid: 1,
    fid: 7,
    forumName: '议事厅',
    subject: '帖子1',
    author: 'A',
    authorid: 1,
    replies: 3,
    lastReadPage: 1,
    visitedAt: 100,
  });
  await storage.upsertHistory({
    tid: 2,
    fid: 7,
    forumName: '议事厅',
    subject: '帖子2',
    author: 'B',
    authorid: 2,
    replies: 5,
    lastReadPage: 1,
    visitedAt: 200,
  });
  const afterUpdate = await storage.upsertHistory({
    tid: 1,
    fid: 7,
    forumName: '议事厅',
    subject: '帖子1',
    author: 'A',
    authorid: 1,
    replies: 4,
    lastReadPage: 3,
    visitedAt: 300,
  });
  assert.equal(afterUpdate.length, 2);
  assert.equal(afterUpdate[0].tid, 1);
  assert.equal(afterUpdate[0].lastReadPage, 3);

  await storage.removeHistoryItem(2);
  assert.equal((await storage.loadHistory()).length, 1);

  await storage.clearHistory();
  assert.deepEqual(await storage.loadHistory(), []);

  await storage.upsertVisitedBoard({ fid: '7', name: '艾泽拉斯议事厅' });
  await storage.upsertVisitedBoard({ fid: '854', name: '鸣潮' });
  const visited = await storage.upsertVisitedBoard({ fid: '7', name: '艾泽拉斯议事厅' });
  assert.equal(visited.length, 2);
  assert.equal(visited[0].fid, '7');
  await storage.clearVisitedBoards();
  assert.deepEqual(await storage.loadVisitedBoards(), []);

  await storage.saveBoardOrder(['fid:854', 'fid:7']);
  assert.deepEqual(await storage.loadBoardOrder(), ['fid:854', 'fid:7']);
});

test('resolveBoardIconCandidates builds official NGA icon fallback chain', () => {
  assert.deepEqual(resolveBoardIconCandidates('7'), [
    'https://img4.nga.cn/ngabbs/nga_classic/f/app/7.png',
    NGA_DEFAULT_BOARD_ICON_URL,
  ]);
  assert.deepEqual(resolveBoardIconCandidates('-7', '12882700'), [
    'https://img4.nga.cn/ngabbs/nga_classic/f/app/12882700.png',
    'https://img4.nga.cn/ngabbs/nga_classic/f/app/-7.png',
    NGA_DEFAULT_BOARD_ICON_URL,
  ]);
  assert.deepEqual(resolveBoardIconCandidates('0', undefined, 'http://img4.nga.cn/custom.png'), [
    'https://img4.nga.cn/custom.png',
    NGA_DEFAULT_BOARD_ICON_URL,
  ]);
});

test('parseFavoriteBoardsPayload and applyBoardOrder preserve stid, deduplicate, and apply custom sort', () => {
  const boards = parseFavoriteBoardsPayload({
    data: {
      '0': {
        '0': { fid: 7, name: '艾泽拉斯议事厅' },
        '1': { fid: 7, name: '艾泽拉斯议事厅重复' },
        '2': { fid: -7, stid: 39827852, name: '考研讨论' },
        '3': { fid: 854, name: '鸣潮' },
      },
    },
  });
  assert.equal(boards.length, 3);
  assert.equal(boards[1].stid, '39827852');

  const ordered = applyBoardOrder(boards, ['fid:854', 'stid:39827852']);
  assert.deepEqual(
    ordered.map((b) => b.name),
    ['鸣潮', '考研讨论', '艾泽拉斯议事厅']
  );
});

test('resolveSwipePageTarget handles left/right swipe paging and bounds safely', () => {
  assert.equal(resolveSwipePageTarget(-80, -0.2, 1, 3), 2);
  assert.equal(resolveSwipePageTarget(-40, -0.6, 2, 3), 3);
  assert.equal(resolveSwipePageTarget(-90, -0.8, 3, 3), null);
  assert.equal(resolveSwipePageTarget(80, 0.2, 2, 3), 1);
  assert.equal(resolveSwipePageTarget(40, 0.6, 2, 3), 1);
  assert.equal(resolveSwipePageTarget(90, 0.8, 1, 3), null);
  assert.equal(resolveSwipePageTarget(-20, -0.1, 2, 3), null);
});

test('parseBbCode parses NGA [table][tr][td] and app_api HTML bold reply headers', () => {
  const sample =
    '<b>Reply to [pid=890027872,48049806,1]Reply[/pid] Post by [uid=67400398]别说了你[/uid] (2026-12-06 10:04)</b><br/>' +
    '[table][tr][td][b]接入方式[/b][/td][td25]主要优点[/td][/tr]' +
    '[tr][td colspan=2]合并单元格[img]./mon_202612/06/tbl.png[/img][/td][/tr][/table]';

  const nodes = parseBbCode(sample);
  assert.equal(nodes[0]?.type, 'replyHeader');
  const tbl = nodes.find((n) => n.type === 'table');
  if (!tbl || tbl.type !== 'table') assert.fail('Expected table node');
  assert.equal(tbl.rows.length, 2);
  assert.equal(tbl.rows[0].length, 2);
  assert.equal(tbl.rows[0][1].widthWeight, 25);
  assert.equal(tbl.rows[1][0].colspan, 2);
  assert.deepEqual(extractImagesFromBbNodes(nodes), [
    'https://img.nga.cn/attachments/mon_202612/06/tbl.png',
  ]);
});

test('parseAppApiThreadDetailPayload parses app_api.php post list with attches, comments, and OP name', () => {
  const detail = parseAppApiThreadDetailPayload({
    code: 0,
    msg: '操作成功',
    totalPage: 2,
    currentPage: 1,
    perPage: 20,
    vrows: 25,
    attachPrefix: 'https://img.nga.cn/attachments/',
    tsubject: '测试帖标题',
    tauthor: '别说了你',
    tauthorid: 67400398,
    fid: 7,
    forum_name: '艾泽拉斯议事厅',
    result: [
      {
        pid: 0,
        fid: 7,
        tid: 48049806,
        lou: 0,
        content: '正文内容',
        postdate: '2026-12-06 09:27',
        postdatetimestamp: 1796520459,
        from_client: '8 Android',
        vote_good: 12,
        attches: [{ attachurl: 'mon_202612/06/a.jpg', name: 'a.jpg', type: 'img', size: 51 }],
        comments: [
          {
            pid: 901,
            tid: 48049806,
            content: '贴条内容',
            postdate: '2026-12-06 09:30',
            author: { uid: 1002, username: '坛友B' },
          },
        ],
        author: { uid: 67400398, username: 'UID:67400398', member: '学徒' },
      },
    ],
  });
  assert.equal(detail.tid, 48049806);
  assert.equal(detail.totalPages, 2);
  assert.equal(detail.posts[0].author, '别说了你');
  assert.equal(detail.posts[0].recommend, 12);
  assert.equal(detail.posts[0].attachs[0].url, 'https://img.nga.cn/attachments/mon_202612/06/a.jpg');
  assert.equal(detail.posts[0].comments[0].author, '坛友B');
});

test('computeDialedPage parses dial-pad input and clamps safely to totalPages', () => {
  assert.equal(computeDialedPage('', 3, 120), 3);
  assert.equal(computeDialedPage('5', 1, 120), 5);
  assert.equal(computeDialedPage('95', 1, 120), 95);
  assert.equal(computeDialedPage('120', 1, 120), 120);
  assert.equal(computeDialedPage('999', 1, 120), 120);
  assert.equal(computeDialedPage('0', 2, 120), 1);
});

test('parseReadHtmlThreadDetail recovers full thread floors, pagination, and attachments from read.php HTML', () => {
  const sampleHtml = `
    <html><head><title>国际热点讨论 NGA玩家社区</title></head><body>
    <a class='nav_link' data-fb='1'>国际新闻</a>
    <a class='nav_link' data-fb=''>国际热点讨论</a>
    <script>
      var __PAGE = {0:'/read.php?tid=48099999',1:6,2:1,3:20};
      commonui.userInfo.setAll( {"100":{"uid":100,"username":"楼主甲","avatar":"http://img.nga.cn/u1.jpg"},"200":{"uid":200,"username":"坛友乙"}} );
      commonui.postArg.setDefault(843,0,48099999,100,0,"","");
    </script>
    <h3 id='postsubject0'>国际热点讨论</h3>
    <span id='postdate0'>2026-12-06 12:00</span>
    <p id='postcontent0' class='postcontent ubbcode'>一楼正文</p>
    <span id='postattach0'></span><script>ubbcode.attach.load('postattach0','postcontent0',[ {aid:'',url:'mon_202612/06/pic.jpg',name:'pic.jpg',type:'img',size:'88'}],'0')</script>
    <script>
      commonui.postArg.proc( 0, $('postcontainer0'),$('postsubject0'),$('postcontent0'),$('postsign0'),$('posterinfo0'),$('postInfo0'),$('postBtnPos0'), null,null,0,0, null,'100',1796520000,'15,0,0','10', '','','8 Android','',null,0 )
    </script>
    <span id='postdate1'>2026-12-06 12:05</span>
    <span id='postcontent1' class='postcontent ubbcode'>二楼回复</span>
    <script>
      commonui.postArg.proc( 1, $('postcontainer1'),$('postsubject1'),$('postcontent1'),$('postsign1'),$('posterinfo1'),$('postInfo1'),$('postBtnPos1'), null,null,890012345,0, null,'200',1796520300,'3,0,0','8', '','','7 iOS','',null,0 )
    </script>
    </body></html>
  `;
  const res = parseReadHtmlThreadDetail(sampleHtml, 48099999);
  assert.equal(res.tid, 48099999);
  assert.equal(res.fid, 843);
  assert.equal(res.forumName, '国际新闻');
  assert.equal(res.subject, '国际热点讨论');
  assert.equal(res.totalPages, 6);
  assert.equal(res.posts.length, 2);
  assert.equal(res.posts[0].author, '楼主甲');
  assert.equal(res.posts[0].recommend, 15);
  assert.equal(res.posts[0].attachs[0].url, 'https://img.nga.cn/attachments/mon_202612/06/pic.jpg');
  assert.equal(res.posts[1].author, '坛友乙');
  assert.equal(res.posts[1].pid, 890012345);
  assert.equal(res.posts[1].content, '二楼回复');
});

test('resolveImageUrl and resolveImageCandidates rewrite legacy dead NGA hosts and handle external Referer safely', () => {
  assert.equal(
    resolveImageUrl('https://img.nga.178.com/attachments/mon_202612/06/test.jpg'),
    'https://img.nga.cn/attachments/mon_202612/06/test.jpg'
  );
  assert.equal(
    resolveImageUrl('mon_202612/06/no_dot.jpg'),
    'https://img.nga.cn/attachments/mon_202612/06/no_dot.jpg'
  );
  const ngaCands = resolveImageCandidates('https://img.nga.178.com/attachments/mon_202612/06/pic.jpg.medium.jpg');
  assert.equal(ngaCands[0].uri, 'https://img.nga.cn/attachments/mon_202612/06/pic.jpg.medium.jpg');
  assert.equal(ngaCands[0].headers?.Referer, 'https://bbs.nga.cn/');
  assert.ok(ngaCands.some((c) => c.uri === 'https://img.nga.cn/attachments/mon_202612/06/pic.jpg'));

  const extCands = resolveImageCandidates('https://i0.hdslb.com/bfs/article/sample.png');
  assert.equal(extCands[0].uri, 'https://i0.hdslb.com/bfs/article/sample.png');
  assert.equal(extCands[0].headers, undefined);
});

test('parseReadHtmlThreadDetail preserves images after nested <span> tags inside postcontent', () => {
  const html = `
    <html><body>
    <script>
      var __PAGE = {0:'/read.php?tid=48100001',1:5,2:4,3:20};
      commonui.userInfo.setAll({"300":{"uid":300,"username":"高楼贴图侠"}});
      commonui.postArg.setDefault(7,0,48100001,300,0,"","");
    </script>
    <span id='postdate62'>2026-12-06 14:00</span>
    <span id='postcontent62' class='postcontent ubbcode'><span class='silver'>回复提示</span><br/>[img]./mon_202612/06/highfloor.jpg[/img]</span>
    <script>
      commonui.postArg.proc( 62, $('postcontainer62'),$('postsubject62'),$('postcontent62'),$('postsign62'),$('posterinfo62'),$('postInfo62'),$('postBtnPos62'), null,null,890055555,0, null,'300',1796528000,'5,0,0','10', '','','8 Android','',null,0 )
    </script>
    </body></html>
  `;
  const detail = parseReadHtmlThreadDetail(html, 48100001);
  assert.equal(detail.posts.length, 1);
  assert.equal(detail.posts[0].lou, 62);
  assert.ok(detail.posts[0].content.includes('[img]./mon_202612/06/highfloor.jpg[/img]'));
});

test('parseUploadAttachmentResponse parses NGA JSON and JS upload responses', () => {
  const jsonRes = parseUploadAttachmentResponse(
    'window.script_muti_get_var_store={"data":{"attachments":"att_token_1","attachments_check":"chk_1","url":"mon_202612/06/up.jpg","thumb":1}};'
  );
  assert.equal(jsonRes.attachments, 'att_token_1');
  assert.equal(jsonRes.attachmentsCheck, 'chk_1');
  assert.equal(jsonRes.previewUrl, 'https://img.nga.cn/attachments/mon_202612/06/up.jpg');
});

test('parseCheckInStatPayload parses continued/sum days, coins, and BJT today status', () => {
  // 2026-12-06 10:00:00 UTC+8 -> 1796522400
  const nowMs = 1796522400 * 1000;
  const statToday = parseCheckInStatPayload(
    {
      data: {
        '0': { continued: 1, sum: 16, last_time: 1796518800 },
        '1': { money: 1300, money_n: 2 },
      },
    },
    nowMs
  );
  assert.equal(statToday.sum, 16);
  assert.equal(statToday.continued, 1);
  assert.equal(statToday.checkedInToday, true);
  assert.equal(statToday.moneyCopper, 1300);
  assert.equal(statToday.moneyN, 2);

  const statYesterday = parseCheckInStatPayload(
    {
      data: {
        '0': { continued: 1, sum: 15, last_time: 1796518800 - 86400 },
        '1': { money: 1200, money_n: 1 },
      },
    },
    nowMs
  );
  assert.equal(statYesterday.checkedInToday, false);

  // Verify BJT day key flips cleanly at Beijing midnight (16:00 UTC)
  assert.equal(getBjtDayKey(Date.UTC(2026, 11, 6, 15, 59, 59)), '2026-12-06');
  assert.equal(getBjtDayKey(Date.UTC(2026, 11, 6, 16, 0, 1)), '2026-12-07');
});

test('buildMultipartUploadBody constructs valid RFC 7578 multipart binary payload without FormData', () => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const res = buildMultipartUploadBody(
    { func: 'upload', auth: 'abc123', fid: '843' },
    { fieldName: 'attachment_file1', fileName: 'pic.jpg', mimeType: 'image/jpeg', bytes },
    '----TestBoundary'
  );
  assert.equal(res.contentType, 'multipart/form-data; boundary=----TestBoundary');
  const text = Buffer.from(res.body).toString('latin1');
  assert.ok(text.includes('name="func"\r\n\r\nupload\r\n'));
  assert.ok(text.includes('name="auth"\r\n\r\nabc123\r\n'));
  assert.ok(text.includes('name="attachment_file1"; filename="pic.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'));
  assert.ok(text.endsWith('\r\n------TestBoundary--\r\n'));
});

test('clampCardOpacity, buildNgaPalette, and background/opacity storage persist cleanly', async () => {
  assert.equal(clampCardOpacity(0.1), 0.25);
  assert.equal(clampCardOpacity(1.5), 1);
  assert.equal(clampCardOpacity(0.72), 0.72);
  const p = buildNgaPalette(false, 0.8);
  assert.equal(p.cardOpacity, 0.8);
  assert.ok(p.card.includes('0.8'));

  const map = new Map<string, string>();
  const adapter: KeyValueStorage = {
    async getItem(k) { return map.get(k) ?? null; },
    async setItem(k, v) { map.set(k, v); },
    async removeItem(k) { map.delete(k); },
  };
  const storage = createNgaStorage(adapter);
  assert.deepEqual(await storage.loadBackgroundPref(), { kind: 'preset', id: 'catgirl-street' });
  await storage.saveBackgroundPref({ kind: 'preset', id: 'catgirl-cyber' });
  assert.deepEqual(await storage.loadBackgroundPref(), { kind: 'preset', id: 'catgirl-cyber' });
  await storage.saveBackgroundPref({ kind: 'custom', uri: 'file:///custom.jpg' });
  assert.deepEqual(await storage.loadBackgroundPref(), { kind: 'custom', uri: 'file:///custom.jpg' });
  await storage.saveCardOpacity(0.84);
  assert.equal(await storage.loadCardOpacity(), 0.84);
});

test('parsePmListPayload, parsePmDetailPayload, and subForum defaultSelected bitmask work cleanly', () => {
  const list = parsePmListPayload({
    data: {
      '0': {
        '0': {
          mid: 900123,
          subject: '组队开荒私信',
          from: 1001,
          from_username: '团长甲',
          last_from: 1002,
          last_from_username: '牧师乙',
          all_user: '\t1001\t团长甲\t1002\t牧师乙\t',
          posts: 4,
          time: 1796540000,
          last_modify: 1796543000,
          bit: 1,
        },
        nextPage: 0,
      },
    },
  });
  assert.equal(list.threads.length, 1);
  assert.equal(list.threads[0].mid, 900123);
  assert.equal(list.threads[0].isUnread, true);
  assert.deepEqual(list.threads[0].participants, ['团长甲', '牧师乙']);

  const detail = parsePmDetailPayload(
    {
      data: {
        '0': {
          '0': {
            id: 1,
            did: 900123,
            from: 1001,
            subject: '组队开荒私信',
            content: '今晚8点开组',
            time: 1796540000,
          },
          userInfo: {
            '1001': { uid: 1001, username: '团长甲' },
          },
          nextPage: 0,
        },
      },
    },
    900123,
    1
  );
  assert.equal(detail.subject, '组队开荒私信');
  assert.equal(detail.messages.length, 1);
  assert.equal(detail.messages[0].fromUsername, '团长甲');

  const board = parseThreadListPayload(
    {
      data: {
        __F: {
          fid: 7,
          name: '艾泽拉斯议事厅',
          sub_forums: {
            '310': [310, '精英议会', '前瞻讨论', 14673826, 2606],
            '533': [533, '大秘境集合石', null, 9810209, 40],
          },
        },
        __T: {},
      },
    },
    7
  );
  assert.equal(board.subForums.find((s) => s.key === '310')?.defaultSelected, true);
  assert.equal(board.subForums.find((s) => s.key === '533')?.defaultSelected, false);
});

test('resolveCyclicSwipeIndex wraps cleanly at both ends for Messages and Favorites tabs', () => {
  // 4 tabs: 0=回复我, 1=私信, 2=我回复的, 3=我发布的
  assert.deepEqual(resolveCyclicSwipeIndex(-70, 0, 0, 4), { nextIndex: 1, direction: 1 });
  assert.deepEqual(resolveCyclicSwipeIndex(-70, 0, 3, 4), { nextIndex: 0, direction: 1 });
  assert.deepEqual(resolveCyclicSwipeIndex(70, 0, 0, 4), { nextIndex: 3, direction: -1 });
  assert.deepEqual(resolveCyclicSwipeIndex(70, 0, 2, 4), { nextIndex: 1, direction: -1 });
  // Fast flick with shorter drag
  assert.deepEqual(resolveCyclicSwipeIndex(-30, -0.5, 3, 4), { nextIndex: 0, direction: 1 });
  assert.deepEqual(resolveCyclicSwipeIndex(30, 0.5, 0, 4), { nextIndex: 3, direction: -1 });
  // Small drag ignored; single-item list ignored
  assert.equal(resolveCyclicSwipeIndex(-20, -0.1, 0, 4), null);
  assert.equal(resolveCyclicSwipeIndex(-80, -0.5, 0, 1), null);
});

test('extractAppApiThreadThumbnails extracts up to 3 image previews + total count per tid', () => {
  const map = extractAppApiThreadThumbnails({
    code: 0,
    result: {
      attachPrefix: 'https://img.nga.cn/attachments/',
      data: [
        {
          tid: 48051532,
          attachs: [
            { attachurl: 'mon_202612/06/a.jpg' },
            { attachurl: 'mon_202612/06/b.png' },
            { attachurl: 'mon_202612/06/c.webp' },
            { attachurl: 'mon_202612/06/d.jpg' },
            { attachurl: 'mon_202612/06/readme.zip' },
          ],
        },
        { tid: 48051533, attachs: [] },
      ],
    },
  });
  const hit = map.get(48051532);
  assert.ok(hit);
  assert.equal(hit.urls.length, 3);
  assert.equal(hit.total, 4);
  assert.equal(hit.urls[0], 'https://img.nga.cn/attachments/mon_202612/06/a.jpg');
  assert.equal(map.has(48051533), false);
});

test('computeHasMorePages keeps pagination alive on boards with <20 rows when totalRows exceeds page', () => {
  // fid=428 order_by=postdatedesc returned 19 rows on page 1 with totalRows=210040
  assert.equal(computeHasMorePages(19, 35, 1, 210040), true);
  // Favorites page returning 34 of 35 due to deleted post
  assert.equal(computeHasMorePages(34, 35, 1, 34), true);
  // No new unique items added -> stop
  assert.equal(computeHasMorePages(10, 35, 2, 210040, 0), false);
  // Empty page -> stop
  assert.equal(computeHasMorePages(0, 35, 1, 100), false);
});

test('parseBbCode converts app_api.php HTML tables, color spans, h4 headings, and links without leaking raw HTML', () => {
  const htmlTable =
    "<table><tbody><tr><td style='border-left:1px solid #aaa;border-bottom:1px solid #aaa'>接入方式</td><td style='border-left:1px solid #aaa'>评价</td></tr><tr><td>Command Code</td><td>夯</td></tr></tbody></table>";
  const tableNodes = parseBbCode(htmlTable);
  const tbl = tableNodes.find((n) => n.type === 'table');
  assert.ok(tbl && tbl.type === 'table');
  assert.equal(tbl.rows.length, 2);
  assert.equal(tbl.rows[0].length, 2);

  const htmlSpans =
    "/way #22 68.8 78.9<h4 class='subtitle'></h4><span class=\"limegreen\">被践踏过的洋娃娃</span>：<span class=\"royalblue\">御鬼蜡烛</span>";
  const spanNodes = parseBbCode(htmlSpans);
  const serialized = JSON.stringify(spanNodes);
  assert.equal(serialized.includes('<h4'), false);
  assert.equal(serialized.includes('<span'), false);
  assert.equal(spanNodes.some((n) => n.type === 'color'), true);

  // [code] block preserves literal HTML untouched
  const codeNodes = parseBbCode('[code]<span class="red">raw</span>[/code]');
  assert.equal(codeNodes[0]?.type, 'code');
  if (codeNodes[0]?.type === 'code') {
    assert.ok(codeNodes[0].code.includes('<span class="red">'));
  }
});

test('parseNgaInternalLink intercepts NGA board/sub-forum links and getCardShadow removes Android elevation bleed on translucent glass', () => {
  assert.deepEqual(
    parseNgaInternalLink('https://bbs.nga.cn/thread.php?fid=620'),
    { kind: 'board', fid: '620', stid: undefined }
  );
  assert.deepEqual(
    parseNgaInternalLink('https://ngabbs.com/thread.php?fid=-7&order_by=postdatedesc'),
    { kind: 'board', fid: '-7', stid: undefined }
  );
  assert.deepEqual(
    parseNgaInternalLink('/thread.php?stid=31576766'),
    { kind: 'board', fid: undefined, stid: '31576766' }
  );
  assert.deepEqual(
    parseNgaInternalLink('https://bbs.nga.cn/read.php?tid=40674382&pid=12345'),
    { kind: 'thread', tid: 40674382, pid: 12345 }
  );
  assert.equal(parseNgaInternalLink('https://github.com/example/repo'), null);

  // Translucent card must use elevation: 0 on Android to avoid inner shadow white-box bleed
  assert.equal(getCardShadow(buildNgaPalette(false, 0.72), 'sm').elevation, 0);
  assert.equal(getCardShadow(buildNgaPalette(false, 1.0), 'sm').elevation, 1);
});

test('parseBbCode converts flat and nested HTML ul/ol/li lists into clean BBCode list nodes without leaking tags', () => {
  const nestedHtml =
    '[b][color=blue]特效中英文对照[/color][/b]<ul><li>[b]概率套装重合[/b]<ul><li>[color=deeppink]趁势收割[/color](Reaping)：对生命值低于35%的目标造成伤害</li><li>[color=deeppink]坚毅不屈[/color](Grit)：生命值低于35%时减少所受伤害。</li></ul></li><li>[b]必定套装重合[/b]<ul><li>[color=deeppink]强效爆击[/color](Critical Overpower)：额外50%。</li></ul></li></ul>';
  const nodes = parseBbCode(nestedHtml);
  const serialized = JSON.stringify(nodes);
  assert.equal(serialized.includes('<ul'), false);
  assert.equal(serialized.includes('</ul'), false);
  assert.equal(serialized.includes('<li'), false);
  assert.equal(serialized.includes('</li'), false);

  const listNode = nodes.find((n) => n.type === 'list');
  assert.ok(listNode && listNode.type === 'list');
  assert.equal(listNode.items.length, 5);
  assert.equal(listNode.items[0][0]?.type, 'bold');
  assert.equal(listNode.items[1][0]?.type, 'color');

  // Ordered lists and blockquotes also convert cleanly
  const extraHtml = '<ol><li>第一项</li><li>第二项</li></ol><blockquote>引用内容</blockquote>';
  const extraNodes = parseBbCode(extraHtml);
  assert.equal(extraNodes.some((n) => n.type === 'list'), true);
  assert.equal(extraNodes.some((n) => n.type === 'quote'), true);
});

test('extractPreviewThumbnailsFromDetail extracts deduplicated OP images from attachs and [img] tags', () => {
  const result = extractPreviewThumbnailsFromDetail({
    tid: 45001234,
    fid: 843,
    forumName: '国际新闻',
    subject: '测试图帖',
    author: 'TestUser',
    authorid: 1,
    replies: 5,
    locked: false,
    digest: false,
    currentPage: 1,
    totalRows: 6,
    perPage: 20,
    totalPages: 1,
    attachBaseUrl: 'img.nga.cn/attachments',
    posts: [
      {
        pid: 1,
        tid: 45001234,
        fid: 843,
        lou: 0,
        authorid: 1,
        author: 'TestUser',
        subject: '测试图帖',
        content: '新闻配图 [img]./mon_202612/06/a.jpg[/img] [img]https://example.com/d.png[/img]',
        postdate: '2026-12-06',
        postTimestamp: 1796560000,
        recommend: 0,
        score: 0,
        attachs: [
          { attachurl: 'mon_202612/06/a.jpg', name: 'a.jpg', type: 'img', size: 100, url: 'https://img.nga.cn/attachments/mon_202612/06/a.jpg' },
          { attachurl: 'mon_202612/06/b.png', name: 'b.png', type: 'img', size: 100, url: 'https://img.nga.cn/attachments/mon_202612/06/b.png' },
          { attachurl: 'mon_202612/06/c.webp', name: 'c.webp', type: 'img', size: 100, url: 'https://img.nga.cn/attachments/mon_202612/06/c.webp' },
          { attachurl: 'mon_202612/06/archive.zip', name: 'archive.zip', type: 'zip', size: 100, url: 'https://img.nga.cn/attachments/mon_202612/06/archive.zip' },
        ],
        comments: [],
        isAnonymous: false,
      },
    ],
  });

  assert.ok(result);
  assert.equal(result.total, 4);
  assert.equal(result.urls.length, 3);
  assert.equal(result.urls[0], 'https://img.nga.cn/attachments/mon_202612/06/a.jpg');
});

test('updater version comparison, manifest parser, and China mirror URL builder work accurately', () => {
  assert.equal(compareSemver('1.1.7', '1.1.6'), 1);
  assert.equal(compareSemver('v1.1.6', '1.1.6'), 0);
  assert.equal(compareSemver('1.2.0', '1.1.9'), 1);
  assert.equal(isNewerRelease({ version: '1.1.6', versionCode: 17 }, { version: '1.1.6', versionCode: 16 }), true);
  assert.equal(isNewerRelease({ version: '1.1.6', versionCode: 16 }, { version: '1.1.6', versionCode: 16 }), false);

  const ghUrl = 'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.1.7/nga-mobile-app-v1.1.7.apk';
  assert.equal(buildAcceleratedUrl(ghUrl, 'ghproxy_org'), `https://gh-proxy.org/${ghUrl}`);
  assert.equal(buildAcceleratedUrl(ghUrl, 'github_direct'), ghUrl);
  assert.equal(buildAcceleratedUrl(ghUrl, 'custom', 'mirror.example.com'), `https://mirror.example.com/${ghUrl}`);
  assert.equal(normalizeMirrorPrefix('https://foo.bar'), 'https://foo.bar/');

  const validSha = 'a'.repeat(64);
  const manifest = parseManifestPayload({
    version: 'v1.1.7',
    versionCode: 17,
    apkName: 'nga-mobile-app-v1.1.7.apk',
    apkSize: 41000000,
    sha256: validSha,
    githubUrl: ghUrl,
  });
  assert.ok(manifest);
  assert.equal(manifest.version, '1.1.7');
  assert.equal(manifest.sha256, validSha.toUpperCase());
  assert.equal(
    parseManifestPayload({
      version: 'v1.1.7',
      versionCode: 17,
      apkName: 'nga-mobile-app-v1.1.7.apk',
      sha256: 'abcdef1234',
      githubUrl: ghUrl,
    }),
    null
  );

  assert.equal(clampFontScale(0.5), 0.85);
  assert.equal(clampFontScale(2.0), 1.4);
  assert.equal(getFontScaleLabel(1.0), '标准');
  assert.equal(getFontScaleLabel(1.24), '大');
  assert.equal(clampAppBrightness(0), 0.02);
  assert.equal(clampAppBrightness(1.5), 1.0);
});

test('parseBbCode decodes NGA double-escaped numeric HTML entities like &amp;#174; and &amp;#8203;', () => {
  const sample =
    '《魔兽世界&amp;#174;》正式服。如果&amp;#8203;角色&amp;#8203;的&amp;#8203;等级&#8203;不足&#174;。';
  const nodes = parseBbCode(sample);
  const text = nodes.map((n) => (n.type === 'text' ? n.text : '')).join('');
  assert.equal(text, '《魔兽世界®》正式服。如果角色的等级不足®。');
  assert.equal(text.includes('&#'), false);
});

test('parsePmDetailPayload reads NGA nested data[0].allmsgs, allUsers fallback, and fixes system PM links', () => {
  const res = parsePmDetailPayload(
    {
      data: {
        '0': {
          length: 2,
          currentPage: 1,
          nextPage: null,
          allUsers: '1001\t小明\t2002\t小红',
          userInfo: {
            '1001': { uid: 1001, username: '小明', avatar: 'https://img.nga.cn/a.jpg' },
          },
          allmsgs: {
            '0': {
              id: 5001,
              did: 9988,
              subject: '版务系统通知',
              content: '你的主题 [url]/read.php?tid=47798002][b]已加精[/b][/url]',
              from: 0,
              time: 1796570000,
            },
            '1': {
              id: 5002,
              did: 9988,
              subject: '',
              content: '收到啦，谢谢！',
              from: 1001,
              time: 1796570120,
            },
          },
        },
      },
    },
    9988,
    1
  );

  assert.equal(res.mid, 9988);
  assert.equal(res.subject, '版务系统通知');
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].fromUsername, '系统通知');
  assert.equal(res.messages[0].content.includes('[url=/read.php?tid=47798002][b]'), true);
  assert.equal(res.messages[1].fromUsername, '小明');
  assert.equal(res.messages[1].content, '收到啦，谢谢！');
  assert.equal(res.participants.length, 2);
});

test('pickNewestManifestCandidate enforces official authority against rogue proxy version spoofing', () => {
  const sha118 = '1'.repeat(64);
  const sha119 = '2'.repeat(64);
  const chosen = pickNewestManifestCandidate([
    {
      sourceLabel: 'jsDelivr 国内 CDN',
      manifest: {
        version: '1.1.8',
        versionCode: 18,
        tag: 'v1.1.8',
        apkName: 'nga-mobile-app-v1.1.8.apk',
        sha256: sha118,
        githubUrl: 'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.1.8/nga-mobile-app-v1.1.8.apk',
      },
    },
    {
      sourceLabel: 'gh-proxy 实时节点',
      manifest: {
        version: '9.9.9',
        versionCode: 9999,
        tag: 'v9.9.9',
        apkName: 'nga-mobile-app-v9.9.9.apk',
        sha256: sha119,
        githubUrl: 'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v9.9.9/nga-mobile-app-v9.9.9.apk',
      },
    },
  ]);
  assert.ok(chosen);
  assert.equal(chosen.manifest.version, '1.1.8');
  assert.equal(chosen.manifest.versionCode, 18);
  assert.equal(chosen.sourceLabel, 'jsDelivr 国内 CDN');
});

test('isThreadScrollAtBottom, evaluateVerticalPull, and prevPageLanding storage work cleanly', async () => {
  // Short page & bottom threshold
  assert.equal(isThreadScrollAtBottom(0, 800, 620), true);
  assert.equal(isThreadScrollAtBottom(0, 800, 2400), false);
  assert.equal(isThreadScrollAtBottom(1550, 800, 2400, 56), true);
  assert.equal(isThreadScrollAtBottom(1400, 800, 2400, 56), false);

  // Pull up on non-last page -> next page
  assert.deepEqual(
    evaluateVerticalPull({
      edge: 'bottom',
      pullDistance: 40,
      startedAtEdge: true,
      currentPage: 1,
      totalPages: 5,
    }),
    { mode: 'next', ready: false, targetPage: 2 }
  );
  assert.deepEqual(
    evaluateVerticalPull({
      edge: 'bottom',
      pullDistance: 70,
      startedAtEdge: true,
      currentPage: 1,
      totalPages: 5,
    }),
    { mode: 'next', ready: true, targetPage: 2 }
  );
  // Continuous drag requires slightly larger pull past bottom to avoid fling accidental flip
  assert.equal(
    evaluateVerticalPull({
      edge: 'bottom',
      pullDistance: 70,
      startedAtEdge: false,
      currentPage: 1,
      totalPages: 5,
    }).ready,
    false
  );
  assert.equal(
    evaluateVerticalPull({
      edge: 'bottom',
      pullDistance: 92,
      startedAtEdge: false,
      currentPage: 1,
      totalPages: 5,
    }).ready,
    true
  );

  // Pull up on last page (including single-page thread) -> refresh latest replies
  assert.deepEqual(
    evaluateVerticalPull({
      edge: 'bottom',
      pullDistance: 72,
      startedAtEdge: true,
      currentPage: 5,
      totalPages: 5,
    }),
    { mode: 'refresh', ready: true, targetPage: 5 }
  );
  assert.deepEqual(
    evaluateVerticalPull({
      edge: 'bottom',
      pullDistance: 72,
      startedAtEdge: true,
      currentPage: 1,
      totalPages: 1,
    }),
    { mode: 'refresh', ready: true, targetPage: 1 }
  );

  // Pull down at top on page > 1 -> previous page with chosen landing preference
  assert.deepEqual(
    evaluateVerticalPull({
      edge: 'top',
      pullDistance: 72,
      startedAtEdge: true,
      currentPage: 2,
      totalPages: 5,
      prevPageLanding: 'bottom',
    }),
    { mode: 'prev', ready: true, targetPage: 1, landing: 'bottom' }
  );
  assert.deepEqual(
    evaluateVerticalPull({
      edge: 'top',
      pullDistance: 72,
      startedAtEdge: true,
      currentPage: 2,
      totalPages: 5,
      prevPageLanding: 'top',
    }),
    { mode: 'prev', ready: true, targetPage: 1, landing: 'top' }
  );

  // Pull down at top on page 1 -> boundary only (never refreshes)
  assert.deepEqual(
    evaluateVerticalPull({
      edge: 'top',
      pullDistance: 120,
      startedAtEdge: true,
      currentPage: 1,
      totalPages: 5,
    }),
    { mode: 'first_boundary', ready: false, targetPage: null }
  );

  // Storage persistence for prevPageLanding
  const storage = createNgaStorage(createMemoryAdapter());
  assert.equal(await storage.loadPrevPageLanding(), 'bottom');
  await storage.savePrevPageLanding('top');
  assert.equal(await storage.loadPrevPageLanding(), 'top');
  await storage.savePrevPageLanding('bottom');
  assert.equal(await storage.loadPrevPageLanding(), 'bottom');
});

test('v1.2.1 global search no-match detector, cross-board forumName parsing, and themed ngaDialog queue', () => {
  assert.equal(isNoSearchMatchMessage('没找到符合条件的版面'), true);
  assert.equal(isNoSearchMatchMessage('没有符合条件的结果'), true);
  assert.equal(isNoSearchMatchMessage('注册用户/威望大于0方可使用搜索'), false);

  const globalRes = parseThreadListPayload(
    {
      data: {
        __T__ROWS_PAGE: 35,
        __ROWS: 2,
        __T: {
          '0': {
            tid: 49900001,
            fid: 854,
            subject: '怪盗松伦前瞻名场面合集',
            author: '漂泊者甲',
            authorid: 60001,
            postdate: 1797400000,
            lastpost: 1797450000,
            replies: 88,
            parent: { '2': '鸣潮' },
          },
          '1': {
            tid: 49900002,
            fid: -7,
            subject: '今年最乐的游戏制作人整活盘点',
            author: '水友乙',
            authorid: 60002,
            postdate: 1797410000,
            lastpost: 1797460000,
            replies: 210,
            forumname: '网事杂谈',
          },
        },
      },
    },
    0
  );
  assert.equal(globalRes.threads.length, 2);
  assert.equal(globalRes.threads[0].fid, 854);
  assert.equal(globalRes.threads[0].forumName, '鸣潮');
  assert.equal(globalRes.threads[1].fid, -7);
  assert.equal(globalRes.threads[1].forumName, '网事杂谈');

  clearAllNgaDialogs();
  assert.equal(inferDialogTone('签到成功'), 'success');
  assert.equal(inferDialogTone('清空历史浏览'), 'danger');
  assert.equal(inferDialogTone('尚未登录'), 'warning');
  assert.equal(inferDialogTone('搜索提示'), 'info');

  let currentTitle: string | null = null;
  const unsub = subscribeNgaDialog((cur) => {
    currentTitle = cur ? cur.title : null;
  });
  assert.equal(currentTitle, null);

  ngaAlert('第一条提示', '测试正文');
  ngaAlert('确认操作', '是否继续？', [
    { text: '取消', style: 'cancel' },
    { text: '确定', style: 'destructive' },
  ]);
  assert.equal(currentTitle, '第一条提示');

  const first = popCurrentNgaDialog();
  assert.equal(first?.buttons[0]?.text, '知道了');
  assert.equal(currentTitle, '确认操作');

  const second = popCurrentNgaDialog();
  assert.equal(second?.buttons.length, 2);
  assert.equal(currentTitle, null);
  unsub();
});

test('parseNgaShareLink intercepts official nga schemes, web share URLs, negative fid subforums, and mixed WeChat text', () => {
  const webShare = parseNgaShareLink(
    '【NGA玩家社区】这份配队攻略超详细 https://ngabbs.com/read.php?tid=42889911&page=2&rand=451 快看'
  );
  assert.deepEqual(webShare, {
    kind: 'thread',
    tid: 42889911,
    page: 2,
    pid: undefined,
    authorid: undefined,
  });
  assert.equal(buildNgaRouteFromShare(webShare!), '/thread/42889911?page=2');

  const schemeWake = parseNgaShareLink('nga://read.php?tid=41990022&pid=778899');
  assert.equal(schemeWake?.kind, 'thread');
  if (schemeWake?.kind === 'thread') {
    assert.equal(schemeWake.tid, 41990022);
    assert.equal(schemeWake.pid, 778899);
  }
  assert.equal(buildNgaRouteFromShare(schemeWake!), '/thread/41990022?pid=778899');

  const negBoard = parseNgaShareLink('https://bbs.nga.cn/thread.php?fid=-7');
  assert.deepEqual(negBoard, { kind: 'board', fid: -7 });
  assert.equal(buildNgaRouteFromShare(negBoard!), '/board/-7');
});

test('parseBoardHotThreadsPayload parses ranked hot threads, deduplicates tids, extracts thumbnails, and handles entities & anonymous authors', () => {
  const res = parseBoardHotThreadsPayload(
    {
      code: 0,
      attachPrefix: 'https://img.nga.cn/attachments/',
      result: [
        {
          tid: 48200001,
          fid: 7,
          forumname: '艾泽拉斯议事厅 &amp; 综合',
          subject: '新团本首杀战报 &amp; 职业排行',
          author: '战术大师',
          authorid: 10001,
          lastposter: '路人甲',
          postdate: 1797500000,
          lastpost: 1797503600,
          replies: 328,
          recommend: 95,
          type: (1 << 4) | (1 << 10),
          attachs: [
            { attachurl: 'mon_202612/24/img1.jpg' },
            { attachurl: 'mon_202612/24/img1.jpg' },
            { attachurl: 'mon_202612/24/img2.png' },
            { attachurl: 'mon_202612/24/img3.webp' },
            { attachurl: 'mon_202612/24/img4.gif' },
            { attachurl: 'mon_202612/24/logs.zip' },
          ],
        },
        // Duplicate tid should be skipped without bumping rank
        {
          tid: 48200001,
          fid: 7,
          forumname: '艾泽拉斯议事厅 &amp; 综合',
          subject: '重复条目',
          author: '重复作者',
          authorid: 10001,
        },
        {
          tid: 48200002,
          fid: 7,
          forumname: '大秘境集合石',
          subject: '匿名吐槽&#39;集合石&#39;奇遇',
          author: '#anony_8905635a3dc3a79511fc6217423df746',
          authorid: -1,
          lastposter: '#anony_8905635a3dc3a79511fc6217423df746',
          postdate: 1797501000,
          lastpost: 1797504000,
          replies: 142,
          type: 0,
        },
      ],
    },
    7
  );

  assert.equal(res.fid, 7);
  assert.equal(res.forumName, '艾泽拉斯议事厅 & 综合');
  assert.equal(res.totalRows, 2);
  assert.equal(res.threads.length, 2);

  const first = res.threads[0];
  assert.equal(first.tid, 48200001);
  assert.equal(first.hotRank, 1);
  assert.equal(first.forumName, '艾泽拉斯议事厅 & 综合');
  assert.equal(first.subject, '新团本首杀战报 & 职业排行');
  assert.equal(first.isDigest, true);
  assert.equal(first.isLocked, true);
  assert.equal(first.totalImageCount, 4);
  assert.deepEqual(first.previewImages, [
    'https://img.nga.cn/attachments/mon_202612/24/img1.jpg',
    'https://img.nga.cn/attachments/mon_202612/24/img2.png',
    'https://img.nga.cn/attachments/mon_202612/24/img3.webp',
  ]);

  const second = res.threads[1];
  assert.equal(second.tid, 48200002);
  assert.equal(second.hotRank, 2);
  assert.equal(second.forumName, '大秘境集合石');
  assert.equal(second.subject, "匿名吐槽'集合石'奇遇");
  assert.equal(second.author, '壬柯顾己蓝应 (匿名)');
  assert.equal(second.lastposter, '壬柯顾己蓝应 (匿名)');
  assert.equal(second.previewImages, undefined);
  assert.equal(second.totalImageCount, undefined);
});

test('parseThreadDetailPayload extracts hotReplies from OP.hotreply with author resolution, deduping, empty filtering, and absent fallback', () => {
  const detail = parseThreadDetailPayload({
    data: {
      __GLOBAL: { _ATTACH_BASE_VIEW: 'img.nga.cn/attachments' },
      __F: { fid: 7, name: '艾泽拉斯议事厅' },
      __T: { tid: 48300001, fid: 7, subject: '版本更新热议', author: '楼主本人', authorid: 100, replies: 50 },
      __U: {
        '100': { uid: 100, username: '楼主本人' },
        '201': { uid: 201, username: '高赞神评', avatar: 'http://img.nga.cn/avatars/201.jpg|.a', honor: '议事厅元老' },
        '202': { uid: 202, username: 'UID:202' },
      },
      __R: {
        '0': {
          pid: 0,
          tid: 48300001,
          fid: 7,
          lou: 0,
          authorid: 100,
          content: '感谢 [uid=202]热心数据党[/uid] 补充测试',
          postdate: '2026-12-24 10:00',
          hotreply: [
            {
              pid: 89100001,
              tid: 48300001,
              fid: 7,
              lou: 18,
              authorid: 201,
              content: '一针见血的总结 [s:ac:goodjob]',
              postdate: '2026-12-24 10:15',
              score: 128,
              attachs: {
                '0': { attachurl: 'mon_202612/24/hot.png', name: 'hot.png', type: 'img', size: 42 },
              },
            },
            // Duplicate pid should be ignored
            {
              pid: 89100001,
              tid: 48300001,
              fid: 7,
              lou: 18,
              authorid: 201,
              content: '重复热评',
              postdate: '2026-12-24 10:15',
              score: 128,
            },
            // Empty entry without content or attachs should be ignored
            {
              pid: 89100002,
              tid: 48300001,
              fid: 7,
              lou: 21,
              authorid: 202,
              content: '',
              postdate: '2026-12-24 10:18',
              score: 10,
            },
            // Author resolved via [uid=202] fallback from OP content
            {
              pid: 89100003,
              tid: 48300001,
              fid: 7,
              lou: 35,
              authorid: 202,
              content: '补一张实测伤害截图',
              postdate: '2026-12-24 10:30',
              score: 64,
            },
          ],
        },
      },
      __PAGE: 1,
      __ROWS: 51,
      __R__ROWS_PAGE: 20,
    },
  });

  assert.ok(detail.hotReplies);
  assert.equal(detail.hotReplies.length, 2);

  const hot1 = detail.hotReplies[0];
  assert.equal(hot1.pid, 89100001);
  assert.equal(hot1.lou, 18);
  assert.equal(hot1.score, 128);
  assert.equal(hot1.author, '高赞神评');
  assert.equal(hot1.avatar, 'https://img.nga.cn/avatars/201.jpg');
  assert.equal(hot1.authorGroup, '议事厅元老');
  assert.equal(hot1.attachs[0]?.url, 'https://img.nga.cn/attachments/mon_202612/24/hot.png');

  const hot2 = detail.hotReplies[1];
  assert.equal(hot2.pid, 89100003);
  assert.equal(hot2.lou, 35);
  assert.equal(hot2.score, 64);
  assert.equal(hot2.author, '热心数据党');

  // When hotreply / hotpost is absent, hotReplies must remain undefined
  const withoutHot = parseThreadDetailPayload({
    data: {
      __F: { fid: 7, name: '议事厅' },
      __T: { tid: 48300002, fid: 7, subject: '普通主题', author: '甲', authorid: 1, replies: 0 },
      __U: { '1': { uid: 1, username: '甲' } },
      __R: {
        '0': {
          pid: 0,
          tid: 48300002,
          fid: 7,
          lou: 0,
          authorid: 1,
          content: '没有热评的普通帖',
          postdate: '2026-12-24 11:00',
        },
      },
      __PAGE: 1,
      __ROWS: 1,
      __R__ROWS_PAGE: 20,
    },
  });
  assert.equal(withoutHot.hotReplies, undefined);

  // Also verify official app_api.php top-level `hot_post` extraction
  const appHot = parseAppApiThreadDetailPayload({
    fid: 7,
    forum_name: '艾泽拉斯议事厅',
    tsubject: '热评测试',
    tauthor: '楼主',
    tauthorid: 1,
    currentPage: 1,
    perPage: 20,
    totalPage: 1,
    vrows: 1,
    attachPrefix: 'https://img.nga.cn/attachments/',
    result: [
      {
        pid: 0,
        tid: 100,
        fid: 7,
        lou: 0,
        content: '主楼',
        postdate: '2026-12-24 10:00',
        author: { uid: 1, username: '楼主' },
      },
    ],
    hot_post: [
      {
        pid: 9001,
        tid: 100,
        fid: 7,
        lou: 4,
        vote_good: 45,
        content: '官方热评内容',
        postdate: '2026-12-24 11:00',
        author: { uid: 2, username: '高赞大佬' },
      },
      {
        pid: 9001,
        tid: 100,
        fid: 7,
        lou: 4,
        vote_good: 45,
        content: '重复热评',
        postdate: '2026-12-24 11:00',
        author: { uid: 2, username: '高赞大佬' },
      },
    ],
  });
  assert.equal(appHot.hotReplies?.length, 1);
  assert.equal(appHot.hotReplies?.[0].author, '高赞大佬');
  assert.equal(appHot.hotReplies?.[0].score, 45);
  assert.equal(appHot.hotReplies?.[0].recommend, 45);
});

test('parseMissionClaimPayload & summarizeCheckInRewards parse mission outcomes and compute copper/N-coin deltas', () => {
  const okItem = parseMissionClaimPayload({ data: { '0': '签到任务已完成' } }, 2, '每日签到铜币');
  assert.equal(okItem.claimed, true);
  assert.equal(okItem.alreadyCompleted, false);

  const dupItem = parseMissionClaimPayload(
    { error: ['今天已经完成此任务'] },
    131,
    'APP 签到任务'
  );
  assert.equal(dupItem.claimed, false);
  assert.equal(dupItem.alreadyCompleted, true);

  const summaryDelta = summarizeCheckInRewards(
    [okItem, dupItem],
    { continued: 7, sum: 31, lastTime: 1000, checkedInToday: false, moneyCopper: 1300, moneyN: 2 },
    { continued: 8, sum: 32, lastTime: 2000, checkedInToday: true, moneyCopper: 1330, moneyN: 3 }
  );
  assert.equal(summaryDelta.copperDelta, 30);
  assert.equal(summaryDelta.moneyNDelta, 1);
  assert.equal(summaryDelta.summaryText, '已领签到奖励：+30 铜币 · +1 N币');

  const summaryAlready = summarizeCheckInRewards(
    [dupItem],
    { continued: 8, sum: 32, lastTime: 2000, checkedInToday: true, moneyCopper: 1330, moneyN: 3 },
    { continued: 8, sum: 32, lastTime: 2000, checkedInToday: true, moneyCopper: 1330, moneyN: 3 }
  );
  assert.equal(summaryAlready.claimedCount, 0);
  assert.equal(summaryAlready.summaryText, '今日签到任务奖励已领取');
});

type HotTestThreadItem = Parameters<typeof computeBoardThreadHotScore>[0];

function makeHotTestThread(overrides: Partial<HotTestThreadItem> & { tid: number }): HotTestThreadItem {
  const fid = overrides.fid ?? 7;
  const postdate = overrides.postdate ?? 1_800_000_000;
  const base = parseThreadListPayload(
    {
      data: {
        __F: { fid, name: overrides.forumName ?? '艾泽拉斯议事厅' },
        __T: {
          '0': {
            tid: overrides.tid,
            fid,
            subject: overrides.subject ?? `测试热帖 #${overrides.tid}`,
            author: overrides.author ?? '测试坛友',
            authorid: 1001,
            postdate,
            lastpost: overrides.lastpost ?? postdate,
            lastposter: overrides.lastposter ?? '最后回复者',
            replies: overrides.replies ?? 10,
            recommend: overrides.recommend ?? 0,
            type: 0,
          },
        },
      },
    },
    fid
  ).threads[0];
  return {
    ...base,
    ...overrides,
  };
}

test('rankBoardHotThreads enforces strict rolling 24h (days=1) window and deduplicates across official & board pools', () => {
  const nowSec = 1_800_000_000;

  // Verify hot score formula: replies * 2.2 + recommend * 1.2 + (inOfficialHot ? 10 : 0)
  const sample = makeHotTestThread({ tid: 50000, replies: 50, recommend: 10 });
  assert.ok(Math.abs(computeBoardThreadHotScore(sample, false) - (50 * 2.2 + 10 * 1.2)) < 1e-6);
  assert.ok(Math.abs(computeBoardThreadHotScore(sample, true) - (50 * 2.2 + 10 * 1.2 + 10)) < 1e-6);

  const officialHotPool = [
    // Yesterday 27h-old official hot thread (even with high replies & recent lastpost) must be excluded
    makeHotTestThread({
      tid: 50001,
      subject: '昨日27小时前高回复旧帖',
      postdate: nowSec - 27 * 3600,
      lastpost: nowSec - 1 * 3600,
      replies: 950,
      recommend: 220,
      hotRank: 1,
    }),
    // 18h-old thread present in both pools (higher recommend here, fewer previewImages)
    makeHotTestThread({
      tid: 50002,
      subject: '18小时前双池重合热帖',
      postdate: nowSec - 18 * 3600,
      lastpost: nowSec - 2 * 3600,
      replies: 120,
      recommend: 45,
      previewImages: ['https://img.nga.cn/attachments/mon_202612/26/a.jpg'],
      totalImageCount: 1,
      hotRank: 4,
    }),
  ];

  const regularBoardPool = [
    // Duplicate tid=50002 with higher replies and richer previewImages
    makeHotTestThread({
      tid: 50002,
      subject: '18小时前双池重合热帖',
      postdate: nowSec - 18 * 3600,
      lastpost: nowSec - 300,
      replies: 148,
      recommend: 30,
      previewImages: [
        'https://img.nga.cn/attachments/mon_202612/26/a.jpg',
        'https://img.nga.cn/attachments/mon_202612/26/b.jpg',
        'https://img.nga.cn/attachments/mon_202612/26/c.jpg',
      ],
      totalImageCount: 4,
    }),
    // 5h-old regular board thread
    makeHotTestThread({
      tid: 50003,
      subject: '5小时前版面新热帖',
      postdate: nowSec - 5 * 3600,
      lastpost: nowSec - 600,
      replies: 60,
      recommend: 15,
    }),
  ];

  const ranked = rankBoardHotThreads({
    pools: [
      { threads: officialHotPool, isOfficialHot: true },
      { threads: regularBoardPool, isOfficialHot: false },
    ],
    days: 1,
    nowSec,
  });

  assert.equal(ranked.windowMatch, 'created');
  assert.deepEqual(
    ranked.threads.map((t) => t.tid),
    [50002, 50003]
  );
  assert.deepEqual(
    ranked.threads.map((t) => t.hotRank),
    [1, 2]
  );
  assert.equal(ranked.threads[0].replies, 148);
  assert.equal(ranked.threads[0].recommend, 45);
  assert.deepEqual(ranked.threads[0].previewImages, [
    'https://img.nga.cn/attachments/mon_202612/26/a.jpg',
    'https://img.nga.cn/attachments/mon_202612/26/b.jpg',
    'https://img.nga.cn/attachments/mon_202612/26/c.jpg',
  ]);
});

test('rankBoardHotThreads excludes isTopped, isCollection, and excludedTids across merged pools', () => {
  const nowSec = 1_800_000_000;

  // Simulate app_api official hot pool lacking board isTopped / isCollection flags
  const officialHot = parseBoardHotThreadsPayload(
    {
      code: 0,
      result: [
        {
          tid: 60001,
          fid: 7,
          subject: '版务置顶公告（官方热榜未带置顶位）',
          author: '版主甲',
          authorid: 1,
          postdate: nowSec - 3 * 3600,
          lastpost: nowSec - 300,
          replies: 500,
          recommend: 80,
          type: 0,
        },
        {
          tid: 60002,
          fid: 7,
          subject: '攻略合集入口（官方热榜未带合集位）',
          author: '版主乙',
          authorid: 2,
          postdate: nowSec - 4 * 3600,
          lastpost: nowSec - 400,
          replies: 420,
          recommend: 60,
          type: 0,
        },
        {
          tid: 60003,
          fid: 7,
          subject: '子版面镜像贴 mirrorId',
          author: '系统',
          authorid: 3,
          postdate: nowSec - 2 * 3600,
          lastpost: nowSec - 200,
          replies: 310,
          recommend: 40,
          type: 0,
        },
      ],
    },
    7
  ).threads;

  const boardThreads = [
    makeHotTestThread({
      tid: 60001,
      isTopped: true,
      postdate: nowSec - 3 * 3600,
      lastpost: nowSec - 300,
      replies: 505,
    }),
    makeHotTestThread({
      tid: 60002,
      isCollection: true,
      postdate: nowSec - 4 * 3600,
      lastpost: nowSec - 400,
      replies: 425,
    }),
    // Reverse order check: first seen with isCollection=true, later seen without flag
    makeHotTestThread({
      tid: 60004,
      isCollection: true,
      postdate: nowSec - 5 * 3600,
      lastpost: nowSec - 500,
      replies: 280,
    }),
    makeHotTestThread({
      tid: 60005,
      subject: '正常24小时玩家讨论热帖',
      postdate: nowSec - 6 * 3600,
      lastpost: nowSec - 600,
      replies: 96,
      recommend: 18,
    }),
  ];

  const extraPool = [
    makeHotTestThread({
      tid: 60004,
      isCollection: false,
      postdate: nowSec - 5 * 3600,
      lastpost: nowSec - 450,
      replies: 290,
    }),
  ];

  const ranked = rankBoardHotThreads({
    pools: [
      { threads: officialHot, isOfficialHot: true },
      { threads: boardThreads, isOfficialHot: false },
      { threads: extraPool, isOfficialHot: false },
    ],
    days: 1,
    excludedTids: new Set([60003]),
    nowSec,
  });

  assert.equal(ranked.windowMatch, 'created');
  assert.deepEqual(
    ranked.threads.map((t) => t.tid),
    [60005]
  );
  assert.equal(ranked.threads[0].hotRank, 1);
});

test('rankBoardHotThreads recovers when official hot pool is empty and ranks rolling 1d / 3d / 7d windows accurately', () => {
  const nowSec = 1_800_000_000;
  const fid = 859; // 鸣潮 (official hot endpoint may return [])

  const postdateDescPool = [
    // 6h old -> score = 80 * 2.2 + 20 * 1.2 = 200
    makeHotTestThread({
      tid: 70001,
      fid,
      forumName: '鸣潮',
      postdate: nowSec - 6 * 3600,
      lastpost: nowSec - 1800,
      replies: 80,
      recommend: 20,
    }),
    // 14h old -> score = 150 * 2.2 + 10 * 1.2 = 342
    makeHotTestThread({
      tid: 70002,
      fid,
      forumName: '鸣潮',
      postdate: nowSec - 14 * 3600,
      lastpost: nowSec - 3600,
      replies: 150,
      recommend: 10,
    }),
  ];

  const lastpostDescPool = [
    // 48h (2d) old -> score = 260 * 2.2 + 50 * 1.2 = 632
    makeHotTestThread({
      tid: 70003,
      fid,
      forumName: '鸣潮',
      postdate: nowSec - 48 * 3600,
      lastpost: nowSec - 2 * 3600,
      replies: 260,
      recommend: 50,
    }),
    // 5d old -> score = 400 * 2.2 + 80 * 1.2 = 976
    makeHotTestThread({
      tid: 70004,
      fid,
      forumName: '鸣潮',
      postdate: nowSec - 5 * 86400,
      lastpost: nowSec - 3 * 3600,
      replies: 400,
      recommend: 80,
    }),
    // 9d old -> outside even 7d window
    makeHotTestThread({
      tid: 70005,
      fid,
      forumName: '鸣潮',
      postdate: nowSec - 9 * 86400,
      lastpost: nowSec - 4 * 3600,
      replies: 999,
      recommend: 300,
    }),
  ];

  const pools = [
    { threads: [], isOfficialHot: true },
    { threads: postdateDescPool, isOfficialHot: false },
    { threads: lastpostDescPool, isOfficialHot: false },
  ];

  const hot24h = rankBoardHotThreads({ pools, days: 1, nowSec });
  assert.equal(hot24h.windowMatch, 'created');
  assert.deepEqual(
    hot24h.threads.map((t) => t.tid),
    [70002, 70001]
  );
  assert.deepEqual(
    hot24h.threads.map((t) => t.hotRank),
    [1, 2]
  );

  const hot3d = rankBoardHotThreads({ pools, days: 3, nowSec });
  assert.equal(hot3d.windowMatch, 'created');
  assert.deepEqual(
    hot3d.threads.map((t) => t.tid),
    [70003, 70002, 70001]
  );
  assert.deepEqual(
    hot3d.threads.map((t) => t.hotRank),
    [1, 2, 3]
  );

  const hot7d = rankBoardHotThreads({ pools, days: 7, nowSec });
  assert.equal(hot7d.windowMatch, 'created');
  assert.deepEqual(
    hot7d.threads.map((t) => t.tid),
    [70004, 70003, 70002, 70001]
  );
  assert.deepEqual(
    hot7d.threads.map((t) => t.hotRank),
    [1, 2, 3, 4]
  );
});

test('rankBoardHotThreads falls back gracefully to active replies and all engaged threads on quiet boards', () => {
  const nowSec = 1_800_000_000;

  // Case A: 0 threads created within 24h, but 2 threads received replies within 24h -> windowMatch === 'active'
  const activeFallback = rankBoardHotThreads({
    pools: [
      {
        threads: [
          makeHotTestThread({
            tid: 80001,
            postdate: nowSec - 3 * 86400,
            lastpost: nowSec - 4 * 3600,
            replies: 45,
            recommend: 8,
          }),
          makeHotTestThread({
            tid: 80002,
            postdate: nowSec - 5 * 86400,
            lastpost: nowSec - 10 * 3600,
            replies: 110,
            recommend: 15,
          }),
          // Older than 24h on both postdate and lastpost -> excluded when 'active' matches exist
          makeHotTestThread({
            tid: 80003,
            postdate: nowSec - 8 * 86400,
            lastpost: nowSec - 40 * 3600,
            replies: 500,
            recommend: 60,
          }),
        ],
      },
    ],
    days: 1,
    nowSec,
  });

  assert.equal(activeFallback.windowMatch, 'active');
  assert.deepEqual(
    activeFallback.threads.map((t) => t.tid),
    [80002, 80001]
  );
  assert.deepEqual(
    activeFallback.threads.map((t) => t.hotRank),
    [1, 2]
  );

  // Case B: All threads have both postdate and lastpost older than window -> windowMatch === 'all'
  const allFallback = rankBoardHotThreads({
    pools: [
      {
        threads: [
          makeHotTestThread({
            tid: 90001,
            postdate: nowSec - 15 * 86400,
            lastpost: nowSec - 10 * 86400,
            replies: 32,
            recommend: 6,
          }),
          makeHotTestThread({
            tid: 90002,
            postdate: nowSec - 20 * 86400,
            lastpost: nowSec - 12 * 86400,
            replies: 95,
            recommend: 20,
          }),
        ],
      },
    ],
    days: 1,
    nowSec,
  });

  assert.equal(allFallback.windowMatch, 'all');
  assert.deepEqual(
    allFallback.threads.map((t) => t.tid),
    [90002, 90001]
  );
  assert.deepEqual(
    allFallback.threads.map((t) => t.hotRank),
    [1, 2]
  );
});

test('formatThreadRowTime switches cleanly between lastpost reply time and postdate creation time', () => {
  const nowMs = 1_800_000_000 * 1000;
  // Thread created 2 hours ago, replied 10 seconds ago (fid=428 新帖 scenario)
  const item = {
    postdate: 1_800_000_000 - 2 * 3600,
    lastpost: 1_800_000_000 - 10,
  };

  assert.equal(formatThreadRowTime(item, 'lastpost', nowMs), '刚刚');
  assert.equal(formatThreadRowTime(item, 'postdate', nowMs), '2小时前 发布');
  assert.equal(formatThreadRowTime(item, undefined, nowMs), '刚刚');

  // Fallback when one timestamp is missing, zero, or string "0"
  assert.equal(
    formatThreadRowTime({ postdate: 0, lastpost: 1_800_000_000 - 300 }, 'postdate', nowMs),
    '5分钟前 发布'
  );
  assert.equal(
    formatThreadRowTime({ postdate: '0', lastpost: 1_800_000_000 - 300 }, 'postdate', nowMs),
    '5分钟前 发布'
  );
  assert.equal(
    formatThreadRowTime({ postdate: 1_800_000_000 - 900, lastpost: '0' }, 'lastpost', nowMs),
    '15分钟前'
  );
  assert.equal(formatThreadRowTime({ postdate: 0, lastpost: 0 }, 'postdate', nowMs), '');
  assert.equal(formatThreadRowTime({ postdate: '   ', lastpost: '0' }, 'postdate', nowMs), '');
  assert.equal(formatThreadRowTime({ postdate: 0, lastpost: 0 }, 'lastpost', nowMs), '');

  // Slight negative clock skew (phone 5s behind NGA server) must still render '刚刚' instead of MM-DD HH:mm
  assert.equal(formatNgaTime(1_800_000_005, nowMs), '刚刚');
  assert.equal(
    formatThreadRowTime({ postdate: 1_800_000_008, lastpost: 1_800_000_008 }, 'postdate', nowMs),
    '刚刚 发布'
  );
});

test('parseToppedTopicIds & parseThreadListPayload detect multi-ID topped_topic, deduplicate active stickies, and handle collections & forum mirrors accurately', () => {
  assert.deepEqual(parseToppedTopicIds(47616854), [47616854]);
  assert.deepEqual(parseToppedTopicIds('47616854, 48028065 47616854'), [47616854, 48028065]);
  assert.deepEqual(parseToppedTopicIds(['101', 202, '']), [101, 202]);
  assert.deepEqual(parseToppedTopicIds({ '0': 301, '1': '402, 503' }), [301, 402, 503]);
  assert.deepEqual(parseToppedTopicIds(null), []);

  // Verify _SFID decoding in parseTitleFont (e.g. fid=428 测试阶段游戏讨论区 -> sfid=822)
  const mirrorFont = parseTitleFont('AwAAAzYBAAAAIA');
  assert.equal(mirrorFont.sfid, 822);
  assert.equal(mirrorFont.bold, true);

  // Simulate real fid=428 / fid=854 page-1 payload:
  // - __F.topped_topic is header topic 47616854 (not in __T)
  // - Row 0 (tid=48028065) is a board-pinned sticky thread with icon:0 ahead of normal index rows
  // - Row 1 (tid=48143544) is a hidden stub (icon:0, postdate:0) -> must NOT be marked topped
  // - Row 2 & 3 are normal forum-index rows (no `icon` field)
  // - Duplicate of tid=48028065 inside forum-index rows -> must be deduplicated cleanly
  // - Red+Bold thread with topic_misc_var: { "1": 33 } -> must NOT be falsely classified as isCollection
  // - Subforum mirror row (tid=29182246, type=2097152, topic_misc="AwAAAzYBAAAAIA") -> isForumMirror=true, mirrorFid=822
  // - Trailing bottom-recommended row (icon:0 AFTER firstNormalIdx) -> must NOT be marked topped
  const boardPayload = {
    data: {
      __ROWS: 1200,
      __T__ROWS_PAGE: 35,
      __F: {
        fid: 428,
        name: '手机 网页游戏综合讨论',
        topped_topic: '47616854',
      },
      __T: [
        {
          tid: 48028065,
          fid: 428,
          icon: 0,
          topic_misc: 'AQAAACI',
          subject: '[新闻搬运] 2026年11月份国产网络游戏审批信息',
          author: 'PolygonPanda',
          authorid: 63146818,
          postdate: 1796257810,
          lastpost: 1796257810,
          replies: 0,
          recommend: 10,
          type: 134217728,
        },
        {
          tid: 48143544,
          fid: 428,
          icon: 0,
          subject: '帐号权限不足',
          author: '',
          authorid: 0,
          postdate: 0,
          lastpost: 0,
          replies: 0,
          type: 0,
        },
        {
          tid: 29182246,
          fid: 635,
          topic_misc: 'AwAAAzYBAAAAIA',
          topic_misc_var: { '1': 32, '3': 822 },
          parent: { '0': 635, '2': '版面镜像' },
          subject: '测试阶段游戏讨论区',
          author: 'admin',
          authorid: 1,
          postdate: 1635406101,
          lastpost: 1798386008,
          replies: 0,
          type: 2097152,
        },
        {
          tid: 48183574,
          fid: 428,
          topic_misc_var: { '1': 33 },
          subject: '[红粗标题] 七麦和iOS畅销榜科普',
          author: '摸鱼到天亮',
          authorid: 67399223,
          postdate: 1798382534,
          lastpost: 1798384461,
          replies: 12,
          type: 8192,
        },
        // Duplicate active sticky in Phase 2 index should be deduplicated
        {
          tid: 48028065,
          fid: 428,
          subject: '[新闻搬运] 2026年11月份国产网络游戏审批信息',
          author: 'PolygonPanda',
          authorid: 63146818,
          postdate: 1796257810,
          lastpost: 1796257810,
          replies: 0,
          type: 134217728,
        },
        {
          tid: 48151589,
          fid: 428,
          icon: 0,
          subject: '回归邀请集中楼',
          author: '版务',
          authorid: 100,
          postdate: 1797905325,
          lastpost: 1798364629,
          replies: 55,
          recommend: 10,
          type: 0,
        },
      ],
    },
  };

  const parsedBoard = parseThreadListPayload(boardPayload, 428, { detectLeadingStickies: true });
  assert.deepEqual(parsedBoard.toppedTids, [47616854, 48028065]);
  // 6 input rows -> 5 deduplicated output rows
  assert.equal(parsedBoard.threads.length, 5);
  assert.equal(parsedBoard.threads[0].isTopped, true);
  assert.equal(parsedBoard.threads[1].isTopped, false);
  // Mirror row
  assert.equal(parsedBoard.threads[2].isForumMirror, true);
  assert.equal(parsedBoard.threads[2].mirrorFid, 822);
  assert.equal(parsedBoard.threads[2].forumName, undefined);
  // Red+bold row must NOT be falsely marked isCollection
  assert.equal(parsedBoard.threads[3].isCollection, false);
  // Trailing bottom-recommended row must NOT be marked topped
  assert.equal(parsedBoard.threads[4].isTopped, false);

  // Login-gated board where page 1 has [1 sticky + permission stubs only] must still detect sticky
  const gatedBoard = parseThreadListPayload(
    {
      data: {
        __F: { fid: 843, name: '国际新闻' },
        __T: [
          { tid: 9001, fid: 843, icon: 0, subject: '版规置顶', author: '版主', authorid: 1, postdate: 1790000000, lastpost: 1790000000 },
          { tid: 9002, fid: 843, icon: 0, subject: '未登录', author: '', authorid: 0, postdate: 0, lastpost: 0 },
        ],
      },
    },
    843,
    { detectLeadingStickies: true }
  );
  assert.equal(gatedBoard.threads[0].isTopped, true);
  assert.equal(gatedBoard.threads[1].isTopped, false);

  // Multi-reply searchpost=1 rows for the same tid with distinct __P.pid must NOT be collapsed
  const myReplies = parseThreadListPayload(
    {
      data: {
        __T: [
          { tid: 777, fid: 7, subject: '同一主题', author: '甲', authorid: 1, postdate: 100, __P: { pid: 1001, content: '第一条回复', postdate: 110 } },
          { tid: 777, fid: 7, subject: '同一主题', author: '甲', authorid: 1, postdate: 100, __P: { pid: 1002, content: '第二条回复', postdate: 120 } },
        ],
      },
    },
    0,
    { detectLeadingStickies: false }
  );
  assert.equal(myReplies.threads.length, 2);

  // When detectLeadingStickies is false (e.g. favorites / user threads / search), only explicit topped_topic matches
  const parsedNonBoard = parseThreadListPayload(boardPayload, 0, { detectLeadingStickies: false });
  assert.deepEqual(parsedNonBoard.toppedTids, [47616854]);
  assert.equal(parsedNonBoard.threads[0].isTopped, false);

  // Verify hot thread ranking excludes leading board stickies, forum mirrors, AND permission-denied stubs
  const hotRanked = rankBoardHotThreads({
    pools: [{ threads: parsedBoard.threads, isOfficialHot: false }],
    days: 7,
    excludedTids: parsedBoard.toppedTids,
    nowSec: 1798385000,
  });
  assert.equal(hotRanked.threads.some((t) => t.tid === 48028065), false);
  assert.equal(hotRanked.threads.some((t) => t.tid === 29182246), false);
  assert.equal(hotRanked.threads.some((t) => t.tid === 48143544), false);
});

function collectBbNodes(nodes: BbNode[]): BbNode[] {
  const out: BbNode[] = [];
  const walk = (list: BbNode[]) => {
    for (const node of list) {
      out.push(node);
      if ('children' in node && Array.isArray(node.children)) {
        walk(node.children);
      } else if (node.type === 'list') {
        for (const item of node.items) walk(item);
      } else if (node.type === 'table') {
        for (const row of node.rows) {
          for (const cell of row) walk(cell.children);
        }
      }
    }
  };
  walk(nodes);
  return out;
}

function assertNoLoneSurrogates(text: string): void {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      assert.ok(
        next >= 0xdc00 && next <= 0xdfff,
        `Found lone high surrogate at index ${i} in "${text}"`
      );
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      assert.fail(`Found lone low surrogate at index ${i} in "${text}"`);
    }
  }
  assert.doesNotThrow(() => encodeURIComponent(text));
}

function extractGroovyBlockBodyForTest(source: string, blockName: string): string | null {
  const re = new RegExp(`\\b${blockName}\\s*\\{`, 'g');
  const m = re.exec(source);
  if (!m) return null;
  const openBrace = m.index + m[0].length - 1;
  let depth = 1;
  let i = openBrace + 1;
  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    i += 1;
  }
  return depth === 0 ? source.slice(openBrace + 1, i - 1) : null;
}

test('v1.5.0 extractApiError treats __MESSAGE[3]===200 success payloads as non-errors and extracts nested non-200 errors', () => {
  // HTTP-style 200 success messages must NOT be misclassified as errors
  assert.equal(
    extractApiError({
      data: {
        __MESSAGE: { '0': '提示信息', '1': '发帖完毕', '3': 200, '6': 48123456 },
      },
    }),
    null
  );
  assert.equal(
    extractApiError({
      data: {
        __MESSAGE: { '0': '提示信息', '1': '操作成功', '3': '200' },
      },
    }),
    null
  );
  assert.equal(
    extractApiError({
      data: {
        __MESSAGE: { '0': '提示信息', '1': '已受理', '3': 200 },
        tid: 48123456,
      },
    }),
    null
  );
  assert.equal(
    extractApiError({
      data: {
        __MESSAGE: { '0': '提示信息', '1': '已记录', '3': 200, '7': 89001122 },
      },
    }),
    null
  );

  // Explicit failure hints must still be reported even when __MESSAGE['3'] === 200 or IDs are echoed
  const intervalErr = extractApiError({
    data: {
      __MESSAGE: { '0': '提示信息', '1': '发帖间隔过短，请稍后再试', '3': 200, '6': 48123456 },
    },
  });
  assert.ok(intervalErr);
  assert.equal(intervalErr.isAuthError, false);
  assert.ok(intervalErr.message.includes('间隔过短'));

  // Non-200 __MESSAGE['3'] error codes and auth classification
  const permErr = extractApiError({
    data: {
      __MESSAGE: { '0': '提示信息', '1': '你没有权限访问该版面', '3': 403 },
    },
  });
  assert.ok(permErr);
  assert.equal(permErr.code, 403);
  assert.equal(permErr.isAuthError, false);
  assert.equal(permErr.message, '你没有权限访问该版面');

  const authMsgErr = extractApiError({
    data: {
      __MESSAGE: { '0': '提示信息', '1': '你必须先登录', '3': 2048 },
    },
  });
  assert.ok(authMsgErr);
  assert.equal(authMsgErr.code, 2048);
  assert.equal(authMsgErr.isAuthError, true);

  // Nested error objects, numeric error code extraction, and HTML entity decoding
  const nestedCodeErr = extractApiError({
    error: { '0': '39:版面不存在' },
  });
  assert.ok(nestedCodeErr);
  assert.equal(nestedCodeErr.code, 39);
  assert.equal(nestedCodeErr.isAuthError, false);
  assert.equal(nestedCodeErr.message, '39:版面不存在');

  const nestedAuthErr = extractApiError({
    error: { '0': 14, '1': '登录已失效 &amp; 请重新登录' },
  });
  assert.ok(nestedAuthErr);
  assert.equal(nestedAuthErr.code, 14);
  assert.equal(nestedAuthErr.isAuthError, true);
  assert.equal(nestedAuthErr.message, '登录已失效 & 请重新登录');

  const topCodeErr = extractApiError({ code: 5, msg: '签名错误' });
  assert.ok(topCodeErr);
  assert.equal(topCodeErr.code, 5);
  assert.equal(topCodeErr.message, '签名错误');

  // Unrecognized __MESSAGE['1'] without success wording or business payload fails closed as error
  const unknownMsgErr = extractApiError({
    data: { __MESSAGE: { '1': '服务端返回未识别提示' } },
  });
  assert.ok(unknownMsgErr);
  assert.equal(unknownMsgErr.message, '服务端返回未识别提示');
});

test('v1.5.0 parseBbCode & bbCodeToPlainPreview resist ReDoS on deeply nested and malformed inputs', () => {
  const deepQuotes = `${'[quote]'.repeat(80)}核心正文${'[/quote]'.repeat(80)}`;
  const unclosedBb = `${'[b][color=red][url=https://bbs.nga.cn/read.php?tid=1]'.repeat(1200)}尾部内容`;
  const malformedHtml = `${'<span '.repeat(3000)}</span>安全尾部`;
  const unclosedHtml = `${'<span '.repeat(3000)}未闭合尾部`;
  const repeatedShortHeadings = `${'[h]'.repeat(3000)}普通文本`;
  const repeatedReplyPrefixes = `${'Reply to [pid=1]Reply[/pid] Post by [uid=1]'.repeat(1500)}[/uid]`;

  const start = performance.now();
  const deepNodes = parseBbCode(deepQuotes);
  const unclosedNodes = parseBbCode(unclosedBb);
  const htmlNodes = parseBbCode(malformedHtml);
  const unclosedHtmlNodes = parseBbCode(unclosedHtml);
  const headingNodes = parseBbCode(repeatedShortHeadings);
  const preview1 = bbCodeToPlainPreview(deepQuotes);
  const preview2 = bbCodeToPlainPreview(repeatedReplyPrefixes);
  const elapsedMs = performance.now() - start;

  assert.ok(elapsedMs < 300, `Expected linear-time parsing (<300ms), took ${elapsedMs.toFixed(1)}ms`);
  assert.ok(JSON.stringify(deepNodes).includes('核心正文'));
  assert.ok(JSON.stringify(unclosedNodes).includes('尾部内容'));
  assert.ok(JSON.stringify(htmlNodes).includes('安全尾部'));
  assert.ok(JSON.stringify(unclosedHtmlNodes).includes('未闭合尾部'));
  assert.ok(JSON.stringify(headingNodes).includes('普通文本'));
  assert.equal(preview1, '');
  assert.ok(preview2.length <= 121);
});

test('v1.5.0 parseBbCode & bbCodeToPlainPreview keep 1:1 index alignment with Turkish capital İ (U+0130)', () => {
  const sample =
    'İİİİstanbul ' +
    '[code]<span class="red">exact_code</span>[/code] ' +
    '[h]标题内容[/h] ' +
    '[b]加粗文本[/b] ' +
    '[table][tr][td]单元格1[/td][/tr][/table] ' +
    '[list][*]列表项A[/list]';

  const nodes = parseBbCode(sample);
  const all = collectBbNodes(nodes);

  const codeNode = all.find((n): n is Extract<BbNode, { type: 'code' }> => n.type === 'code');
  assert.ok(codeNode);
  assert.equal(codeNode.code, '<span class="red">exact_code</span>');

  const headingNode = all.find((n): n is Extract<BbNode, { type: 'heading' }> => n.type === 'heading');
  assert.ok(headingNode);
  assert.equal(
    headingNode.children.map((c) => (c.type === 'text' ? c.text : '')).join(''),
    '标题内容'
  );

  const boldNode = all.find((n): n is Extract<BbNode, { type: 'bold' }> => n.type === 'bold');
  assert.ok(boldNode);
  assert.equal(
    boldNode.children.map((c) => (c.type === 'text' ? c.text : '')).join(''),
    '加粗文本'
  );

  const tableNode = all.find((n): n is Extract<BbNode, { type: 'table' }> => n.type === 'table');
  assert.ok(tableNode);
  assert.equal(
    tableNode.rows[0]?.[0]?.children.map((c) => (c.type === 'text' ? c.text : '')).join(''),
    '单元格1'
  );

  const listNode = all.find((n): n is Extract<BbNode, { type: 'list' }> => n.type === 'list');
  assert.ok(listNode);
  assert.equal(
    listNode.items[0]?.map((c) => (c.type === 'text' ? c.text : '')).join(''),
    '列表项A'
  );

  const preview = bbCodeToPlainPreview(
    'İİİ前缀 [quote]被省略引用[/quote] [img]./mon_202612/06/a.jpg[/img] 正常尾文'
  );
  assert.equal(preview, 'İİİ前缀 [图片] 正常尾文');
});

test('v1.5.0 parseBbCode blocks placeholder/nonce spoofing and ignores reply headers inside [code]', () => {
  const fakeTokens = '\uE000NGACODE_0\uE001 __NGA_CODE_0__ [replyheader]spoofed[/replyheader]';
  const input = `${fakeTokens} [code]real_secret_code()[/code] <pre>[code]nested_code[/code]</pre>`;
  const nodes = parseBbCode(input);
  const all = collectBbNodes(nodes);

  const textJoined = all
    .filter((n): n is Extract<BbNode, { type: 'text' }> => n.type === 'text')
    .map((n) => n.text)
    .join('');
  assert.ok(textJoined.includes('\uE000NGACODE_0\uE001'));
  assert.ok(textJoined.includes('__NGA_CODE_0__'));
  assert.ok(textJoined.includes('[replyheader]spoofed[/replyheader]'));
  assert.equal(textJoined.includes('real_secret_code()'), false);

  const codeNodes = all.filter((n): n is Extract<BbNode, { type: 'code' }> => n.type === 'code');
  assert.ok(codeNodes.some((n) => n.code === 'real_secret_code()'));
  assert.ok(JSON.stringify(nodes).includes('nested_code'));
  // Ensure no internal random nonce leaked after restoring nested code blocks
  const serializedWithoutFake = JSON.stringify(nodes).replaceAll('\uE000NGACODE_0\uE001', '');
  assert.equal(serializedWithoutFake.includes('NGACODE_'), false);

  // Reply header syntax inside [code] must remain literal code, never parsed as replyHeader
  const codeReplyNodes = parseBbCode(
    '[code][b]Reply to [pid=123,456,1]Reply[/pid] Post by [uid=789]Tester[/uid] (2026-12-01 12:00)[/b][/code]'
  );
  assert.equal(codeReplyNodes.length, 1);
  assert.equal(codeReplyNodes[0]?.type, 'code');
  assert.equal(
    collectBbNodes(codeReplyNodes).some((n) => n.type === 'replyHeader'),
    false
  );
});

test('v1.5.0 parseBbCode blocks dangerous protocols (javascript:, data:, file:, traversal) while preserving safe links', () => {
  const malicious = [
    '[url=javascript:alert(1)]点击领奖[/url]',
    '[url]javascript:alert(2)[/url]',
    '[url=JaVaScRiPt:alert(3)]大小写绕过[/url]',
    '[url=data:text/html,<script>alert(1)</script>]数据载荷[/url]',
    '[url=file:///etc/passwd]本地文件[/url]',
    '[url=/../etc/passwd]路径遍历[/url]',
    '[url=/%2e%2e/secret]编码遍历[/url]',
    '<a href="javascript:void(0)">HTML链接</a>',
    '[img]javascript:alert(1)[/img]',
    '[img]data:image/svg+xml;base64,PHN2Zz4=[/img]',
    '[img]file:///sdcard/secret.png[/img]',
    '[flash]javascript:alert(1)[/flash]',
  ].join(' ');

  const maliciousNodes = collectBbNodes(parseBbCode(malicious));
  assert.equal(
    maliciousNodes.some((n) => n.type === 'url'),
    false,
    'Dangerous protocols must never produce clickable url nodes'
  );
  assert.equal(
    maliciousNodes.some((n) => n.type === 'img'),
    false,
    'Dangerous protocols must never produce img nodes'
  );
  const plainText = maliciousNodes
    .filter((n): n is Extract<BbNode, { type: 'text' }> => n.type === 'text')
    .map((n) => n.text)
    .join(' ');
  assert.ok(plainText.includes('点击领奖'));
  assert.ok(plainText.includes('HTML链接'));

  // Legitimate HTTPS & safe relative NGA links continue to render as url nodes
  const safeNodes = collectBbNodes(
    parseBbCode('[url=https://bbs.nga.cn/read.php?tid=48000001]官方贴[/url] [url=/read.php?tid=48000002]相对贴[/url]')
  ).filter((n): n is Extract<BbNode, { type: 'url' }> => n.type === 'url');
  assert.equal(safeNodes.length, 2);
  assert.equal(safeNodes[0].href, 'https://bbs.nga.cn/read.php?tid=48000001');
  assert.equal(safeNodes[1].href, '/read.php?tid=48000002');
});

test('v1.5.0 bbCodeToPlainPreview truncates surrogate-pair Emoji cleanly without lone surrogates', () => {
  const emojiText = '测试😀😁😂😃😄😅😆';

  const cut3 = bbCodeToPlainPreview(emojiText, 3);
  assertNoLoneSurrogates(cut3);
  assert.equal(cut3, '测试😀…');
  assert.equal(Array.from(cut3).length, 4);

  const cut5 = bbCodeToPlainPreview(emojiText, 5);
  assertNoLoneSurrogates(cut5);
  assert.equal(cut5, '测试😀😁😂…');
  assert.equal(Array.from(cut5).length, 6);

  const pureEmojiCut = bbCodeToPlainPreview('🚀🎉🔥🌟✨', 2);
  assertNoLoneSurrogates(pureEmojiCut);
  assert.equal(pureEmojiCut, '🚀🎉…');

  const untouched = bbCodeToPlainPreview('😀😁', 5);
  assertNoLoneSurrogates(untouched);
  assert.equal(untouched, '😀😁');
});

test('v1.5.0 smiles.ts and normalizeBbColor block prototype-chain pollution lookups', () => {
  const protoPayloads = [
    'toString',
    '__proto__',
    'constructor',
    'valueOf',
    'hasOwnProperty',
    '0:toString',
    'ac:toString',
    'ac:__proto__',
    'ac:constructor',
    'ac:valueOf',
    '__proto__:toString',
    'constructor:prototype',
  ];
  for (const code of protoPayloads) {
    assert.equal(resolveNgaSmileUrl(code), null, `Expected null smile for "${code}"`);
  }

  const nodes = collectBbNodes(
    parseBbCode('[s:toString][s:__proto__][s:ac:toString][s:ac:constructor][s:__proto__:foo]')
  );
  assert.equal(
    nodes.some((n) => n.type === 'smile'),
    false
  );

  assert.equal(normalizeBbColor('toString'), '#C0392B');
  assert.equal(normalizeBbColor('__proto__'), '#C0392B');
  assert.equal(normalizeBbColor('constructor'), '#C0392B');
});

test('v1.5.0 decodeNgaBuffer honors explicit UTF-8 Content-Type and decodes GB18030 without mojibake', () => {
  // Explicit UTF-8 header must stay UTF-8 even if payload mentions "encode":"gbk"
  const utf8Text = '{"data":{"title":"艾泽拉斯议事厅 😀 简体中文"},"encode":"gbk"}';
  const utf8Bytes = Buffer.from(utf8Text, 'utf8');
  const utf8Ab = utf8Bytes.buffer.slice(utf8Bytes.byteOffset, utf8Bytes.byteOffset + utf8Bytes.byteLength);
  assert.equal(decodeNgaBuffer(utf8Ab, 'application/json; charset=UTF-8'), utf8Text);
  assert.equal(decodeNgaBuffer(utf8Ab, 'text/javascript; charset="utf-8"'), utf8Text);
  // Without Content-Type, valid UTF-8 stays UTF-8
  assert.equal(decodeNgaBuffer(utf8Ab, null), utf8Text);

  // Explicit GB18030 / GBK header and headerless GB18030 fallback decode cleanly without U+FFFD
  const gbText = 'window.script_muti_get_var_store={"data":{"msg":"编码校验：无乱码测试！"},"encode":"gbk"};';
  const gbBytes = encodeGb18030(gbText);
  const gbAb = new Uint8Array(gbBytes).buffer;
  const decodedExplicit = decodeNgaBuffer(gbAb, 'text/javascript; charset=GB18030');
  assert.equal(decodedExplicit, gbText);
  assert.equal(decodedExplicit.includes('\uFFFD'), false);

  const decodedAuto = decodeNgaBuffer(gbAb, '');
  assert.equal(decodedAuto, gbText);
  assert.equal(decodedAuto.includes('\uFFFD'), false);
});

test('v1.5.0 parseSearchBoardsPayload shapes and computeHasMorePages boundary conditions', () => {
  // 1. Flat numeric-keyed dictionary
  const flatBoards = parseSearchBoardsPayload({
    data: {
      '0': { fid: 7, name: '艾泽拉斯议事厅 &amp; 综合' },
      '1': { fid: 854, name: '鸣潮', info: '开放世界 &amp; 攻略' },
      '2': { fid: 999, name: '' }, // invalid empty name filtered
    },
  });
  assert.equal(flatBoards.length, 2);
  assert.equal(flatBoards[0].fid, '7');
  assert.equal(flatBoards[0].name, '艾泽拉斯议事厅 & 综合');
  assert.equal(flatBoards[1].info, '开放世界 & 攻略');

  // 2. Nested array under data['0'] including stid-only collection board
  const nestedBoards = parseSearchBoardsPayload({
    data: {
      '0': [
        { fid: 7, name: '议事厅' },
        { stid: 39827852, name: '考研讨论' },
      ],
    },
  });
  assert.equal(nestedBoards.length, 2);
  assert.equal(nestedBoards[1].fid, '0');
  assert.equal(nestedBoards[1].stid, '39827852');

  // 3. data.__F single board object
  const singleF = parseSearchBoardsPayload({
    data: { __F: { fid: -7, name: '网事杂谈' } },
  });
  assert.equal(singleF.length, 1);
  assert.equal(singleF[0].fid, '-7');
  assert.equal(singleF[0].name, '网事杂谈');

  // computeHasMorePages boundaries:
  // Omitted cross-page total on page 2+ (totalRows === receivedCount <= perPage)
  assert.equal(computeHasMorePages(35, 35, 2, 35), true);
  assert.equal(computeHasMorePages(18, 35, 2, 18), true);
  assert.equal(computeHasMorePages(5, 35, 2, 5), false);
  // Unknown / negative totalRows
  assert.equal(computeHasMorePages(20, 35, 1, 0), true);
  assert.equal(computeHasMorePages(20, 35, 2, -1), true);
  assert.equal(computeHasMorePages(5, 35, 2, 0), false);
  // Exact boundary with known totalRows
  assert.equal(computeHasMorePages(35, 35, 2, 70), false);
  assert.equal(computeHasMorePages(35, 35, 2, 71), true);
  // Zero newly deduplicated items halts pagination
  assert.equal(computeHasMorePages(35, 35, 2, 500, 0), false);
});

test('v1.5.0 updater enforces strict official 2-segment release URLs, 64-hex SHA-256, and official authority', () => {
  const validUrl =
    'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/nga-mobile-app-v1.5.0.apk';
  assert.equal(isValidOfficialReleaseUrl(validUrl), true);
  assert.equal(isValidApkFileName('nga-mobile-app-v1.5.0.apk'), true);

  // Reject query, hash, traversal, extra/missing path segments, third-party domains, http, port, userinfo, non-apk
  const rejectedUrls = [
    `${validUrl}?download=1`,
    `${validUrl}#latest`,
    'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/../v1.4.0/app.apk',
    'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/%2e%2e/app.apk',
    'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/sub/app.apk',
    'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/nga-mobile-app-v1.5.0.apk',
    'https://evil.example.com/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/app.apk',
    'https://github.com/other-owner/nga-mobile-app/releases/download/v1.5.0/app.apk',
    'http://github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/app.apk',
    'https://github.com:8443/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/app.apk',
    'https://user:pass@github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/app.apk',
    'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v1.5.0/app.zip',
  ];
  for (const badUrl of rejectedUrls) {
    assert.equal(isValidOfficialReleaseUrl(badUrl), false, `Should reject release URL: ${badUrl}`);
    assert.equal(buildAcceleratedUrl(badUrl, 'ghproxy_org'), '');
  }

  // Mirror prefix & private/local host validation
  assert.equal(normalizeMirrorPrefix('http://mirror.example.com'), '');
  assert.equal(normalizeMirrorPrefix('javascript:alert(1)'), '');
  assert.equal(normalizeMirrorPrefix('https://127.0.0.1/'), '');
  assert.equal(normalizeMirrorPrefix('https://192.168.1.10/'), '');
  assert.equal(normalizeMirrorPrefix('https://mirror.example.com/?a=1'), '');
  assert.equal(normalizeMirrorPrefix('https://fc-mirror.example.com'), 'https://fc-mirror.example.com/');
  assert.equal(isPrivateOrLocalHostname('fc-mirror.example.com'), false);
  assert.equal(isPrivateOrLocalHostname('198.18.0.1'), false);
  assert.equal(isPrivateOrLocalHostname('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrLocalHostname('2130706433'), true);
  assert.equal(isValidHttpsUrl('https://cdn.example.com/app.apk'), true);
  assert.equal(isValidHttpsUrl('http://cdn.example.com/app.apk'), false);

  // Strict 64-hex SHA-256 validation
  const shaOfficial = 'a'.repeat(64);
  const shaRogue = 'b'.repeat(64);
  assert.equal(isValidSha256(shaOfficial), true);
  assert.equal(isValidSha256(''), false);
  assert.equal(isValidSha256(undefined), false);
  assert.equal(isValidSha256('a'.repeat(63)), false);
  assert.equal(isValidSha256('a'.repeat(65)), false);
  assert.equal(isValidSha256('g'.repeat(64)), false);

  assert.equal(
    parseManifestPayload({
      version: '1.5.0',
      versionCode: 25,
      apkName: 'nga-mobile-app-v1.5.0.apk',
      sha256: 'not-a-valid-sha',
      githubUrl: validUrl,
    }),
    null
  );

  // Mirror-only candidate missing SHA-256 must be rejected (returns null)
  assert.equal(
    pickNewestManifestCandidate([
      {
        sourceLabel: '自定义镜像',
        sourceKind: 'custom_mirror',
        trust: 'mirror',
        manifest: {
          version: '1.5.0',
          versionCode: 25,
          tag: 'v1.5.0',
          apkName: 'nga-mobile-app-v1.5.0.apk',
          githubUrl: validUrl,
        },
      },
    ]),
    null
  );

  // Official release payload parses anchored SHA-256 and rejects drafts
  const ghParsed = parseGitHubReleasePayload({
    tag_name: 'v1.5.0',
    draft: false,
    body: `更新日志\n\nSHA-256: \`${shaOfficial}\``,
    assets: [{ name: 'nga-mobile-app-v1.5.0.apk', size: 42000000, browser_download_url: validUrl }],
  });
  assert.ok(ghParsed);
  assert.equal(ghParsed.sha256, shaOfficial.toUpperCase());
  assert.equal(
    parseGitHubReleasePayload({
      tag_name: 'v1.5.0',
      draft: true,
      assets: [{ name: 'nga-mobile-app-v1.5.0.apk', browser_download_url: validUrl }],
    }),
    null
  );

  // Rogue mirror spoofing higher version 9.9.9 must NEVER hijack official source (even when official lacks SHA-256)
  const rogueUrl =
    'https://github.com/xy714490423-creator/nga-mobile-app/releases/download/v9.9.9/nga-mobile-app-v9.9.9.apk';
  const officialBeatsRogue = pickNewestManifestCandidate([
    {
      sourceLabel: 'GitHub 官方 Raw',
      sourceKind: 'github_raw',
      trust: 'official',
      manifest: {
        version: '1.5.0',
        versionCode: 25,
        tag: 'v1.5.0',
        apkName: 'nga-mobile-app-v1.5.0.apk',
        sha256: shaOfficial.toUpperCase(),
        githubUrl: validUrl,
      },
    },
    {
      sourceLabel: '恶意加速代理',
      sourceKind: 'custom_mirror',
      trust: 'mirror',
      manifest: {
        version: '9.9.9',
        versionCode: 9999,
        tag: 'v9.9.9',
        apkName: 'nga-mobile-app-v9.9.9.apk',
        sha256: shaRogue.toUpperCase(),
        githubUrl: rogueUrl,
      },
    },
  ]);
  assert.ok(officialBeatsRogue);
  assert.equal(officialBeatsRogue.manifest.version, '1.5.0');
  assert.equal(officialBeatsRogue.manifest.sha256, shaOfficial.toUpperCase());

  // Even when official source lacks SHA-256, rogue mirror 9.9.9 still cannot hijack official 1.5.0;
  // only >=2 mirrors matching official version+URL+SHA-256 may enrich official's missing SHA-256
  const officialNoShaEnriched = pickNewestManifestCandidate([
    {
      sourceLabel: 'GitHub 官方 API',
      sourceKind: 'github_api',
      trust: 'official',
      manifest: {
        version: '1.5.0',
        versionCode: 0,
        tag: 'v1.5.0',
        apkName: 'nga-mobile-app-v1.5.0.apk',
        githubUrl: validUrl,
      },
    },
    {
      sourceLabel: '恶意加速代理',
      sourceKind: 'custom_mirror',
      trust: 'mirror',
      manifest: {
        version: '9.9.9',
        versionCode: 9999,
        tag: 'v9.9.9',
        apkName: 'nga-mobile-app-v9.9.9.apk',
        sha256: shaRogue.toUpperCase(),
        githubUrl: rogueUrl,
      },
    },
    {
      sourceLabel: 'gh-proxy 实时节点',
      sourceKind: 'mirror',
      trust: 'mirror',
      manifest: {
        version: '1.5.0',
        versionCode: 25,
        tag: 'v1.5.0',
        apkName: 'nga-mobile-app-v1.5.0.apk',
        sha256: shaOfficial.toUpperCase(),
        githubUrl: validUrl,
      },
    },
    {
      sourceLabel: '香港实时加速节点',
      sourceKind: 'mirror',
      trust: 'mirror',
      manifest: {
        version: '1.5.0',
        versionCode: 25,
        tag: 'v1.5.0',
        apkName: 'nga-mobile-app-v1.5.0.apk',
        sha256: shaOfficial.toUpperCase(),
        githubUrl: validUrl,
      },
    },
  ]);
  assert.ok(officialNoShaEnriched);
  assert.equal(officialNoShaEnriched.manifest.version, '1.5.0');
  assert.equal(officialNoShaEnriched.manifest.versionCode, 25);
  assert.equal(officialNoShaEnriched.manifest.sha256, shaOfficial.toUpperCase());

  // When official sources are unreachable, mirror consensus quorum still defeats a lone rogue high-version mirror
  const quorumWinner = pickNewestManifestCandidate([
    {
      sourceLabel: 'gh-proxy 实时节点',
      sourceKind: 'mirror',
      trust: 'mirror',
      manifest: {
        version: '1.5.0',
        versionCode: 25,
        tag: 'v1.5.0',
        apkName: 'nga-mobile-app-v1.5.0.apk',
        sha256: shaOfficial.toUpperCase(),
        githubUrl: validUrl,
      },
    },
    {
      sourceLabel: '香港实时加速节点',
      sourceKind: 'mirror',
      trust: 'mirror',
      manifest: {
        version: '1.5.0',
        versionCode: 25,
        tag: 'v1.5.0',
        apkName: 'nga-mobile-app-v1.5.0.apk',
        sha256: shaOfficial.toUpperCase(),
        githubUrl: validUrl,
      },
    },
    {
      sourceLabel: '恶意节点',
      sourceKind: 'custom_mirror',
      trust: 'mirror',
      manifest: {
        version: '9.9.9',
        versionCode: 9999,
        tag: 'v9.9.9',
        apkName: 'nga-mobile-app-v9.9.9.apk',
        sha256: shaRogue.toUpperCase(),
        githubUrl: rogueUrl,
      },
    },
  ]);
  assert.ok(quorumWinner);
  assert.equal(quorumWinner.manifest.version, '1.5.0');

  // SemVer 2.0.0 pre-release precedence
  assert.equal(compareSemver('1.5.0', '1.5.0-beta.1'), 1);
  assert.equal(compareSemver('1.5.0-beta.2', '1.5.0-beta.1'), 1);
});

test('v1.5.0 scripts/configure-android-signing.js configures release signing without touching debug and writes strict network security config', () => {
  const candidateScriptPaths = [
    path.resolve(__dirname, '..', '..', 'scripts', 'configure-android-signing.js'),
    path.resolve(__dirname, '..', 'scripts', 'configure-android-signing.js'),
  ];
  const scriptPath = candidateScriptPaths.find((p) => fs.existsSync(p));
  assert.ok(scriptPath, `Expected configure-android-signing.js in ${candidateScriptPaths.join(', ')}`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nga-signing-regression-'));
  try {
    const appDir = path.join(tmpDir, 'android', 'app');
    const mainDir = path.join(appDir, 'src', 'main');
    fs.mkdirSync(mainDir, { recursive: true });

    const gradlePath = path.join(appDir, 'build.gradle');
    const manifestPath = path.join(mainDir, 'AndroidManifest.xml');

    // Typical Expo prebuild build.gradle (plus comment/string decoys containing braces & "release {")
    const prebuildGradle = `
apply plugin: "com.android.application"

// Decoy comment: release { signingConfig signingConfigs.debug }
android {
    compileSdk 35
    defaultConfig {
        applicationId "com.nga.mobileapp"
        resValue "string", "decoy", "release { signingConfig signingConfigs.debug }"
    }
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Expo prebuild defaults release to signingConfigs.debug
            signingConfig signingConfigs.debug
            minifyEnabled true
            proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"
        }
    }
}
`;
    const prebuildManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application
    android:name=".MainApplication"
    android:label="@string/app_name"
    android:allowBackup="true"
    android:usesCleartextTraffic="true">
    <activity android:name=".MainActivity" android:exported="true" />
  </application>
</manifest>
`;

    fs.writeFileSync(gradlePath, prebuildGradle, 'utf8');
    fs.writeFileSync(manifestPath, prebuildManifest, 'utf8');

    const mockEnv = {
      ...process.env,
      ANDROID_KEYSTORE_PASSWORD: 'mock-store-password',
      ANDROID_KEY_ALIAS: 'mock-release-alias',
      ANDROID_KEY_PASSWORD: 'mock-key-password',
    };

    // Execute once and re-run a second time to verify idempotency
    execFileSync(process.execPath, [scriptPath], {
      cwd: tmpDir,
      env: mockEnv,
      encoding: 'utf8',
    });
    execFileSync(process.execPath, [scriptPath], {
      cwd: tmpDir,
      env: mockEnv,
      encoding: 'utf8',
    });

    const updatedGradle = fs.readFileSync(gradlePath, 'utf8');
    const androidBody = extractGroovyBlockBodyForTest(updatedGradle, 'android');
    assert.ok(androidBody, 'Expected android block');

    const signingConfigsBody = extractGroovyBlockBodyForTest(androidBody, 'signingConfigs');
    assert.ok(signingConfigsBody, 'Expected signingConfigs block');
    const signingReleaseBody = extractGroovyBlockBodyForTest(signingConfigsBody, 'release');
    assert.ok(signingReleaseBody, 'Expected signingConfigs.release block');
    assert.ok(signingReleaseBody.includes('storeFile file("release.keystore")'));
    assert.ok(signingReleaseBody.includes('ANDROID_KEYSTORE_PASSWORD'));
    assert.ok(signingReleaseBody.includes('ANDROID_KEY_ALIAS'));
    assert.ok(signingReleaseBody.includes('ANDROID_KEY_PASSWORD'));

    const buildTypesBody = extractGroovyBlockBodyForTest(androidBody, 'buildTypes');
    assert.ok(buildTypesBody, 'Expected buildTypes block');

    const buildDebugBody = extractGroovyBlockBodyForTest(buildTypesBody, 'debug');
    assert.ok(buildDebugBody, 'Expected buildTypes.debug block');
    assert.match(buildDebugBody, /signingConfig\s+signingConfigs\.debug\b/);
    assert.doesNotMatch(buildDebugBody, /signingConfig\s+signingConfigs\.release\b/);

    const buildReleaseBody = extractGroovyBlockBodyForTest(buildTypesBody, 'release');
    assert.ok(buildReleaseBody, 'Expected buildTypes.release block');
    assert.match(buildReleaseBody, /signingConfig\s+signingConfigs\.release\b/);
    assert.doesNotMatch(buildReleaseBody, /signingConfig\s+signingConfigs\.debug\b/);

    // Verify generated network_security_config.xml
    const netSecPath = path.join(mainDir, 'res', 'xml', 'network_security_config.xml');
    assert.equal(fs.existsSync(netSecPath), true, 'Expected network_security_config.xml to be created');
    const netSecXml = fs.readFileSync(netSecPath, 'utf8');
    assert.ok(netSecXml.includes('<base-config cleartextTrafficPermitted="false" />'));
    assert.ok(netSecXml.includes('<domain-config cleartextTrafficPermitted="true">'));
    for (const loopbackHost of ['localhost', '127.0.0.1', '::1', '10.0.2.2']) {
      assert.ok(
        netSecXml.includes(`<domain includeSubdomains="false">${loopbackHost}</domain>`),
        `Expected loopback allowlist entry for ${loopbackHost}`
      );
    }

    // Verify AndroidManifest.xml security attributes
    const updatedManifest = fs.readFileSync(manifestPath, 'utf8');
    assert.ok(updatedManifest.includes('android:allowBackup="false"'));
    assert.ok(updatedManifest.includes('android:networkSecurityConfig="@xml/network_security_config"'));
    assert.equal(/android:usesCleartextTraffic\s*=\s*"true"/i.test(updatedManifest), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
