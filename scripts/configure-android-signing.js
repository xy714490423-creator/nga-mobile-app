const fs = require('fs');
const path = require('path');

/**
 * Find a brace-balanced Groovy block `<blockName> { ... }` at depth 0 within [rangeStart, rangeEnd).
 * Skips single-line comments, block comments, and quoted strings so nested blocks never confuse matching.
 */
function findGroovyBlock(source, blockName, rangeStart = 0, rangeEnd = source.length) {
  let i = rangeStart;
  let depth = 0;

  while (i < rangeEnd) {
    const ch = source[i];
    const next = i + 1 < rangeEnd ? source[i + 1] : '';

    // Skip single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < rangeEnd && source[i] !== '\n') i += 1;
      continue;
    }

    // Skip block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < rangeEnd && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i = Math.min(i + 2, rangeEnd);
      continue;
    }

    // Skip string literals
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      while (i < rangeEnd) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (ch === '{') {
      depth += 1;
      i += 1;
      continue;
    }

    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }

    if (depth === 0 && /[A-Za-z_]/.test(ch)) {
      const identStart = i;
      while (i < rangeEnd && /[A-Za-z0-9_]/.test(source[i])) i += 1;
      const ident = source.slice(identStart, i);

      if (ident === blockName) {
        let j = i;
        while (j < rangeEnd && /\s/.test(source[j])) j += 1;
        if (j < rangeEnd && source[j] === '{') {
          const openBrace = j;
          let blockDepth = 1;
          let k = openBrace + 1;
          while (k < rangeEnd && blockDepth > 0) {
            const c = source[k];
            const n = k + 1 < rangeEnd ? source[k + 1] : '';
            if (c === '/' && n === '/') {
              k += 2;
              while (k < rangeEnd && source[k] !== '\n') k += 1;
              continue;
            }
            if (c === '/' && n === '*') {
              k += 2;
              while (k + 1 < rangeEnd && !(source[k] === '*' && source[k + 1] === '/')) k += 1;
              k = Math.min(k + 2, rangeEnd);
              continue;
            }
            if (c === '"' || c === "'") {
              const q = c;
              k += 1;
              while (k < rangeEnd) {
                if (source[k] === '\\') {
                  k += 2;
                  continue;
                }
                if (source[k] === q) {
                  k += 1;
                  break;
                }
                k += 1;
              }
              continue;
            }
            if (c === '{') blockDepth += 1;
            else if (c === '}') blockDepth -= 1;
            k += 1;
          }
          if (blockDepth !== 0) {
            throw new Error(`Unclosed brace for block "${blockName}" in build.gradle`);
          }
          const closeBrace = k - 1;
          return {
            start: identStart,
            openBrace,
            closeBrace,
            end: k,
            body: source.slice(openBrace + 1, closeBrace),
          };
        }
      }
      continue;
    }

    i += 1;
  }

  return null;
}

