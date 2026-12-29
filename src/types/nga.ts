export interface NgaSession {
  uid: string;
  cid: string;
  extraCookie?: string;
  username?: string;
  avatar?: string;
  updatedAt: number;
}

export interface NgaUserProfile {
  uid: number;
  username: string;
  group?: string;
  avatar?: string;
  rvrc?: number;
  money?: number;
  fame?: number;
  posts?: number;
  regdate?: number;
  ipLoc?: string;
  sign?: string;
  honor?: string;
  muteTime?: number;
}

export interface NgaSubForum {
  key: string;
  fid?: string;
  stid?: string;
  name: string;
  info?: string;
  mirrorId?: number;
  defaultSelected?: boolean;
}

export type NgaHotDays = 1 | 3 | 7;

export type NgaHotWindowMatch = 'created' | 'active' | 'all';

export interface NgaThreadItem {
  tid: number;
  fid: number;
  forumName?: string;
  stid?: number;
  subject: string;
  author: string;
  authorid: number;
  postdate: number;
  lastpost: number;
  lastposter: string;
  replies: number;
  recommend: number;
  type: number;
  hotRank?: number;
  isTopped?: boolean;
  isDigest?: boolean;
  isLocked?: boolean;
  isCollection?: boolean;
  collectionStid?: number;
  isForumMirror?: boolean;
  mirrorFid?: number;
  titleColor?: string;
  titleBold?: boolean;
  titleItalic?: boolean;
  titleStrike?: boolean;
  replySnippet?: {
    pid: number;
    content: string;
    postdate: number;
  };
  previewImages?: string[];
  totalImageCount?: number;
}

export interface NgaThreadListResult {
  forumName: string;
  fid: number;
  totalRows: number;
  perPage: number;
  threads: NgaThreadItem[];
  subForums: NgaSubForum[];
  toppedTid?: number;
  toppedTids?: number[];
  hotWindowMatch?: NgaHotWindowMatch;
}

export interface NgaPostComment {
  pid: number;
  tid: number;
  author: string;
  authorid: number;
  avatar?: string;
  content: string;
  postdate: string;
}

export interface NgaPostAttachment {
  attachurl: string;
  name: string;
  type: string;
  size: number;
  url: string;
}

export interface NgaPostItem {
  pid: number;
  tid: number;
  fid: number;
  lou: number;
  authorid: number;
  author: string;
  authorGroup?: string;
  avatar?: string;
  reputation?: string;
  subject: string;
  content: string;
  postdate: string;
  postTimestamp: number;
  fromClient?: string;
  recommend: number;
  score: number;
  alterinfo?: string;
  attachs: NgaPostAttachment[];
  comments: NgaPostComment[];
  isAnonymous: boolean;
  isHidden?: boolean;
}

export interface NgaThreadDetailResult {
  tid: number;
  fid: number;
  forumName: string;
  subject: string;
  author: string;
  authorid: number;
  replies: number;
  locked: boolean;
  digest: boolean;
  currentPage: number;
  totalRows: number;
  perPage: number;
  totalPages: number;
  attachBaseUrl: string;
  posts: NgaPostItem[];
  hotReplies?: NgaPostItem[];
}

export interface NgaFavorFolder {
  id: string;
  name: string;
  count?: number;
  isDefault?: boolean;
}

export interface NgaReplyNotification {
  id: string;
  kind: 'reply' | 'pm' | 'approbation';
  authorId: number;
  authorName: string;
  repliedId: number;
  repliedName: string;
  threadSubject: string;
  tid: number;
  replyPid: number;
  repliedPid: number;
  page: number;
  timestamp: number;
}

export interface NgaNotificationsResult {
  replies: NgaReplyNotification[];
  pms: NgaReplyNotification[];
  approbations: NgaReplyNotification[];
}

export interface NgaPmThread {
  mid: number;
  subject: string;
  fromUid: number;
  fromUsername: string;
  lastFromUid: number;
  lastFromUsername: string;
  participants: string[];
  postsCount: number;
  time: number;
  lastModify: number;
  isUnread: boolean;
}

export interface NgaPmMessage {
  id: number;
  mid: number;
  fromUid: number;
  fromUsername: string;
  avatar?: string;
  subject: string;
  content: string;
  time: number;
}

export interface NgaPmDetailResult {
  mid: number;
  subject: string;
  participants: Array<{ uid: number; username: string; avatar?: string }>;
  messages: NgaPmMessage[];
  currentPage: number;
  hasNextPage: boolean;
}

export interface NgaHistoryItem {
  tid: number;
  fid: number;
  forumName: string;
  subject: string;
  author: string;
  authorid: number;
  replies: number;
  lastReadPage: number;
  visitedAt: number;
}

export type ThemePreference = 'auto' | 'light' | 'dark';

export type PrevPageLanding = 'bottom' | 'top';
