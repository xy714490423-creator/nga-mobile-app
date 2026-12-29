const fs = require('fs');

const appConfig = require('../app.json').expo;
const version = String(process.env.MANIFEST_VERSION || appConfig.version || '').trim();
const versionCode = Number(process.env.MANIFEST_VERSION_CODE || appConfig.android.versionCode);
const apkName = String(process.env.MANIFEST_APK_NAME || `nga-mobile-app-v${version}.apk`).trim();
const apkSize = Number(process.env.MANIFEST_APK_SIZE || 0);
const sha256 = String(process.env.MANIFEST_SHA256 || '').trim().toUpperCase();
const repo = String(process.env.MANIFEST_REPO || 'xy714490423-creator/nga-mobile-app').trim();
const tag = String(process.env.MANIFEST_TAG || `v${version}`).trim();

if (!version) {
  throw new Error('Invalid MANIFEST_VERSION: must be non-empty');
}
if (!Number.isInteger(versionCode) || versionCode <= 0) {
  throw new Error(`Invalid MANIFEST_VERSION_CODE: ${versionCode}`);
}
if (!tag || !/^v?[0-9A-Za-z._-]+$/.test(tag)) {
  throw new Error(`Invalid MANIFEST_TAG: ${tag}`);
}
if (!apkName || apkName.includes('/') || apkName.includes('\\') || apkName.includes('..') || !apkName.toLowerCase().endsWith('.apk')) {
  throw new Error(`Invalid MANIFEST_APK_NAME: ${apkName}`);
}
if (!Number.isFinite(apkSize) || apkSize <= 0) {
  throw new Error(`Invalid MANIFEST_APK_SIZE: must be > 0 (got ${process.env.MANIFEST_APK_SIZE})`);
}
if (!/^[0-9A-F]{64}$/.test(sha256)) {
  throw new Error(`Invalid MANIFEST_SHA256: must be 64-char hex (got "${sha256}")`);
}
if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo)) {
  throw new Error(`Invalid MANIFEST_REPO: ${repo}`);
}

let releaseNotes = '';
try {
  const notesMap = JSON.parse(fs.readFileSync('release-notes.json', 'utf8'));
  if (notesMap && typeof notesMap[version] === 'string' && notesMap[version].trim()) {
    releaseNotes = notesMap[version].trim();
  }
} catch {
  // ignore missing release-notes.json
}

let existingNotes = '';
try {
  const prev = JSON.parse(fs.readFileSync('release-manifest.json', 'utf8'));
  if (prev && prev.version === version && typeof prev.notes === 'string') {
    existingNotes = prev.notes;
  }
} catch {
  // ignore missing or malformed previous manifest
}

const manifest = {
  version,
  versionCode,
  tag,
  apkName,
  apkSize: Math.floor(apkSize),
  sha256,
  githubUrl: `https://github.com/${repo}/releases/download/${tag}/${apkName}`,
  publishedAt: new Date().toISOString(),
  notes: releaseNotes || existingNotes || `NGA 玩家社区 ${tag}（arm64-v8a，正式签名发布）`,
};

fs.writeFileSync('release-manifest.json', JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log('Updated release-manifest.json:', manifest.tag, manifest.apkSize, manifest.sha256);