function configureBuildGradle(gradlePath) {
  let content = fs.readFileSync(gradlePath, 'utf8');

  const releaseSigningBlock = [
    '',
    '        release {',
    '            storeFile file("release.keystore")',
    '            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")',
    '            keyAlias System.getenv("ANDROID_KEY_ALIAS")',
    '            keyPassword System.getenv("ANDROID_KEY_PASSWORD")',
    '        }',
  ].join('\n');

  const androidBlock = findGroovyBlock(content, 'android');
  if (!androidBlock) {
    throw new Error('Could not find android { ... } block in android/app/build.gradle');
  }

  const signingConfigsBlock = findGroovyBlock(
    content,
    'signingConfigs',
    androidBlock.openBrace + 1,
    androidBlock.closeBrace
  );
  if (!signingConfigsBlock) {
    throw new Error('Could not find android.signingConfigs { ... } block in android/app/build.gradle');
  }

  const existingReleaseSigning = findGroovyBlock(
    content,
    'release',
    signingConfigsBlock.openBrace + 1,
    signingConfigsBlock.closeBrace
  );

  if (!existingReleaseSigning) {
    content =
      content.slice(0, signingConfigsBlock.closeBrace) +
      releaseSigningBlock +
      '\n    ' +
      content.slice(signingConfigsBlock.closeBrace);
  } else if (!existingReleaseSigning.body.includes('storeFile file("release.keystore")')) {
    const replacementBlock = releaseSigningBlock.trimStart();
    content =
      content.slice(0, existingReleaseSigning.start) +
      replacementBlock +
      content.slice(existingReleaseSigning.end);
  }

  // Re-locate android -> buildTypes -> release strictly inside buildTypes
  const updatedAndroid = findGroovyBlock(content, 'android');
  if (!updatedAndroid) {
    throw new Error('Lost android { ... } block after updating signingConfigs');
  }

  const buildTypesBlock = findGroovyBlock(
    content,
    'buildTypes',
    updatedAndroid.openBrace + 1,
    updatedAndroid.closeBrace
  );
  if (!buildTypesBlock) {
    throw new Error('Could not find android.buildTypes { ... } block in android/app/build.gradle');
  }

  const releaseBuildType = findGroovyBlock(
    content,
    'release',
    buildTypesBlock.openBrace + 1,
    buildTypesBlock.closeBrace
  );
  if (!releaseBuildType) {
    throw new Error('Could not find android.buildTypes.release { ... } block in android/app/build.gradle');
  }

  let nextReleaseBody = releaseBuildType.body;
  if (/signingConfig\s+signingConfigs\.release\b/.test(nextReleaseBody)) {
    // already configured
  } else if (/signingConfig\s+signingConfigs\.debug\b/.test(nextReleaseBody)) {
    nextReleaseBody = nextReleaseBody.replace(
      /signingConfig\s+signingConfigs\.debug\b/,
      'signingConfig signingConfigs.release'
    );
  } else if (/signingConfig\s+[^\r\n]+/.test(nextReleaseBody)) {
    nextReleaseBody = nextReleaseBody.replace(
      /signingConfig\s+[^\r\n]+/,
      'signingConfig signingConfigs.release'
    );
  } else {
    nextReleaseBody = `\n            signingConfig signingConfigs.release${nextReleaseBody}`;
  }

  content =
    content.slice(0, releaseBuildType.openBrace + 1) +
    nextReleaseBody +
    content.slice(releaseBuildType.closeBrace);

  // Strict post-edit structural verification
  const verifyAndroid = findGroovyBlock(content, 'android');
  const verifySigningConfigs =
    verifyAndroid &&
    findGroovyBlock(content, 'signingConfigs', verifyAndroid.openBrace + 1, verifyAndroid.closeBrace);
  const verifySigningRelease =
    verifySigningConfigs &&
    findGroovyBlock(
      content,
      'release',
      verifySigningConfigs.openBrace + 1,
      verifySigningConfigs.closeBrace
    );
  if (!verifySigningRelease || !verifySigningRelease.body.includes('storeFile file("release.keystore")')) {
    throw new Error('Verification failed: signingConfigs.release does not point to release.keystore');
  }

  const verifyBuildTypes =
    verifyAndroid &&
    findGroovyBlock(content, 'buildTypes', verifyAndroid.openBrace + 1, verifyAndroid.closeBrace);
  const verifyBuildDebug =
    verifyBuildTypes &&
    findGroovyBlock(content, 'debug', verifyBuildTypes.openBrace + 1, verifyBuildTypes.closeBrace);
  const verifyBuildRelease =
    verifyBuildTypes &&
    findGroovyBlock(content, 'release', verifyBuildTypes.openBrace + 1, verifyBuildTypes.closeBrace);

  if (verifyBuildDebug) {
    if (!/signingConfig\s+signingConfigs\.debug\b/.test(verifyBuildDebug.body)) {
      throw new Error('Verification failed: buildTypes.debug must retain signingConfigs.debug');
    }
    if (/signingConfig\s+signingConfigs\.release\b/.test(verifyBuildDebug.body)) {
      throw new Error('Verification failed: buildTypes.debug must NOT reference signingConfigs.release');
    }
  }

  if (
    !verifyBuildRelease ||
    !/signingConfig\s+signingConfigs\.release\b/.test(verifyBuildRelease.body) ||
    /signingConfig\s+signingConfigs\.debug\b/.test(verifyBuildRelease.body)
  ) {
    throw new Error('Verification failed: buildTypes.release must use signingConfigs.release only');
  }

  fs.writeFileSync(gradlePath, content, 'utf8');
  console.log('Successfully configured and verified release signing in android/app/build.gradle');
}

function configureNetworkSecurityAndManifest(projectRoot) {
  const xmlDir = path.join(projectRoot, 'android', 'app', 'src', 'main', 'res', 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });

  const networkConfigPath = path.join(xmlDir, 'network_security_config.xml');
  const networkConfigXml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<network-security-config>',
    '  <base-config cleartextTrafficPermitted="false" />',
    '  <domain-config cleartextTrafficPermitted="true">',
    '    <domain includeSubdomains="false">localhost</domain>',
    '    <domain includeSubdomains="false">127.0.0.1</domain>',
    '    <domain includeSubdomains="false">::1</domain>',
    '    <domain includeSubdomains="false">10.0.2.2</domain>',
    '  </domain-config>',
    '</network-security-config>',
    '',
  ].join('\n');

  fs.writeFileSync(networkConfigPath, networkConfigXml, 'utf8');
  console.log('Wrote strict network_security_config.xml (HTTPS default + loopback-only cleartext)');

  const manifestPath = path.join(projectRoot, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }

  const manifest = fs.readFileSync(manifestPath, 'utf8');
  const appTagMatch = manifest.match(/<application\b([\s\S]*?)>/);
  if (!appTagMatch) {
    throw new Error('Could not find <application> tag in AndroidManifest.xml');
  }

  let attrs = appTagMatch[1];

  // Remove any global usesCleartextTraffic attribute so networkSecurityConfig is authoritative
  attrs = attrs.replace(/\s+android:usesCleartextTraffic="[^"]*"/g, '');

  if (/\bandroid:networkSecurityConfig="[^"]*"/.test(attrs)) {
    attrs = attrs.replace(
      /\bandroid:networkSecurityConfig="[^"]*"/,
      'android:networkSecurityConfig="@xml/network_security_config"'
    );
  } else {
    attrs = ` android:networkSecurityConfig="@xml/network_security_config"${attrs}`;
  }

  if (/\bandroid:allowBackup="[^"]*"/.test(attrs)) {
    attrs = attrs.replace(/\bandroid:allowBackup="[^"]*"/, 'android:allowBackup="false"');
  } else {
    attrs = ` android:allowBackup="false"${attrs}`;
  }

  const updatedTag = `<application${attrs}>`;
  const nextManifest =
    manifest.slice(0, appTagMatch.index) +
    updatedTag +
    manifest.slice(appTagMatch.index + appTagMatch[0].length);

  if (
    /android:usesCleartextTraffic\s*=\s*"true"/i.test(nextManifest) ||
    !nextManifest.includes('android:networkSecurityConfig="@xml/network_security_config"') ||
    !nextManifest.includes('android:allowBackup="false"')
  ) {
    throw new Error('Verification failed: AndroidManifest.xml security attributes not applied cleanly');
  }

  fs.writeFileSync(manifestPath, nextManifest, 'utf8');
  console.log('Configured networkSecurityConfig and allowBackup="false" in AndroidManifest.xml');
}

const projectRoot = process.cwd();
const gradlePath = path.join(projectRoot, 'android', 'app', 'build.gradle');
configureBuildGradle(gradlePath);
configureNetworkSecurityAndManifest(projectRoot);
