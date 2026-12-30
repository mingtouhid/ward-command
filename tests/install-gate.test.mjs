import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const htmlPath = path.resolve(import.meta.dirname, '../index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

const detectMatch = html.match(/\/\* PWA_INSTALL_GATE_DETECT_START \*\/([\s\S]*?)\/\* PWA_INSTALL_GATE_DETECT_END \*\//);
const gateMatch = html.match(/\/\* PWA_INSTALL_GATE_START \*\/([\s\S]*?)\/\* PWA_INSTALL_GATE_END \*\//);
assert.ok(detectMatch, 'PWA_INSTALL_GATE_DETECT block must exist in index.html');
assert.ok(gateMatch, 'PWA_INSTALL_GATE block must exist in index.html');

function createGateCtx(overrides = {}) {
  const escFn = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mediaMatches = new Set(overrides.media || []);
  const win = {
    matchMedia: (q) => ({ matches: mediaMatches.has(q) }),
    __wsPwaInstall: overrides.store || { prompt: null, installed: false },
  };
  const nav = Object.assign(
    {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 0,
      standalone: false,
      userAgentData: null,
    },
    overrides.nav || {}
  );
  const doc = Object.assign({ referrer: '' }, overrides.doc || {});
  const ctx = {
    window: win,
    navigator: nav,
    document: doc,
    ui: Object.assign({}, overrides.ui || {}),
    esc: escFn,
    String,
    Number,
    Boolean,
    RegExp,
    Array,
    Object,
  };
  vm.createContext(ctx);
  vm.runInContext(detectMatch[1] + '\n' + gateMatch[1], ctx);
  return { ctx, win, nav, doc };
}

test('Every inline <script> block in index.html parses without syntax errors', () => {
  const scriptRegex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let count = 0;
  let m;
  while ((m = scriptRegex.exec(html)) !== null) {
    count++;
    assert.doesNotThrow(() => new vm.Script(m[1], { filename: `index.html#script-${count}` }));
  }
  assert.ok(count >= 2, 'Expected inline scripts in index.html');
});

test('Standalone PWA modes bypass the install mask even on phones and tablets', () => {
  const androidPhoneNav = {
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    userAgentData: { mobile: true },
  };
  const iphoneNav = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  };

  for (const query of [
    '(display-mode: standalone)',
    '(display-mode: fullscreen)',
    '(display-mode: minimal-ui)',
    '(display-mode: window-controls-overlay)',
  ]) {
    const { ctx, win, nav, doc } = createGateCtx({ media: [query], nav: androidPhoneNav });
    assert.equal(ctx.wsIsStandaloneApp(win, nav, doc), true);
    assert.equal(ctx.wsShouldShowInstallGate(win, nav, doc), false);
  }

  const iosStandalone = createGateCtx({ nav: { ...iphoneNav, standalone: true } });
  assert.equal(iosStandalone.ctx.wsIsStandaloneApp(iosStandalone.win, iosStandalone.nav, iosStandalone.doc), true);
  assert.equal(iosStandalone.ctx.wsShouldShowInstallGate(iosStandalone.win, iosStandalone.nav, iosStandalone.doc), false);

  const twa = createGateCtx({ nav: androidPhoneNav, doc: { referrer: 'android-app://com.example.wardsync' } });
  assert.equal(twa.ctx.wsIsStandaloneApp(twa.win, twa.nav, twa.doc), true);
  assert.equal(twa.ctx.wsShouldShowInstallGate(twa.win, twa.nav, twa.doc), false);
});

test('Desktop browsers (macOS, Windows, touch laptops) open normally without install mask', () => {
  const macDesktop = createGateCtx();
  assert.equal(macDesktop.ctx.wsIsMobileOrTabletDevice(macDesktop.win, macDesktop.nav), false);
  assert.equal(macDesktop.ctx.wsShouldShowInstallGate(macDesktop.win, macDesktop.nav, macDesktop.doc), false);

  const winTouchLaptop = createGateCtx({
    nav: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      platform: 'Win32',
      maxTouchPoints: 10,
      userAgentData: { mobile: false },
    },
    media: ['(pointer: coarse)', '(any-pointer: fine)', '(hover: hover)'],
  });
  assert.equal(winTouchLaptop.ctx.wsIsMobileOrTabletDevice(winTouchLaptop.win, winTouchLaptop.nav), false);
  assert.equal(winTouchLaptop.ctx.wsShouldShowInstallGate(winTouchLaptop.win, winTouchLaptop.nav, winTouchLaptop.doc), false);
});

test('Mobile and tablet browsers (including iPad desktop-UA mode and Android desktop-site mode) show install mask', () => {
  const ipadDesktopUa = createGateCtx({
    nav: {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    },
  });
  assert.equal(ipadDesktopUa.ctx.wsIsMobileOrTabletDevice(ipadDesktopUa.win, ipadDesktopUa.nav), true);
  assert.equal(ipadDesktopUa.ctx.wsShouldShowInstallGate(ipadDesktopUa.win, ipadDesktopUa.nav, ipadDesktopUa.doc), true);
  const ipadEnv = ipadDesktopUa.ctx.wsClassifyInstallEnv(ipadDesktopUa.win, ipadDesktopUa.nav);
  assert.equal(ipadEnv.os, 'ios');
  assert.equal(ipadEnv.isIpad, true);
  assert.equal(ipadEnv.isIosSafari, true);

  const androidDesktopSite = createGateCtx({
    nav: {
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      platform: 'Linux x86_64',
      maxTouchPoints: 5,
    },
    media: ['(pointer: coarse)', '(hover: none)'],
  });
  assert.equal(androidDesktopSite.ctx.wsIsMobileOrTabletDevice(androidDesktopSite.win, androidDesktopSite.nav), true);
  assert.equal(androidDesktopSite.ctx.wsShouldShowInstallGate(androidDesktopSite.win, androidDesktopSite.nav, androidDesktopSite.doc), true);
});

test('Android Chrome transitions smoothly across checking -> 1-tap prompt -> installed -> manual fallback', () => {
  const androidNav = {
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    userAgentData: { mobile: true },
  };

  // Initial checking phase
  const checking = createGateCtx({ nav: androidNav, ui: { _installPromptChecked: false } });
  const checkingSt = checking.ctx.wsInstallMaskStateSnapshot();
  assert.equal(checkingSt.mode, 'checking');
  const checkingHtml = checking.ctx.wsInstallMaskView(checkingSt);
  assert.ok(checkingHtml.includes('Checking install option'));
  assert.ok(!checkingHtml.includes('id="u"') && !checkingHtml.includes('id="pw"'));

  // beforeinstallprompt captured
  const ready = createGateCtx({ nav: androidNav, store: { prompt: { prompt() {} }, installed: false } });
  const readySt = ready.ctx.wsInstallMaskStateSnapshot();
  assert.equal(readySt.mode, 'prompt_ready');
  const readyHtml = ready.ctx.wsInstallMaskView(readySt);
  assert.ok(readyHtml.includes('wsTriggerPwaInstall()'));
  assert.ok(readyHtml.includes('Install PsychOasis'));

  // appinstalled fired
  const installed = createGateCtx({ nav: androidNav, store: { prompt: null, installed: true } });
  const installedSt = installed.ctx.wsInstallMaskStateSnapshot();
  assert.equal(installedSt.mode, 'installed');
  const installedHtml = installed.ctx.wsInstallMaskView(installedSt);
  assert.ok(installedHtml.includes('PsychOasis is installed'));
  assert.ok(installedHtml.includes('Home Screen'));

  // Fallback after prompt check when already installed or dismissed
  const manual = createGateCtx({ nav: androidNav, ui: { _installPromptChecked: true, _installDismissed: true } });
  const manualSt = manual.ctx.wsInstallMaskStateSnapshot();
  assert.equal(manualSt.mode, 'android_manual');
  const manualHtml = manual.ctx.wsInstallMaskView(manualSt);
  assert.ok(manualHtml.includes('Already installed?'));
  assert.ok(manualHtml.includes('Try install prompt again'));
  assert.ok(manualHtml.includes('wsInstallCopyLink()'));
});

test('iOS Safari, iOS Chrome, and in-app browsers render tailored instructions without login form', () => {
  const iosSafari = createGateCtx({
    nav: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    },
  });
  const safariSt = iosSafari.ctx.wsInstallMaskStateSnapshot();
  assert.equal(safariSt.mode, 'ios_safari');
  const safariHtml = iosSafari.ctx.wsInstallMaskView(safariSt);
  assert.ok(safariHtml.includes('Add PsychOasis to Home Screen'));
  assert.ok(safariHtml.includes('Share') && safariHtml.includes('Add to Home Screen'));
  assert.ok(!safariHtml.includes('wsTriggerPwaInstall'));

  const iosChrome = createGateCtx({
    nav: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
    },
  });
  const iosChromeSt = iosChrome.ctx.wsInstallMaskStateSnapshot();
  assert.equal(iosChromeSt.mode, 'ios_other');
  assert.ok(iosChrome.ctx.wsInstallMaskView(iosChromeSt).includes('Copy PsychOasis link'));

  const iosInApp = createGateCtx({
    nav: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    },
  });
  const iosInAppSt = iosInApp.ctx.wsInstallMaskStateSnapshot();
  assert.equal(iosInAppSt.mode, 'inapp');
  assert.ok(iosInApp.ctx.wsInstallMaskView(iosInAppSt).includes('Open in Safari to install'));

  const androidWhatsApp = createGateCtx({
    nav: {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.24.78',
      userAgentData: { mobile: true },
    },
  });
  const androidInAppSt = androidWhatsApp.ctx.wsInstallMaskStateSnapshot();
  assert.equal(androidInAppSt.mode, 'inapp');
  assert.ok(androidWhatsApp.ctx.wsInstallMaskView(androidInAppSt).includes('Open in Chrome to install'));
});

test('render() blocks login and authenticated app in mobile browser tabs, while allowing standalone and desktop', () => {
  const renderMatch = html.match(/function render\(opts\)\{[\s\S]*?\n  if\(!S\.userId\|\|!sessionTok\)\{[^\n]+\}/);
  assert.ok(renderMatch, 'render() install gate integration must exist in index.html');
  assert.ok(renderMatch[0].includes('wsShouldBlockWithInstallGate()'));
  assert.ok(renderMatch[0].includes('wsInstallMaskView(st)'));

  const bootMatch = html.match(/async function doCloudBoot\(\)\{[\s\S]*?\n  if\(!navigator\.onLine\)/);
  assert.ok(bootMatch, 'doCloudBoot() install gate guard must exist in index.html');
  assert.ok(bootMatch[0].includes('wsShouldBlockWithInstallGate()'));

  // Run the top section of render() in a VM for both mobile-browser (blocked) and standalone (unblocked)
  const renderHeadFn = renderMatch[0] + '\nreturn "APP_OR_LOGIN";\n}';
  function runRenderGate({ standalone, mobile }) {
    const classSet = new Set();
    const el = {
      dataset: {},
      innerHTML: '',
      classList: {
        add: (...cls) => cls.forEach((c) => classSet.add(c)),
        remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
        contains: (c) => classSet.has(c),
      },
      querySelector: () => (el.innerHTML.includes('ws-install-mask') ? {} : null),
    };
    const rCtx = {
      S: { userId: 'res_1' },
      sessionTok: 'tok_123',
      route: { page: 'home', id: null },
      ui: { _installPromptChecked: true },
      opts: {},
      navigator: { onLine: true },
      document: {
        getElementById: (id) => (id === 'app' ? el : null),
        querySelector: () => null,
        querySelectorAll: () => [],
        documentElement: { classList: { remove: () => {} } },
      },
      wardSyncApplyResidentTabletMode: () => {},
      wsMainScroller: () => null,
      typingTarget: () => null,
      outboxUiSig: '',
      outboxSig: () => '',
      wsRestoreSessionLoaderTheme: () => {},
      wsShouldBlockWithInstallGate: () => !standalone && mobile,
      wsInstallMaskStateSnapshot: () => ({
        mode: 'ios_safari',
        env: { os: 'ios', browser: 'safari_ios', isIpad: false },
        installing: false,
        dismissedPrompt: false,
        copied: false,
      }),
      wsInstallMaskSignature: (st) => st.mode,
      wsInstallMaskView: () => '<div class="login ws-install-mask">INSTALL_MASK</div>',
      loginView: () => '<div class="login">LOGIN_VIEW</div>',
      restoreTyping: () => {},
    };
    vm.createContext(rCtx);
    const result = vm.runInContext(`(${renderHeadFn})({})`, rCtx);
    return { result, el, classSet };
  }

  const mobileBrowser = runRenderGate({ standalone: false, mobile: true });
  assert.equal(mobileBrowser.el.innerHTML, '<div class="login ws-install-mask">INSTALL_MASK</div>');
  assert.ok(mobileBrowser.classSet.has('ws-install-gate-active'));

  const mobileStandalone = runRenderGate({ standalone: true, mobile: true });
  assert.equal(mobileStandalone.result, 'APP_OR_LOGIN');
  assert.ok(!mobileStandalone.classSet.has('ws-install-gate-active'));

  const desktopBrowser = runRenderGate({ standalone: false, mobile: false });
  assert.equal(desktopBrowser.result, 'APP_OR_LOGIN');
  assert.ok(!desktopBrowser.classSet.has('ws-install-gate-active'));
});

test('Canonical Pure White Option C splash and initial loading screen remain consistent across manifest, pre-JS HTML, and session loader', () => {
  const manifestPath = path.resolve(import.meta.dirname, '../manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.background_color.toLowerCase(), '#ffffff');
  assert.equal(manifest.theme_color.toLowerCase(), '#ffffff');

  const loaderSvgPath = path.resolve(import.meta.dirname, '../ward-sync-session-loader.svg');
  const loaderSvg = fs.readFileSync(loaderSvgPath, 'utf8');
  assert.ok(!loaderSvg.includes('#001c65'));
  assert.ok(loaderSvg.includes('#FFFFFF') && loaderSvg.includes('#09090B'));

  // Balanced <style> tags
  const openStyles = (html.match(/<style\b[^>]*>/gi) || []).length;
  const closeStyles = (html.match(/<\/style>/gi) || []).length;
  assert.equal(openStyles, closeStyles, 'All <style> tags in index.html must be balanced');

  assert.ok(html.includes('<meta name="theme-color" content="#ffffff"/>'));
  assert.ok(!html.includes('#001c65'), 'index.html should no longer hardcode #001c65 navy on splash/loader');

  // Pre-JS opening shell uses Option C1 on Pure White without AMCH Dibrugarh
  const preJsMatch = html.match(/<div class="app" id="app">([\s\S]*?)<script>/);
  assert.ok(preJsMatch, 'Pre-JS #app shell must exist');
  assert.ok(preJsMatch[1].includes('ws-session-loader'));
  assert.ok(preJsMatch[1].includes('ws-loader-ring-ripple'));
  assert.ok(preJsMatch[1].includes('ws-loader-ring-dash'));
  assert.ok(preJsMatch[1].includes('Opening…'));
  assert.ok(!preJsMatch[1].includes('AMCH Dibrugarh'));

  // JS wsSessionLoaderHtml renders Option C1 with Establishing secure connection
  const loaderFnMatch = html.match(/function wsSessionLoaderHtml\([\s\S]*?\n\}/);
  assert.ok(loaderFnMatch, 'wsSessionLoaderHtml must exist in index.html');
  const loaderCtx = {
    esc: (s) => String(s ?? ''),
    String,
  };
  vm.createContext(loaderCtx);
  vm.runInContext(loaderFnMatch[0], loaderCtx);
  const sessHtml = loaderCtx.wsSessionLoaderHtml('Establishing secure connection', true);
  assert.ok(sessHtml.includes('ws-session-loader'));
  assert.ok(sessHtml.includes('ws-loader-ring-ripple'));
  assert.ok(sessHtml.includes('ws-loader-dot'));
  assert.ok(sessHtml.includes('Establishing secure connection'));
  assert.ok(!sessHtml.includes('AMCH Dibrugarh'));
});

test('WS Monogram PNG icon suite has exact dimensions, color types, and synced root/icons copies', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const iconsDir = path.join(rootDir, 'icons');

  function readPngHeader(filePath) {
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${filePath} must be valid PNG`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const colorType = buf[25];
    return { buf, width, height, colorType };
  }

  const expected = [
    ['ward-sync-icon-master.png', 1024, 2],
    ['icon-512.png', 512, 2],
    ['root-icon-512.png', 512, 2],
    ['icon-512-maskable.png', 512, 2],
    ['icon-192.png', 192, 2],
    ['root-icon-192.png', 192, 2],
    ['icon-192-maskable.png', 192, 2],
    ['icon-180.png', 180, 2],
    ['apple-touch-icon.png', 180, 2],
    ['favicon-32.png', 32, 2],
    ['favicon-16.png', 16, 2],
    ['icon-notif-192.png', 192, 6],
    ['badge-96.png', 96, 6],
  ];

  for (const [name, size, expectedColorType] of expected) {
    const iconMeta = readPngHeader(path.join(iconsDir, name));
    const rootMeta = readPngHeader(path.join(rootDir, name));
    assert.equal(iconMeta.width, size, `icons/${name} width`);
    assert.equal(iconMeta.height, size, `icons/${name} height`);
    assert.equal(iconMeta.colorType, expectedColorType, `icons/${name} colorType`);
    assert.ok(iconMeta.buf.equals(rootMeta.buf), `root ${name} must match icons/${name}`);
  }
});

test('In-app server update check, SW waiting lifecycle, safety guards, and confirmation UI behave safely', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const versionJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'version.json'), 'utf8'));
  const swJs = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  const manifestJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  const vercelJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));

  const appVerMatch = html.match(/const APP_VERSION="([^"]+)";/);
  const appBuildMatch = html.match(/const APP_BUILD="([^"]+)";/);
  const swVerMatch = swJs.match(/const VERSION\s*=\s*"([^"]+)";/);
  assert.ok(appVerMatch && appBuildMatch && swVerMatch);
  assert.equal(appVerMatch[1], '2.5');
  assert.equal(appBuildMatch[1], 'psychoasis-pwa-2.5');
  assert.equal(versionJson.version, appVerMatch[1]);
  assert.equal(versionJson.build, appBuildMatch[1]);
  assert.equal(manifestJson.version, appVerMatch[1]);
  assert.equal(manifestJson.build, appBuildMatch[1]);
  assert.equal(manifestJson.name, 'PsychOasis');
  assert.equal(manifestJson.short_name, 'PsychOasis');
  assert.equal(swVerMatch[1], appBuildMatch[1]);

  const versionHeader = (vercelJson.headers || []).find((h) => h.source === '/version.json');
  assert.ok(versionHeader && versionHeader.headers.some((x) => x.key === 'Cache-Control' && /no-store/i.test(x.value)));

  // sw.js waits for SKIP_WAITING when an active SW already exists and bypasses caching for /version.json
  assert.ok(swJs.includes('!self.registration || !self.registration.active'));
  assert.ok(swJs.includes('event.data.type === "SKIP_WAITING"'));
  assert.ok(swJs.includes('url.pathname.endsWith("/version.json")'));
  assert.ok(!swJs.includes('./version.json'));

  const updBlockMatch = html.match(/\/\* APP_UPDATE_CHECK_START \*\/([\s\S]*?)\/\* APP_UPDATE_CHECK_END \*\//);
  assert.ok(updBlockMatch, 'APP_UPDATE_CHECK block must exist in index.html');

  const updUiSnips = [
    html.match(/function wsUpdateState\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function wsUpdateCurrentBlockers\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function wsUpdateBannerHtml\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function wsUpdateConfirmOverlay\(\)\{[\s\S]*?\n\}/)?.[0],
    html.match(/function aboutView\(\)\{[\s\S]*?\n\}/)?.[0],
  ];
  assert.ok(updUiSnips.every(Boolean), 'Update UI functions must extract cleanly');

  const ctx = {
    APP_VERSION: appVerMatch[1],
    APP_BUILD: appBuildMatch[1],
    BACK_ICON: '<svg/>',
    ui: {
      appUpdate: { status: 'idle', hasUpdate: false, updateKey: '', remoteVersion: '', remoteBuild: '', summary: '', updatedAt: '', hasWaitingSw: false, checkedAt: 0 },
      appUpdateBanner: false,
      appUpdateModal: false,
      appUpdateWarnConfirm: false,
    },
    OA: { rosterDirty: false },
    FB: { dirty: false },
    myOutbox: () => [],
    ico: (n) => `<ico-${n}/>`,
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    String,
    Number,
    Boolean,
    Object,
  };
  vm.createContext(ctx);
  vm.runInContext(updBlockMatch[1] + '\n' + updUiSnips.join('\n'), ctx);

  // Version comparison
  const same = ctx.wsUpdateCompare({ version: 'R2.0.44', build: 'b1' }, { version: 'R2.0.44', build: 'b1' }, false);
  assert.equal(same.hasUpdate, false);

  const newerBuild = ctx.wsUpdateCompare({ version: 'R2.0.44', build: 'b1' }, { version: 'R2.0.44', build: 'b2', summary: 'Fix charts' }, false);
  assert.equal(newerBuild.hasUpdate, true);
  assert.equal(newerBuild.updateKey, 'b2');

  const waitingOnly = ctx.wsUpdateCompare({ version: 'R2.0.44', build: 'b1' }, {}, true);
  assert.equal(waitingOnly.hasUpdate, true);
  assert.equal(waitingOnly.updateKey, 'sw-waiting');

  // Auto-modal safety guards
  assert.equal(ctx.wsUpdateCanAutoPromptModal({ routePage: 'home', typing: false, overlayOpen: false }), true);
  assert.equal(ctx.wsUpdateCanAutoPromptModal({ routePage: 'home', typing: true }), false);
  assert.equal(ctx.wsUpdateCanAutoPromptModal({ routePage: 'dedit', typing: false }), false);
  assert.equal(ctx.wsUpdateCanAutoPromptModal({ routePage: 'home', pushPromptOpen: true }), false);
  assert.equal(ctx.wsUpdateCanAutoPromptModal({ isOfficeAdmin: true, oaDirty: true }), false);

  // Reload blockers & warning UI
  assert.equal(ctx.wsUpdateReloadBlockers({ pendingCount: 0, failedCount: 0, dirtyAdmin: false }).hasBlockers, false);
  assert.equal(ctx.wsUpdateReloadBlockers({ pendingCount: 2, failedCount: 0, dirtyAdmin: false }).hasBlockers, true);

  // About view displays check button when idle, update button when available
  const aboutIdle = ctx.aboutView();
  assert.ok(aboutIdle.includes('wsCheckForUpdates({manual:true})'));
  assert.ok(aboutIdle.includes('Check for updates'));

  ctx.ui.appUpdate = { status: 'available', hasUpdate: true, updateKey: 'b2', remoteVersion: 'R2.0.45', remoteBuild: 'b2', summary: 'Clinical polish' };
  const aboutAvail = ctx.aboutView();
  assert.ok(aboutAvail.includes('wsOpenUpdateModal()'));
  assert.ok(aboutAvail.includes('Update available · R2.0.45'));

  // Banner & compact centered confirmation sheet + warning box
  ctx.ui.appUpdateBanner = true;
  const bannerHtml = ctx.wsUpdateBannerHtml();
  assert.ok(bannerHtml.includes('App update available'));
  assert.ok(bannerHtml.includes('wsOpenUpdateModal()'));

  ctx.ui.appUpdateBanner = false;
  ctx.ui.appUpdateModal = true;
  const modalClean = ctx.wsUpdateConfirmOverlay();
  assert.ok(modalClean.includes('App update available'));
  assert.ok(!modalClean.includes('Clinical polish'));
  assert.ok(!modalClean.includes('Update PsychOasis'));
  assert.ok(!modalClean.includes('Update Ward Sync'));
  assert.ok(modalClean.includes('wsApplyAppUpdate(false)'));
  assert.ok(!modalClean.includes('Unsaved or unsent changes'));

  ctx.myOutbox = () => [{ status: 'pending' }];
  ctx.ui.appUpdateWarnConfirm = true;
  const modalWarn = ctx.wsUpdateConfirmOverlay();
  assert.ok(modalWarn.includes('Unsaved or unsent changes'));
  assert.ok(modalWarn.includes('1 unsent entry'));
  assert.ok(modalWarn.includes('wsApplyAppUpdate(true)'));
});

test('WhatsApp-like Ward Chat module supports chronological bubbles, replies, reactions, realtime, and Home shortcut', async () => {
  const wchatMatch = html.match(/const WCHAT_REACTIONS =[\s\S]*?(?=\n\/\/ =========================================================================\n\/\/ WARD SYNC — MORE PAGE)/);
  assert.ok(wchatMatch, 'Ward Chat block must exist in index.html');

  // Realtime + Ward Chat navigation labels
  assert.match(html, /"ward_broadcasts","ward_broadcast_reads","ward_broadcast_reactions"/);
  assert.match(html, /broadcast:"Ward Chat"/);
  assert.match(html, /if\(kind==="broadcast"\) return "Ward Chat"/);

  const rpcCalls = [];
  let busyCalls = 0;
  const sampleMsgs = [
    {
      id: 'bc_old',
      body: 'Old message beyond edit window',
      audience: 'everyone',
      patient_id: null,
      patient_label: null,
      sender_id: 'u1',
      sender_name: 'Dr Alom',
      sender_role: 'resident',
      created_at: new Date(Date.now() - 35 * 60 * 1000).toISOString(),
      edited_at: null,
      reply_to_id: null,
      reply_preview: null,
      seen_count: 1,
      seen_by_me: true,
      seen_by: [{ id: 'u2', name: 'Dr Priya', read_at: new Date().toISOString() }],
      reactions: []
    },
    {
      id: 'bc_1',
      body: 'Need ECG paper in Male ward #M-02 <script>bad</script>',
      audience: 'everyone',
      patient_id: 'p1',
      patient_label: 'M-02 · Patient A',
      sender_id: 'u2',
      sender_name: 'Dr Priya',
      sender_role: 'resident',
      created_at: new Date(Date.now() - 25 * 3600 * 1000).toISOString(),
      edited_at: null,
      reply_to_id: null,
      reply_preview: null,
      seen_count: 2,
      seen_by_me: true,
      seen_by: [{ id: 'u1', name: 'Dr Alom', read_at: new Date().toISOString() }],
      reactions: [{ emoji: '👍', count: 1, me: false, users: [{ id: 'u2', name: 'Dr Priya' }] }]
    },
    {
      id: 'bc_2',
      body: 'On it, bringing rolls now',
      audience: 'residents',
      patient_id: null,
      patient_label: null,
      sender_id: 'u1',
      sender_name: 'Dr Alom',
      sender_role: 'resident',
      created_at: new Date(Date.now() - 120 * 1000).toISOString(),
      edited_at: null,
      reply_to_id: 'bc_1',
      reply_preview: { id: 'bc_1', sender_id: 'u2', sender_name: 'Dr Priya', body: 'Need ECG paper', deleted: false },
      seen_count: 1,
      seen_by_me: true,
      seen_by: [{ id: 'u2', name: 'Dr Priya', read_at: new Date().toISOString() }],
      reactions: []
    },
    {
      id: 'bc_3',
      body: 'Morning round at 9 AM sharp @Patient A',
      audience: 'faculty',
      patient_id: 'p1',
      patient_label: 'M-02 · Patient A',
      sender_id: 'u3',
      sender_name: 'Prof. Roy',
      sender_role: 'consultant',
      created_at: new Date(Date.now() - 30 * 1000).toISOString(),
      edited_at: null,
      reply_to_id: null,
      reply_preview: null,
      seen_count: 0,
      seen_by_me: false,
      seen_by: [],
      reactions: [{ emoji: '✅', count: 2, me: true, users: [{ id: 'u3', name: 'Prof. Roy' }, { id: 'u1', name: 'Dr Alom' }] }]
    }
  ];

  const ctx = {
    Math, Date, Number, String, Boolean, Array, Set, JSON, Promise,
    Object, RegExp, encodeURIComponent,
    BACK_ICON: '<svg/>',
    S: {
      userId: 'u1',
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'anon',
      broadcasts: sampleMsgs.slice(),
      beds: [{ id: 'b1', no: 'M-02', active: true, patientId: 'p1' }],
      patients: [{ id: 'p1', name: 'Patient A', status: 'admitted' }]
    },
    ui: { _bcastHydrated: 1, bcast: { aud: 'everyone', text: '', replyTo: null, editId: null, filter: 'all', q: '' } },
    route: { page: 'home', id: null },
    sessionTok: 'tok-123',
    user: () => ({ id: 'u1', displayName: 'Dr Alom', role: 'resident' }),
    normRole: (r) => r || 'resident',
    canBroadcast: () => true,
    statusClass: () => 'live',
    statusLabel: () => 'Live',
    statusDot: () => '<span class="dot live"></span>',
    isNurse: () => false,
    r146SyncedAt: () => 0,
    patient: (id) => (id === 'p1' ? { id: 'p1', name: 'Patient A', status: 'admitted' } : null),
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    rel: () => '1m ago',
    ico: (n) => `<ico-${n}/>`,
    uid: (p) => `${p}_new`,
    render: () => {},
    toast: () => {},
    setBusy: () => { busyCalls++; },
    setTimeout: () => 0,
    clearTimeout: () => {},
    clinicianCopy: (m) => m,
    document: { getElementById: () => null },
    window: { matchMedia: () => ({ matches: false }) },
    navigator: {},
    fetch: async () => ({ ok: true }),
    sb: {
      rpc: async (name, args) => {
        rpcCalls.push({ name, args });
        if (name === 'ward_broadcast_react') {
          const reacted = [{ emoji: args.p_emoji, count: 2, me: true, users: [{ id: 'u2', name: 'Dr Priya' }, { id: 'u1', name: 'Dr Alom' }] }];
          return { data: { ok: true, reactions: reacted }, error: null };
        }
        if (name === 'ward_broadcast_send') return { data: { ok: true, id: args.p_id, notification_id: null }, error: null };
        if (name === 'ward_broadcast_edit') {
          const hit = sampleMsgs.find((m) => m.id === args.p_id);
          if (hit) {
            hit.body = args.p_body;
            hit.edited_at = new Date().toISOString();
          }
          return { data: { ok: true, id: args.p_id, edited_at: hit?.edited_at }, error: null };
        }
        if (name === 'ward_broadcast_delete') return { data: { ok: true, id: args.p_id }, error: null };
        if (name === 'ward_broadcast_list') return { data: { ok: true, rows: sampleMsgs }, error: null };
        return { data: { ok: true }, error: null };
      }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(wchatMatch[0], ctx);

  // Home unread shortcut summarizes unread count + latest message
  const homeCard = ctx.wchatHomeCard('mobile');
  assert.ok(homeCard.includes('Ward Chat'));
  assert.ok(homeCard.includes('1 new'));
  assert.ok(homeCard.includes('Prof. Roy: M-02'));

  // Main Ward Chat timeline renders dividers, escaped body, quote-reply, ticks, reactions, sync chip, and composer without Enter-to-send
  ctx.route.page = 'broadcast';
  const viewHtml = ctx.broadcastView();
  assert.ok(viewHtml.includes('wchat-day-divider'));
  assert.ok(viewHtml.includes('1 unread message'));
  assert.ok(viewHtml.includes('&lt;script&gt;bad&lt;/script&gt;') && !viewHtml.includes('<script>bad</script>'));
  assert.ok(viewHtml.includes('wchat-quote') && viewHtml.includes('Need ECG paper'));
  assert.ok(viewHtml.includes('✓✓'));
  assert.ok(viewHtml.includes('Residents only') && viewHtml.includes('Faculty only'));
  assert.ok(viewHtml.includes('To: <b>Everyone</b>'));
  assert.ok(viewHtml.includes('wchat-sync-chip') && viewHtml.includes('Synced'));
  assert.ok(!/id="bcasttxt"[^>]*onkeydown=/i.test(viewHtml), 'Enter key must not submit Ward Chat composer');

  // Calling wchatHandleKeyDown with Enter must not trigger sendBroadcast
  ctx.ui.bcast.text = 'Line 1\nLine 2';
  ctx.wchatHandleKeyDown({ key: 'Enter', preventDefault: () => {} });
  assert.equal(rpcCalls.filter((c) => c.name === 'ward_broadcast_send').length, 0);
  ctx.ui.bcast.text = '';

  // Reaction toggle calls ward_broadcast_react and updates message state + reactor names
  await ctx.wchatReact('bc_1', '👍');
  assert.equal(rpcCalls.find((c) => c.name === 'ward_broadcast_react')?.args?.p_emoji, '👍');
  assert.equal(sampleMsgs[1].reactions[0].me, true);
  assert.deepEqual(sampleMsgs[1].reactions[0].users.map((u) => u.name), ['Dr Priya', 'Dr Alom']);

  // Options menu shows both reactor names grouped by emoji AND Seen by readers
  ctx.ui.wchatMsgId = 'bc_1';
  const reactedMenuHtml = ctx.wchatMsgActionsOverlay();
  assert.ok(reactedMenuHtml.includes('Reactions') && reactedMenuHtml.includes('Dr Priya, Dr Alom'), 'Options menu must show who reacted');
  assert.ok(reactedMenuHtml.includes('Seen by') && reactedMenuHtml.includes('Dr Alom'), 'Options menu must show Seen by alongside reactors');
  assert.ok(ctx.wchatMessagesHtml().includes('title="👍 Dr Priya, Dr Alom"'), 'Reaction pill should expose reactor names in title tooltip');
  ctx.ui.wchatMsgId = null;

  // Action modal shows reader names, Edit and Delete within 30m, delete confirm dialog, and expiry hint after 30m
  ctx.ui.wchatMsgId = 'bc_2';
  const actionHtml = ctx.wchatMsgActionsOverlay();
  assert.ok(actionHtml.includes('Dr Priya'));
  assert.ok(actionHtml.includes('Edit message'));
  assert.ok(actionHtml.includes('Delete for everyone'));

  // Clicking Delete opens WhatsApp-style confirmation before calling deleteBroadcast
  ctx.wchatRequestDelete('bc_2');
  const confirmHtml = ctx.wchatMsgActionsOverlay();
  assert.ok(confirmHtml.includes('Delete message?'));
  assert.ok(confirmHtml.includes('Delete for everyone'));
  ctx.wchatCancelDeleteConfirm();
  assert.equal(ctx.ui.wchatDeleteConfirm, false);

  ctx.ui.wchatMsgId = 'bc_old';
  const expiredActionHtml = ctx.wchatMsgActionsOverlay();
  assert.ok(!expiredActionHtml.includes('Edit message'), 'Messages older than 30 minutes cannot be edited');
  assert.ok(!expiredActionHtml.includes('Delete for everyone'), 'Messages older than 30 minutes cannot be deleted');
  assert.ok(expiredActionHtml.includes('available for 30 min'), 'Expired own messages explain 30-min edit/delete window');
  ctx.ui.wchatMsgId = null;

  // Bubbles support right-click contextmenu, long-press touch/pointer hold, and bottom-left 3-dot button without shape-shifting hover bar
  const msgsHtml = ctx.wchatMessagesHtml();
  assert.ok(msgsHtml.includes('oncontextmenu="return wchatBubbleContext'));
  assert.ok(msgsHtml.includes('ontouchstart="wchatTouchStart'));
  assert.ok(msgsHtml.includes('onmousedown="wchatPointerDown'));
  assert.ok(msgsHtml.includes('wchat-dots-btn'));
  assert.ok(!msgsHtml.includes('wchat-hover-acts'), 'Hover bar beside bubble must be removed to avoid shape shifting');
  assert.ok(actionHtml.includes('wchat-act-row') && actionHtml.includes('wchat-react-tray'), 'Popup must present Row 1 actions and Row 2 reactions cleanly');
  assert.ok(actionHtml.includes('id="wchatActSheet"') && !actionHtml.includes('is-confirm'), 'Anchored message popup must omit is-confirm modal centering');
  // Test anchored placement function bounds + transform-origin
  const popBox = { offsetWidth: 260, offsetHeight: 92, style: {} };
  const fakeBubble = { classList: { contains: (c) => c === 'mine' }, getBoundingClientRect: () => ({ left: 110, top: 220, right: 376, bottom: 300, width: 266, height: 80 }) };
  ctx.document = {
    documentElement: { clientWidth: 390, clientHeight: 844 },
    getElementById: (id) => id === 'wchatActSheet'
      ? { classList: { contains: () => false }, querySelector: (s) => (s === '.wchat-act-box' ? popBox : null) }
      : (id === 'wchat-msg-bc_2' ? { querySelector: (s) => (s === '.wchat-bubble' ? fakeBubble : null) } : null)
  };
  ctx.ui.wchatMsgId = 'bc_2';
  ctx.ui.wchatAnchor = { id: 'bc_2', pointX: 120, rect: null };
  ctx.wchatPlaceMsgActions();
  assert.equal(popBox.style.left, '116px');
  assert.equal(popBox.style.top, '306px');
  assert.ok(popBox.style.transformOrigin.endsWith(' 0px'), 'Below-bubble popup must emerge from top edge touching the bubble');
  ctx.ui.wchatMsgId = null;
  ctx.ui.wchatAnchor = null;

  // Edit flow updates body via ward_broadcast_edit without blocking setBusy veil and shows Edited indicator
  ctx.wchatStartEdit('bc_2');
  assert.equal(ctx.ui.bcast.editId, 'bc_2');
  assert.ok(ctx.broadcastView().includes('Editing message'));
  ctx.ui.bcast.text = 'Updated: bringing 2 rolls now';
  await ctx.sendBroadcast();
  const editCall = rpcCalls.find((c) => c.name === 'ward_broadcast_edit');
  assert.ok(editCall);
  assert.equal(editCall.args.p_id, 'bc_2');
  assert.equal(editCall.args.p_body, 'Updated: bringing 2 rolls now');
  assert.ok(ctx.wchatMessagesHtml().includes('wchat-edited') && ctx.wchatMessagesHtml().includes('Edited'));

  // Optimistic toggle before RPC resolves removes/adds current user cleanly and migration exposes users array
  const origRpc = ctx.sb.rpc;
  ctx.sb.rpc = async (name) => {
    if (name === 'ward_broadcast_react') return { data: { ok: true }, error: null };
    return { data: { ok: true }, error: null };
  };
  await ctx.wchatReact('bc_1', '❤️');
  assert.deepEqual(
    JSON.parse(JSON.stringify(sampleMsgs[1].reactions.find((r) => r.emoji === '❤️')?.users || [])),
    [{ id: 'u1', name: 'Dr Alom' }]
  );
  await ctx.wchatReact('bc_1', '❤️');
  assert.equal(sampleMsgs[1].reactions.find((r) => r.emoji === '❤️'), undefined);
  ctx.sb.rpc = origRpc;
  const migSql = fs.readFileSync(path.resolve(import.meta.dirname, '../migrations/r2_0_36_ward_chat_reaction_names.sql'), 'utf8');
  assert.match(migSql, /'users',\s*rx\.users/);
  assert.match(migSql, /public\.ward_broadcast_list/);
  assert.match(migSql, /public\.ward_broadcast_react/);

  // Quote-reply + long message (>400 chars) sends optimistically without blocking setBusy veil
  ctx.wchatStartReply('bc_1');
  ctx.ui.bcast.text = 'x'.repeat(650);
  await ctx.sendBroadcast();
  const sendCall = rpcCalls.find((c) => c.name === 'ward_broadcast_send');
  assert.ok(sendCall);
  assert.equal(sendCall.args.p_reply_to_id, 'bc_1');
  assert.equal(sendCall.args.p_body.length, 650);

  // Optimistic delete removes message immediately without setBusy
  await ctx.deleteBroadcast('bc_2');
  assert.ok(rpcCalls.some((c) => c.name === 'ward_broadcast_delete' && c.args.p_id === 'bc_2'));
  assert.ok(!ctx.S.broadcasts.some((m) => m.id === 'bc_2'));
  assert.equal(busyCalls, 0, 'Ward Chat send/edit/delete must never trigger full-screen blocking veil');

  // Shell renders Ward Chat fullscreen: hides <header class="top">, side-nav, and bottom <nav class="nav">
  const appOverlaysFn = html.match(/function appOverlaysHtml\(mode\)\{[\s\S]*?\n\}/)?.[0];
  const shellFn = html.match(/function shell\(inner, shellOpts\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(appOverlaysFn && shellFn, 'appOverlaysHtml() and shell() must exist');
  const shellCtx = {
    Set, Date, String,
    user: () => ({ displayName: 'Dr Alom', role: 'resident', designation: 'PG2' }),
    route: { page: 'broadcast', id: null },
    nav: { tab: 'more' },
    ui: { ctab: 'in', notifyInbox: [] },
    S: { unit: { name: 'Psychiatry' } },
    WS_MORE_PAGES: ['broadcast'],
    BACK_ICON: '<svg/>',
    patient: () => null,
    bedObj: () => null,
    wardSyncIsDesktopNavWide: () => false,
    wardSyncIsMoreTabletWide: () => false,
    isConsultant: () => false,
    hasResidentPermission: () => true,
    isNurse: () => false,
    canAdmin: () => false,
    canWrite: () => true,
    currentShift: () => 'morning',
    shiftHours: () => '8am-2pm',
    shiftLabel: () => 'Morning',
    dutyRecord: () => null,
    statusLabel: () => 'Live',
    statusClass: () => 'live',
    statusDot: () => '<span class="dot live"></span>',
    r146SyncedAt: () => 0,
    ico: (n) => `<ico-${n}/>`,
    navIco: (n) => `<nav-${n}/>`,
    esc: (s) => String(s ?? ''),
    greet: () => 'Hello',
    photoFace: () => '',
    profileInitials: () => 'DA',
    homeSyncSlot: () => '',
    stampSheetEnter: (s) => s,
    document: { documentElement: { classList: { contains: () => false } } },
    window: { matchMedia: () => ({ matches: false }) }
  };
  [
    'wsNavActiveKey', 'wsMoreItemHeader', 'wsMoreMenuHtml', 'wsUpdateBannerHtml',
    'pushBlockedBannerHtml', 'r151Dock', 'livePanels', 'notifySetOverlay',
    'pushLaunchPromptOverlay', 'wsUpdateConfirmOverlay', 'wchatMsgActionsOverlay',
    'userEditOverlay', 'addUserOverlay', 'myPhoneOverlay', 'photoOverlays',
    'seFormOverlay', 'disPreviewOverlay', 'consEditOverlay', 'pickOverlay',
    'confirmOverlay', 'bdftAdminSheetOverlay', 'bdftResidentModalOverlay',
    'bdftBedPickerOverlay', 'bdftOccupiedModalOverlay', 'bdftUnavailableModalOverlay',
    'bdftConsecPopupOverlay', 'wsAnnouncementOverlay', 'wsPopupHistoryOverlay',
    'r17DischargeWarnHtml', 'busyVeil'
  ].forEach((fn) => { shellCtx[fn] = () => ''; });
  vm.createContext(shellCtx);
  vm.runInContext(appOverlaysFn + '\n' + shellFn, shellCtx);
  const fullShellHtml = shellCtx.shell('<div class="wchat-shell">chat</div>');
  assert.ok(!fullShellHtml.includes('<header class="top'), 'Ward Chat fullscreen must hide app header bar');
  assert.ok(!fullShellHtml.includes('<aside class="side-nav'), 'Ward Chat fullscreen must hide side nav');
  assert.ok(!fullShellHtml.includes('<nav class="nav'), 'Ward Chat fullscreen must hide bottom navigation');
  assert.ok(fullShellHtml.includes('<main class="main wchat-full-main">'), 'Ward Chat must use wchat-full-main');

  shellCtx.route.page = 'bdft';
  const bdftShellHtml = shellCtx.shell('<div id="bdft-root">bdft</div>');
  assert.ok(!bdftShellHtml.includes('<header class="top'), 'BDFT fullscreen must hide app header bar');
  assert.ok(!bdftShellHtml.includes('<aside class="side-nav'), 'BDFT fullscreen must hide side nav');
  assert.ok(!bdftShellHtml.includes('<nav class="nav'), 'BDFT fullscreen must hide bottom navigation');
  assert.ok(bdftShellHtml.includes('<main class="main bdft-full-main">'), 'BDFT must use bdft-full-main');

  for (const rootTab of ['home', 'patients', 'more']) {
    shellCtx.route.page = rootTab;
    const out = shellCtx.shell(`<div>${rootTab}</div>`);
    assert.ok(out.includes('<header class="top'), `${rootTab} keeps header bar`);
    assert.ok(out.includes('<nav class="nav">'), `${rootTab} keeps bottom navigation`);
  }

  for (const moreSub of ['handover', 'census', 'observe', 'ect', 'tasks', 'activity', 'setup', 'ward', 'users', 'about', 'connection', 'myorders', 'fixedbeds', 'profile', 'pgts', 'rosters', 'pgrosters', 'facultyrosters', 'reports', 'announcements']) {
    shellCtx.route.page = moreSub;
    const subOut = shellCtx.shell(`<div>${moreSub}</div>`);
    assert.ok(!subOut.includes('<nav class="nav'), `More subpage ${moreSub} must hide bottom navigation`);
    assert.ok(subOut.includes('ws-no-nav-main'), `More subpage ${moreSub} should drop bottom nav padding clearance`);
  }
});

test('BDFT 4-step guided wizard flows through Beds -> Staff -> Review/Reassign -> Publish with Undo and Edit mode', () => {
  const wizStart = html.indexOf('// ==================== BDFT 4-STEP GUIDED WIZARD ====================');
  const setupStart = html.indexOf('// ==================== BDFT SETTINGS VIEW ====================');
  assert.ok(wizStart > 0 && setupStart > wizStart, 'BDFT wizard section must exist before setup section');
  const wizCode = html.slice(wizStart, setupStart);

  // Include pure helpers needed by wizard + reassignment conflict preview
  const canonSnip = [
    html.match(/function bdftCanonBed\(code\)\s*\{[\s\S]*?\n\}/)?.[0],
    html.match(/function bdftBedsMatch\(a,\s*b\)\s*\{[\s\S]*?\n\}/)?.[0],
    html.match(/function bdftToWardBedNo\(code\)\s*\{[\s\S]*?\n\}/)?.[0],
    html.match(/function parseBedCode\(code\)\s*\{[\s\S]*?\n\}/)?.[0],
    html.match(/function bdftAreBedsConsecutive\(codeA,\s*codeB\)\s*\{[\s\S]*?\n\}/)?.[0],
    html.match(/function createsConsecutiveConflict\(bedList,\s*candidateBed\)\s*\{[\s\S]*?\n\}/)?.[0],
    html.match(/function bdftFindConsecutiveConflictsInList\(bedList\)\s*\{[\s\S]*?\n\}/)?.[0],
    html.match(/function bdftCollectDistributionConflicts\([\s\S]*?\n\}/)?.[0],
    html.match(/function bdftConsecSummaryText\([\s\S]*?\n\}/)?.[0],
    html.match(/function bdftDistributeBatchOrphans\([\s\S]*?\n\}/)?.[0],
    html.match(/function bdftMatchBed\(b,\s*q,\s*sections\)\s*\{[\s\S]*?\n\}/)?.[0],
    html.match(/function bdftDocInitials\(name\)\{[\s\S]*?\n\}/)?.[0]
  ].join('\n');

  const rootEl = { innerHTML: '' };
  const docMap = { 'bdft-root': rootEl };
  const stubEl = () => ({ innerHTML: '', textContent: '', classList: { remove() {}, add() {}, toggle() {} }, querySelector: () => null, querySelectorAll: () => [] });
  const ctx = {
    Math, Date, Number, String, Boolean, Array, Set, Map, JSON, Object, RegExp, CSS: { escape: (x) => x },
    document: {
      getElementById: (id) => docMap[id] || stubEl(),
      activeElement: null
    },
    window: { confirm: () => true },
    S: {
      sections: [{ id: 'sec-m', name: 'Male', active: true }],
      beds: [
        { id: 'b1', no: 'M-01', sectionId: 'sec-m', active: true, currentPatientId: 'p1', patientId: 'p1' },
        { id: 'b2', no: 'M-02', sectionId: 'sec-m', active: true, currentPatientId: 'p2', patientId: 'p2' },
        { id: 'b3', no: 'M-03', sectionId: 'sec-m', active: true, currentPatientId: 'p3', patientId: 'p3' }
      ]
    },
    YEAR_ORDER: ['2nd Year'],
    allResidents: ['Dr Asha', 'Dr Ravi'],
    residentData: { '2nd Year': ['Dr Asha', 'Dr Ravi'] },
    abbreviations: { 'Dr Asha': 'ASH', 'Dr Ravi': 'RAV' },
    configuration: { fixedBedMatrix: { 'Dr Asha': 'M-01, M-03', 'Dr Ravi': 'M-02' } },
    AppState: {
      selectedOccupiedBeds: ['M-01', 'M-02', 'M-03'],
      selectedUnavailable: [],
      distribution: null,
      undoStack: [],
      selectedBed: null,
      bedsAssigned: 0
    },
    ui: { bdftEditMode: false, bdftWizStep: 1, bdftWizManualBeds: false, bdftWizSec: 'all', bdftBedSearchQuery: '', _bdftWizInputsDirty: true, bdftConsecPopup: null, bdftWizConsecAck: false },
    ensureConfiguration: () => {},
    occupied: () => ctx.S.beds.slice(),
    bdftGetPatientForBed: (c) => ({ name: 'Pt ' + c }),
    wsMainScroller: () => null,
    toast: () => {},
    render: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    deepClone: (x) => JSON.parse(JSON.stringify(x)),
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    bdftToggleDoctorUnavailable: (docName) => {
      const i = ctx.AppState.selectedUnavailable.indexOf(docName);
      if (i >= 0) ctx.AppState.selectedUnavailable.splice(i, 1);
      else ctx.AppState.selectedUnavailable.push(docName);
    },
    bdftToggleBatchUnavailable: () => {},
    bdftSaveCurrentEdits: () => {},
    bdftCancelCurrentEdit: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(canonSnip + '\n' + wizCode, ctx);

  // Step 1 renders single clean card ("3 occupied beds" + "Do you want to adjust manually?" + Yes/No), hiding bed grid until Yes
  ctx.bdftMountGenerate(rootEl);
  assert.ok(rootEl.innerHTML.includes('3 occupied beds'));
  assert.ok(rootEl.innerHTML.includes('Do you want to adjust manually?'));
  assert.ok(rootEl.innerHTML.includes('>Yes<') && rootEl.innerHTML.includes('>No<'));
  assert.ok(!rootEl.innerHTML.includes('bdft-wiz-bed-sections'), 'Bed grid stays collapsed unless user clicks Yes');
  ctx.bdftWizShowManualBeds(true);
  assert.ok(rootEl.innerHTML.includes('M-01') && rootEl.innerHTML.includes('Male'), 'Clicking Yes opens manual beds grid');
  ctx.bdftWizShowManualBeds(false);
  assert.ok(!rootEl.innerHTML.includes('bdft-wiz-bed-sections'));

  // Step 2 renders 4-column batch-grouped short names only, heading, and "Continue"
  ctx.bdftWizGo(2);
  assert.ok(rootEl.innerHTML.includes('Please select Unavailable PGTs'));
  assert.ok(rootEl.innerHTML.includes('bdft-wiz-doc-grid-4'));
  assert.ok(rootEl.innerHTML.includes('ASH') && rootEl.innerHTML.includes('RAV'));
  assert.ok(!rootEl.innerHTML.includes('>Dr Asha<') && !rootEl.innerHTML.includes('>Dr Ravi<'), 'Step 2 shows short names only');
  assert.ok(rootEl.innerHTML.includes('>Continue<'));
  ctx.bdftWizToggleDocUnavail('Dr Ravi');
  assert.ok(rootEl.innerHTML.includes('1/2 on duty') && rootEl.innerHTML.includes('is-off'));

  // Step 3 heading & tap-to-assign without any popup modal
  ctx.AppState.selectedUnavailable = [];
  ctx.ui._bdftWizInputsDirty = true;
  ctx.bdftWizGo(3);
  assert.ok(rootEl.innerHTML.includes('Tap a bed for manual assignment'));
  assert.ok(ctx.AppState.distribution);
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Asha'].length, 2);

  // Tap M-02 selects bed without opening any popup modal; tapping Dr Asha's row reassigns M-02 directly, triggering grenade popup until undone
  ctx.bdftClickBed('M-02', 'doctor', 'Dr Ravi', '2nd Year');
  assert.equal(ctx.ui.bdftConsecPopup, null, 'Selecting a bed must not open a popup residents list');
  assert.equal(ctx.AppState.selectedBed?.code, 'M-02');
  ctx.bdftRowClick(null, 'Dr Asha', '2nd Year');
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Asha'].length, 3);
  assert.ok(ctx.ui.bdftConsecPopup, 'Moving M-02 onto Dr Asha (holding M-01 & M-03) pops grenade warning');
  assert.equal(ctx.AppState.selectedBed, null);
  assert.equal(ctx.AppState.undoStack.length, 1);
  ctx.bdftUndoMove();
  ctx.ui.bdftConsecPopup = null;
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Asha'].length, 2);
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Ravi'].length, 1);

  // Step 4 renders compact Publish bar + PNG export button + Ready pill
  ctx.bdftWizGo(4);
  assert.ok(rootEl.innerHTML.includes('Confirm &amp; Publish') || rootEl.innerHTML.includes('Confirm & Publish'));
  assert.ok(rootEl.innerHTML.includes('✓ Ready'));
  assert.ok(rootEl.innerHTML.includes('✓ Publish'));
  assert.ok(rootEl.innerHTML.includes('bdft-export-sheet'));

  // Edit mode renders Step 3 directly without the 4-step tablist
  ctx.ui.bdftEditMode = true;
  ctx.bdftMountGenerate(rootEl);
  assert.ok(rootEl.innerHTML.includes('Tap a bed for manual assignment'));
  assert.ok(rootEl.innerHTML.includes('Save changes'));
  assert.ok(!rootEl.innerHTML.includes('bdft-wiz-stepper'));
});

test('BDFT Step 4 Export PNG succeeds without #distribution-card using #bdft-export-sheet / canvas fallback', async () => {
  const fnStart = html.indexOf('function bdftFallbackBoardCanvas(');
  const fnEnd = html.indexOf('// ==================== BDFT SETTINGS VIEW ====================');
  assert.ok(fnStart > 0 && fnEnd > fnStart, 'bdftFallbackBoardCanvas and bdftExportPng must exist');
  const exportCode = html.slice(fnStart, fnEnd);

  let downloaded = null;
  const toasts = [];
  const expCtx = {
    Math, Date, Array, Object, String, Promise,
    AppState: {
      distribution: {
        dateStr: '26 December 2026',
        tiers: { '1st Year': { 'Dr Priyanshu': [{ code: 'F-21' }, { code: 'D-05' }] } },
        orphans: []
      }
    },
    YEAR_ORDER: ['1st Year'],
    abbreviations: { 'Dr Priyanshu': 'PK' },
    bdftDocInitials: (n) => n.slice(0, 2).toUpperCase(),
    toast: (m, k) => toasts.push({ m, k }),
    window: {},
    document: {
      documentElement: { getAttribute: () => 'light' },
      body: { appendChild() {}, removeChild() {} },
      getElementById: (id) => (id === 'bdft-export-sheet' ? { id: 'bdft-export-sheet' } : null),
      createElement: (tag) => tag === 'canvas'
        ? {
            width: 0, height: 0,
            getContext: () => ({ scale() {}, fillRect() {}, fillText() {}, fillStyle: '', font: '' }),
            toDataURL: () => 'data:image/png;base64,iVBORw0KGgo='
          }
        : { href: '', download: '', click() { downloaded = { href: this.href, download: this.download }; } }
    }
  };
  vm.createContext(expCtx);
  vm.runInContext(exportCode, expCtx);

  await expCtx.bdftExportPng(true);
  assert.ok(!toasts.some((t) => /No distribution card/i.test(t.m)), 'Must not fail with No distribution card error');
  assert.ok(downloaded && downloaded.download.includes('26 December 2026.png'));
  assert.ok(toasts.some((t) => t.k === 'ok' && /PNG downloaded/i.test(t.m)));
});

test('Ward Chat bed tag translator mirrors Fixed Bed Setup shorthand (#F25 -> #F-25, #M1 -> #M-01)', async () => {
  const bdftMatch = html.match(/\/\* BDFT_RULES_START[\s\S]*?\/\* BDFT_TRANSLATOR_END \*\//);
  const wchatMatch = html.match(/const WCHAT_REACTIONS =[\s\S]*?(?=\n\/\/ =========================================================================\n\/\/ WARD SYNC — MORE PAGE)/);
  assert.ok(bdftMatch, 'Fixed Bed translator block must exist');
  assert.ok(wchatMatch, 'Ward Chat block must exist');

  const rpcCalls = [];
  const beds = [
    { id: 'b_m01', no: 'M-01', sectionId: 'sec_m', active: true, patientId: 'p1' },
    { id: 'b_m02', no: 'M-02', sectionId: 'sec_m', active: true, patientId: null },
    { id: 'b_m10', no: 'M-10', sectionId: 'sec_m', active: true, patientId: null },
    { id: 'b_mx05', no: 'MX-05', sectionId: 'sec_m', active: false, patientId: null },
    { id: 'b_f25', no: 'F-25', sectionId: 'sec_f', active: true, patientId: 'p2' },
    { id: 'b_iso26', no: 'Iso-26', sectionId: 'sec_i', active: true, patientId: 'p3' },
    { id: 'b_pc01', no: 'PC-01', sectionId: 'sec_pc', active: true, patientId: null },
    { id: 'b_d03', no: 'D-03', sectionId: 'sec_d', active: true, patientId: null },
    { id: 'b_e28', no: 'E-28', sectionId: 'sec_e', active: true, patientId: null }
  ];
  const patients = [
    { id: 'p1', name: 'Patient Alpha', status: 'admitted' },
    { id: 'p2', name: 'Patient Beta', status: 'admitted' },
    { id: 'p3', name: 'Patient Gamma', status: 'observation' }
  ];
  const suggestEl = { innerHTML: '' };
  const countEl = { textContent: '', classList: { toggle() {} } };
  const sendBtnEl = { disabled: true };
  const textAreaEl = {
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    style: {},
    focused: false,
    focus() { this.focused = true; },
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  };

  const ctx = {
    Map, Set, Array, Object, String, Number, Boolean, Date, Math, JSON, Promise, RegExp, encodeURIComponent,
    BACK_ICON: '<svg/>',
    S: {
      userId: 'u1',
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'anon',
      sections: [
        { id: 'sec_m', name: 'Male', sortOrder: 1 },
        { id: 'sec_f', name: 'Female', sortOrder: 2 },
        { id: 'sec_i', name: 'Isolation', sortOrder: 3 },
        { id: 'sec_pc', name: 'Paying Cabin', sortOrder: 4 },
        { id: 'sec_d', name: 'De-addiction', sortOrder: 5 },
        { id: 'sec_e', name: 'E Ward', sortOrder: 6 }
      ],
      beds,
      patients,
      broadcasts: []
    },
    ui: { _bcastHydrated: 1, bcast: { aud: 'everyone', text: '', replyTo: null, editId: null, filter: 'all', q: '' } },
    route: { page: 'broadcast', id: null },
    sessionTok: 'tok-123',
    user: () => ({ id: 'u1', displayName: 'Dr Alom', role: 'resident' }),
    normRole: (r) => r || 'resident',
    canBroadcast: () => true,
    statusClass: () => 'live',
    statusLabel: () => 'Live',
    statusDot: () => '<span class="dot live"></span>',
    isNurse: () => false,
    r146SyncedAt: () => 0,
    patient: (id) => patients.find((p) => p.id === id) || null,
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    rel: () => '1m ago',
    ico: (n) => `<ico-${n}/>`,
    uid: (p) => `${p}_test`,
    render: () => {},
    toast: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    clinicianCopy: (m) => m,
    document: {
      activeElement: textAreaEl,
      getElementById: (id) => {
        if (id === 'bcasttxt') return textAreaEl;
        if (id === 'wchat-suggest') return suggestEl;
        if (id === 'wchat-count') return countEl;
        if (id === 'wchat-send-btn') return sendBtnEl;
        return null;
      }
    },
    window: { matchMedia: () => ({ matches: false }) },
    navigator: {},
    fetch: async () => ({ ok: true }),
    sb: {
      rpc: async (name, args) => {
        rpcCalls.push({ name, args });
        if (name === 'ward_broadcast_list') return { data: { ok: true, rows: ctx.S.broadcasts.slice() }, error: null };
        return { data: { ok: true, id: args.p_id }, error: null };
      }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(bdftMatch[0] + '\n' + wchatMatch[0], ctx);

  // Autocomplete suggestions work on bare '#' and shorthand queries (#F25, #M1, #iso26, #pc1, #ddc3)
  assert.equal(ctx.broadcastSuggest('#').length, 8);
  const sugF25 = ctx.broadcastSuggest('#f25');
  assert.equal(sugF25[0].token, 'F-25');
  assert.equal(sugF25[0].exactFromQuery, true);
  assert.equal(sugF25[0].pid, 'p2');
  const sugM1 = ctx.broadcastSuggest('Review #m1');
  assert.equal(sugM1[0].token, 'M-01');
  assert.equal(sugM1[0].exactFromQuery, true);
  assert.ok(sugM1.some((h) => h.token === 'M-10'));
  assert.equal(ctx.broadcastSuggest('#iso26')[0].token, 'Iso-26');
  assert.equal(ctx.broadcastSuggest('#p1')[0].token, 'PC-01');
  assert.equal(ctx.broadcastSuggest('#ddc3')[0].token, 'D-03');
  assert.equal(ctx.broadcastSuggest('#male2')[0].token, 'M-02');
  assert.ok(ctx.wchatSuggestHtml('#f25').includes('#f25 → #F-25'));

  // Picking a mid-sentence suggestion replaces just the active #token and preserves trailing text
  textAreaEl.value = 'Shift #f25 please';
  textAreaEl.selectionStart = textAreaEl.selectionEnd = 10;
  ctx.pickBroadcastTag('#', 'F-25', 'p2', 'F-25 · Patient Beta');
  assert.equal(textAreaEl.value, 'Shift #F-25 please');
  assert.equal(textAreaEl.selectionStart, 12);

  // Live typing holds active token mid-word, then translates immediately once completed by space/punctuation/newline or paste
  textAreaEl.value = 'Check #f25';
  textAreaEl.selectionStart = textAreaEl.selectionEnd = 10;
  ctx.wchatHandleInput(textAreaEl, {});
  assert.equal(textAreaEl.value, 'Check #f25');
  assert.ok(suggestEl.innerHTML.includes('#F-25'));

  textAreaEl.value = 'Check #f25 ';
  textAreaEl.selectionStart = textAreaEl.selectionEnd = 11;
  ctx.wchatHandleInput(textAreaEl, {});
  assert.equal(textAreaEl.value, 'Check #F-25 ');
  assert.equal(textAreaEl.selectionStart, 12);

  textAreaEl.value = 'See #m1, #ddc3\nnext';
  textAreaEl.selectionStart = textAreaEl.selectionEnd = 15;
  ctx.wchatHandleInput(textAreaEl, {});
  assert.equal(textAreaEl.value, 'See #M-01, #D-03\nnext');

  // Paste translates valid beds immediately while leaving non-bed/inactive/unknown hashtags untouched
  textAreaEl.value = 'Shift #f25 to #iso26 (#pc1) #urgent #mx5 #Z99';
  textAreaEl.selectionStart = textAreaEl.selectionEnd = textAreaEl.value.length;
  ctx.wchatHandleInput(textAreaEl, { inputType: 'insertFromPaste' });
  assert.equal(textAreaEl.value, 'Shift #F-25 to #Iso-26 (#PC-01) #urgent #mx5 #Z99');

  // resolveBroadcastTag handles shorthand directly
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.resolveBroadcastTag('Check #f25 asap'))), { id: 'p2', label: 'F-25 · Patient Beta' });
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.resolveBroadcastTag('See #m1'))), { id: 'p1', label: 'M-01 · Patient Alpha' });
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.resolveBroadcastTag('Watch #i26'))), { id: 'p3', label: 'Iso-26 · Patient Gamma' });

  // Send translates trailing shorthand without trailing space and attaches resolved patient
  textAreaEl.value = 'Review #f25';
  await ctx.sendBroadcast();
  const sent = rpcCalls.find((c) => c.name === 'ward_broadcast_send');
  assert.equal(sent.args.p_body, 'Review #F-25');
  assert.equal(sent.args.p_patient_id, 'p2');
  assert.equal(sent.args.p_patient_label, 'F-25 · Patient Beta');

  // Edit translates trailing shorthand as well and updates resolved patient
  ctx.wchatStartEdit(sent.args.p_id);
  textAreaEl.value = 'Actually check #m1';
  await ctx.sendBroadcast();
  const edited = rpcCalls.find((c) => c.name === 'ward_broadcast_edit');
  assert.equal(edited.args.p_body, 'Actually check #M-01');
  assert.equal(edited.args.p_patient_id, 'p1');
  assert.equal(edited.args.p_patient_label, 'M-01 · Patient Alpha');

  // Shorthand search query matches normalized bed code and inline mention excludes punctuation
  ctx.ui.bcast.q = '#m1';
  const filteredHtml = ctx.wchatMessagesHtml();
  assert.ok(filteredHtml.includes('#M-01'));
  assert.equal(ctx.wchatFormatBodyHtml('(#F-25), #Iso-26.'), '(<span class="wchat-mention">#F-25</span>), <span class="wchat-mention">#Iso-26</span>.');
});

test('Unified navigation stack, onscreen Back, sub-state restoration, and Android system Back behave consistently', async () => {
  const coreMatch = html.match(/let route=\{page:"home"[\s\S]*?(?=function cloudOn\(\))/);
  const ovMatch = html.match(/function overlayOpen\(\)\{[\s\S]*?(?=function stampSheetEnter)/);
  assert.ok(coreMatch && ovMatch, 'Navigation engine and overlay helpers must exist in index.html');

  const histEntries = [{ state: { wsHist: 1, wsDepth: 0, wsOverlayHist: 0, wsModalHist: 0, tab: 'home', root: 'home', rootSub: null, stack: [] }, url: '#/home' }];
  let histIdx = 0;
  const popListeners = [];
  const flushPop = () => new Promise((r) => setTimeout(r, 0));

  const mockHistory = {
    get state() { return histEntries[histIdx]?.state ?? null; },
    pushState(state, _title, url) {
      histEntries.splice(histIdx + 1);
      histEntries.push({ state: JSON.parse(JSON.stringify(state)), url });
      histIdx = histEntries.length - 1;
    },
    replaceState(state, _title, url) {
      histEntries[histIdx] = { state: JSON.parse(JSON.stringify(state)), url };
    },
    back() { mockHistory.go(-1); },
    go(delta) {
      const next = Math.max(0, Math.min(histEntries.length - 1, histIdx + Number(delta || 0)));
      histIdx = next;
      const evState = histEntries[histIdx]?.state ?? null;
      setTimeout(() => {
        for (const fn of popListeners) fn({ state: evState });
      }, 0);
    }
  };

  let ctx;
  const syncRenderOverlayHist = () => {
    const depth = ctx.overlayDepth();
    const targetOverlayHist = (ctx.ui.r16More ? 1 : 0) + depth;
    const st = mockHistory.state;
    if (!ctx._navInPop && !ctx._navSkipPop) {
      if (targetOverlayHist > ctx._navOverlayHist) {
        while (ctx._navOverlayHist < targetOverlayHist) {
          ctx._navOverlayHist += 1;
          ctx._navHistDepth += 1;
          mockHistory.pushState(ctx.navHistoryPayload(ctx._navHistDepth), '', ctx.navHash());
        }
      } else if (targetOverlayHist < ctx._navOverlayHist) {
        const diff = ctx._navOverlayHist - targetOverlayHist;
        ctx._navOverlayHist = targetOverlayHist;
        if (diff > 0 && ctx._navHistDepth >= diff) {
          ctx._navHistDepth -= diff;
          ctx._navSkipPop += 1;
          mockHistory.go(-diff);
        }
      }
    }
    void st;
  };

  ctx = {
    Object, Array, Set, Map, String, Number, Boolean, Date, Math, JSON, RegExp, encodeURIComponent,
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; }, clearTimeout,
    renderHeld: false,
    MSEU: null,
    LABU: null,
    RDEL: null,
    BACK_ICON: '<svg/>',
    S: { userId: 'u1', patients: [{ id: 'p1', name: 'A' }, { id: 'p_dis', name: 'Dis' }], beds: [], sections: [] },
    window: {
      addEventListener(ev, fn) { if (ev === 'popstate') popListeners.push(fn); },
      matchMedia: () => ({ matches: false })
    },
    document: {
      documentElement: { classList: { remove() {}, toggle() {}, contains: () => false } },
      addEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null
    },
    history: mockHistory,
    patient: (id) => ctx.S.patients.find((x) => x.id === id) || null,
    bedObj: () => null,
    occupied: () => [],
    dueFor: () => [],
    openTasks: () => [],
    isOfficeAdmin: () => false,
    isConsultant: () => false,
    phoneFieldsWipe() {},
    r16MoreClose() { ctx.ui.r16More = null; ctx.render({ force: 1 }); },
    render(opts) {
      if (!(opts && opts.nav) && !ctx._navInPop && !ctx._navSkipPop) ctx.navUpdateCurrentSub();
      syncRenderOverlayHist();
    },
    bdftResolveMode() { return ctx.ui.bdftMode || 'menu'; },
    bdftWizCurrentStep() { return Math.max(1, Math.min(4, Number(ctx.ui.bdftWizStep || 1))); },
    bdftWizGo(next) {
      const prev = ctx.bdftWizCurrentStep();
      ctx.ui.bdftWizStep = next;
      if (next > prev) ctx.navPushSubStep('bdft');
      else if (next < prev) ctx.navPopSubStepTo('bdft', (s) => !!(s && s.bdftMode === 'generate' && Number(s.bdftWizStep || 1) <= next));
    },
    bdftWizShowManualBeds(open) {
      const want = !!open;
      const was = !!ctx.ui.bdftWizManualBeds;
      ctx.ui.bdftWizManualBeds = want;
      if (want && !was) ctx.navPushSubStep('bdft');
      else if (!want && was) ctx.navPopSubStepTo('bdft', (s) => !!(s && s.bdftMode === 'generate' && Number(s.bdftWizStep || 1) === 1 && !s.bdftWizManualBeds));
    }
  };

  vm.createContext(ctx);
  vm.runInContext(
    coreMatch[0] + '\n' + ovMatch[0] +
    '\nObject.defineProperties(this, Object.getOwnPropertyDescriptors({ get route(){return route}, set route(v){route=v}, get nav(){return nav}, get ui(){return ui}, get _navInPop(){return _navInPop}, get _navSkipPop(){return _navSkipPop}, get _navOverlayHist(){return _navOverlayHist}, set _navOverlayHist(v){_navOverlayHist=v}, get _navHistDepth(){return _navHistDepth}, set _navHistDepth(v){_navHistDepth=v}, set _navSkipPop(v){_navSkipPop=v}, navCaptureSub, navApplySub, navUpdateCurrentSub, navHistoryPayload, syncRoute, navHash, applyNavState, goTab, go, navUnwindTo, navPushSubStep, navPopSubStepTo, navBackLabel, back, overlayOpen, overlayDepth, popTopOverlay, clearOverlayState, dismissOverlay }));',
    ctx
  );

  // 1. Cross-tab path from Home MUST return to exact immediate parent, NEVER More main menu or wrong list
  ctx.go('broadcast'); // Home -> Ward Chat
  assert.equal(ctx.route.page, 'broadcast');
  ctx.go('snap', 'p1'); // Ward Chat -> Patient
  assert.equal(ctx.route.page, 'snap');
  ctx.go('record', 'p1'); // Patient -> History
  assert.equal(ctx.route.page, 'record');

  ctx.back();
  assert.equal(ctx.route.page, 'snap', 'Onscreen back from History returns to Patient');
  assert.equal(ctx.route.id, 'p1');
  await flushPop();

  ctx.back();
  assert.equal(ctx.route.page, 'broadcast', 'Onscreen back from Patient opened from Ward Chat returns to Ward Chat (not Patients list)');
  await flushPop();

  ctx.back();
  assert.equal(ctx.route.page, 'home', 'Onscreen back from Ward Chat opened from Home returns to Home (not More main menu)');
  await flushPop();
  assert.equal(histIdx, 0, 'Onscreen back rewinds browser history instead of pushing a forward ping-pong loop');

  // 2. Android system back after onscreen back never ping-pongs back onto closed pages
  ctx.goTab('more'); // histIdx 1 (More)
  ctx.go('observe'); // histIdx 2 (Observation)
  ctx.go('snap', 'p1'); // histIdx 3 (Patient from Observation)
  ctx.back(); // closes Patient -> lands on Observation (histIdx -> 2)
  assert.equal(ctx.route.page, 'observe');
  await flushPop();
  assert.equal(histIdx, 2);

  mockHistory.back(); // Android system back from Observation -> MUST go straight to More (histIdx 1), NOT back to Patient
  await flushPop();
  assert.equal(ctx.route.page, 'more');
  mockHistory.back(); // Android system back -> Home
  await flushPop();
  assert.equal(ctx.route.page, 'home');

  // 3. Sub-page state restoration across cross-page trails (Recent Discharges, Delirium filter, Notification inbox)
  ctx.ui.ctab = 'out';
  ctx.ui.disListOnly = true;
  ctx.go('census');
  ctx.ui.ctab = 'in'; // mutate later or visit other page
  ctx.ui.disListOnly = false;
  ctx.back(); // back to Home
  await flushPop();
  assert.equal(ctx.route.page, 'home');

  ctx.ui.ptag = 'delirium';
  ctx.go('patients');
  assert.equal(ctx.route.page, 'patients');
  ctx.go('snap', 'p1');
  ctx.ui.ptag = ''; // cleared elsewhere
  ctx.back();
  assert.equal(ctx.route.page, 'patients');
  assert.equal(ctx.ui.ptag, 'delirium', 'Back restores filtered Patients filter state');
  await flushPop();
  ctx.back();
  assert.equal(ctx.route.page, 'home');
  await flushPop();

  // 4. Ward Settings -> Beds -> Back returns cleanly to Ward Settings hub (no go('ward') loop)
  ctx.goTab('more');
  ctx.go('ward');
  ctx.go('ward', 'beds');
  assert.equal(ctx.route.page, 'ward');
  assert.equal(ctx.route.id, 'beds');
  ctx.back();
  assert.equal(ctx.route.page, 'ward');
  assert.equal(ctx.route.id, null);
  await flushPop();
  ctx.back();
  assert.equal(ctx.route.page, 'more');
  await flushPop();

  // 5. Patient Edit save unwinds cleanly instead of pushing [snap, pedit, snap]
  ctx.goTab('patients');
  ctx.go('snap', 'p1');
  ctx.go('pedit', 'p1');
  ctx.navUnwindTo('snap', 'p1');
  assert.equal(ctx.route.page, 'snap');
  await flushPop();
  ctx.back();
  assert.equal(ctx.route.page, 'patients', 'Back after saving Patient Edit returns to Patients, not back into Edit');
  await flushPop();

  // 6. Multi-step BDFT wizard backs out Manual -> Ask -> Menu -> More via both onscreen Back and Android Back
  ctx.goTab('more');
  ctx.ui.bdftMode = 'menu';
  ctx.go('bdft');
  ctx.ui.bdftMode = 'generate';
  ctx.ui.bdftWizStep = 1;
  ctx.ui.bdftWizManualBeds = false;
  ctx.go('bdft');
  ctx.bdftWizShowManualBeds(true);
  ctx.bdftWizGo(2);
  ctx.bdftWizGo(3);
  assert.equal(ctx.ui.bdftWizStep, 3);
  ctx.back(); // Step 3 -> Step 2
  assert.equal(ctx.ui.bdftWizStep, 2);
  await flushPop();
  mockHistory.back(); // Android back Step 2 -> Step 1 Manual
  await flushPop();
  assert.equal(ctx.ui.bdftWizStep, 1);
  assert.equal(ctx.ui.bdftWizManualBeds, true);
  ctx.back(); // Step 1 Manual -> Step 1 Ask
  assert.equal(ctx.ui.bdftWizManualBeds, false);
  await flushPop();
  ctx.back(); // Step 1 Ask -> BDFT Menu
  assert.equal(ctx.ui.bdftMode, 'menu');
  await flushPop();
  ctx.back(); // BDFT Menu -> More
  assert.equal(ctx.route.page, 'more');
  await flushPop();

  // 7. Stacked overlays close one-by-one on Android System Back without leaving the current page
  ctx.goTab('home');
  ctx.go('broadcast');
  ctx.ui.wchatMsgId = 'bc1';
  ctx.ui.wchatDeleteConfirm = true;
  ctx.render(); // pushes 2 overlay entries
  assert.equal(ctx._navOverlayHist, 2);
  mockHistory.back(); // Android back #1 closes delete confirm
  await flushPop();
  assert.equal(ctx.route.page, 'broadcast');
  assert.equal(ctx.ui.wchatDeleteConfirm, false);
  assert.equal(ctx.ui.wchatMsgId, 'bc1');
  mockHistory.back(); // Android back #2 closes message popup, still in Ward Chat
  await flushPop();
  assert.equal(ctx.route.page, 'broadcast');
  assert.equal(ctx.ui.wchatMsgId, null);
  mockHistory.back(); // Android back #3 exits Ward Chat to Home
  await flushPop();
  assert.equal(ctx.route.page, 'home');

  // 8. Static check: Ward Settings, Handover, Rosters, Fixed Beds, Patients include onscreen back triggers and bottom nav uses goTab
  assert.match(html, /wsWardSettingsHub\(\)\{[\s\S]{0,800}class="back back-btn"[\s\S]{0,120}onclick="back\(\)"/);
  assert.match(html, /function wardPageShell\(title,inner\)\{[\s\S]{0,300}onclick="back\(\)"[\s\S]{0,200}onclick="back\(\)"/);
  assert.match(html, /function handoverView\(\)\{[\s\S]{0,1800}class="back back-btn"[^>]+onclick="back\(\)"/);
  assert.match(html, /function fixedBedsAdminView\(\)\{[\s\S]{0,450}class="back back-btn"[^>]+onclick="back\(\)"/);
  assert.match(html, /onclick="goTab\('home'\)"[\s\S]{0,150}onclick="goTab\('patients'\)"[\s\S]{0,150}onclick="goTab\('more'\)"/);
});

test('Compact, Intern, Nurse, BDFT, and Tablet sub-pages keep onscreen Back fixed in the header bar', () => {
  const appOverlaysFn = html.match(/function appOverlaysHtml\(mode\)\{[\s\S]*?\n\}/)?.[0];
  const shellFn = html.match(/function shell\(inner, shellOpts\)\{[\s\S]*?\n\}/)?.[0];
  const internFn = html.match(/function internShell\(inner\)\{[\s\S]*?\n\}/)?.[0];
  const nurseFn = html.match(/function nurseShell\(inner\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(appOverlaysFn && shellFn && internFn && nurseFn, 'appOverlaysHtml, shell, internShell, and nurseShell must exist');

  // 1. Resident / Consultant / Admin shell()
  const shellCtx = {
    Set, Date, String, Array,
    user: () => ({ displayName: 'Dr Alom', role: 'resident', designation: 'PG2' }),
    route: { page: 'home', id: null },
    nav: { tab: 'home', root: 'home', stack: [] },
    ui: { ctab: 'in', notifyInbox: [] },
    S: { unit: { name: 'Psychiatry' } },
    WS_MORE_PAGES: ['activity', 'ward', 'pgrosters', 'fixedbeds', 'handover', 'tasks', 'census'],
    BACK_ICON: '<svg class="ico-back"/>',
    patient: () => null,
    bedObj: () => null,
    wardSyncIsDesktopNavWide: () => false,
    wardSyncIsMoreTabletWide: () => false,
    isConsultant: () => false,
    hasResidentPermission: () => true,
    isNurse: () => false,
    canAdmin: () => false,
    canWrite: () => true,
    currentShift: () => 'morning',
    shiftHours: () => '8am-2pm',
    shiftLabel: () => 'Morning',
    dutyRecord: () => null,
    statusLabel: () => 'Live',
    statusClass: () => 'live',
    statusDot: () => '<span class="dot live"></span>',
    r146SyncedAt: () => 0,
    ico: (n) => `<ico-${n}/>`,
    navIco: (n) => `<nav-${n}/>`,
    esc: (s) => String(s ?? ''),
    greet: () => 'Hello',
    photoFace: () => '',
    profileInitials: () => 'DA',
    homeSyncSlot: () => '',
    stampSheetEnter: (s) => s,
    document: { documentElement: { classList: { contains: () => false } } },
    window: { matchMedia: () => ({ matches: false }) }
  };
  [
    'wsNavActiveKey', 'wsMoreItemHeader', 'wsMoreMenuHtml', 'wsUpdateBannerHtml',
    'pushBlockedBannerHtml', 'r151Dock', 'livePanels', 'notifySetOverlay',
    'pushLaunchPromptOverlay', 'wsUpdateConfirmOverlay', 'wchatMsgActionsOverlay',
    'userEditOverlay', 'addUserOverlay', 'myPhoneOverlay', 'photoOverlays',
    'seFormOverlay', 'disPreviewOverlay', 'consEditOverlay', 'pickOverlay',
    'confirmOverlay', 'bdftAdminSheetOverlay', 'bdftResidentModalOverlay',
    'bdftBedPickerOverlay', 'bdftOccupiedModalOverlay', 'bdftUnavailableModalOverlay',
    'bdftConsecPopupOverlay', 'wsAnnouncementOverlay', 'wsPopupHistoryOverlay',
    'r17DischargeWarnHtml', 'busyVeil'
  ].forEach((fn) => { shellCtx[fn] = () => ''; });
  vm.createContext(shellCtx);
  vm.runInContext(appOverlaysFn + '\n' + shellFn, shellCtx);

  // Root tabs omit .ws-fixed-back
  for (const rootPage of ['home', 'patients', 'more']) {
    shellCtx.route = { page: rootPage, id: null };
    shellCtx.nav = { tab: rootPage, root: rootPage, stack: [] };
    const out = shellCtx.shell('<div>Body</div>');
    const topMatch = out.match(/<header class="top[\s\S]*?<\/header>/);
    assert.ok(topMatch, `Root page ${rootPage} must render <header class="top">`);
    assert.ok(!topMatch[0].includes('ws-fixed-back'), `Root page ${rootPage} must not render fixed back button`);
  }

  // Compact inner pages + stacked patients render fixed .ws-fixed-back inside <header class="top">
  for (const [innerPage, stack] of [
    ['activity', [{ page: 'activity', id: null }]],
    ['ward', [{ page: 'ward', id: null }]],
    ['pgrosters', [{ page: 'pgrosters', id: null }]],
    ['record', [{ page: 'snap', id: 'p1' }, { page: 'record', id: 'p1' }]],
    ['census', [{ page: 'census', id: null }]],
    ['patients', [{ page: 'patients', id: null }]]
  ]) {
    shellCtx.route = { page: innerPage, id: null };
    shellCtx.nav = { tab: 'more', root: 'home', stack };
    const out = shellCtx.shell('<div>Inner</div>');
    const topMatch = out.match(/<header class="top[\s\S]*?<\/header>/);
    assert.ok(topMatch, `Inner page ${innerPage} must render <header class="top">`);
    assert.ok(topMatch[0].includes('class="ws-compact-left"'), `${innerPage} header should wrap left slot in .ws-compact-left`);
    assert.ok(topMatch[0].includes('ws-fixed-back') && topMatch[0].includes('onclick="back()"'), `${innerPage} header must include fixed Back button`);
  }

  // 2. Intern shell()
  const internCtx = {
    String, Array,
    esc: (s) => String(s ?? ''),
    user: () => ({ id: 'i1', displayName: 'Intern', role: 'intern' }),
    route: { page: 'home', id: null },
    nav: { tab: 'home', root: 'home', stack: [] },
    patient: () => null,
    bedObj: () => null,
    statusClass: () => 'live',
    statusLabel: () => 'Live',
    statusDot: () => '<span class="dot"></span>',
    greet: () => 'Hello',
    photoFace: () => '',
    profileInitials: () => 'IN',
    homeSyncSlot: () => '',
    internNavHtml: () => '<nav></nav>',
    ivBarHtml: () => '',
    livePanels: () => '',
    wsUpdateBannerHtml: () => '',
    wsUpdateConfirmOverlay: () => '',
    wsAnnouncementOverlay: () => '',
    wsPopupHistoryOverlay: () => '',
    stampSheetEnter: (s) => s,
    vitalsSheetOverlay: () => '',
    pickOverlay: () => '',
    confirmOverlay: () => '',
    busyVeil: () => '',
    BACK_ICON: '<svg class="ico-back"/>',
    ui: {}
  };
  vm.createContext(internCtx);
  vm.runInContext(appOverlaysFn + '\n' + internFn, internCtx);

  for (const rootPage of ['home', 'ivitals', 'ireports']) {
    internCtx.route = { page: rootPage, id: null };
    internCtx.nav = { tab: rootPage === 'home' ? 'home' : rootPage, root: rootPage, stack: [] };
    const out = internCtx.internShell('<div>Intern</div>');
    assert.ok(!out.includes('ws-fixed-back'), `Intern root tab ${rootPage} must not render fixed Back button`);
  }
  internCtx.route = { page: 'ireport', id: 'p1' };
  internCtx.nav = { tab: 'ireports', root: 'ireports', stack: [{ page: 'ireport', id: 'p1' }] };
  const ireportOut = internCtx.internShell('<div>Lab report</div>');
  const ireportTop = ireportOut.match(/<header class="top[\s\S]*?<\/header>/);
  assert.ok(ireportTop && ireportTop[0].includes('ws-fixed-back') && ireportTop[0].includes('onclick="back()"'), 'Intern ireport must include fixed header Back button');

  // 3. Nurse shell() + nurseMedLogView inline class
  const nurseCtx = {
    String, Array,
    esc: (s) => String(s ?? ''),
    user: () => ({ id: 'n1', username: 'sister', displayName: 'Sister', role: 'nurse' }),
    route: { page: 'home', id: null },
    nav: { tab: 'home', root: 'home', stack: [] },
    patient: () => null,
    bedObj: () => null,
    statusClass: () => 'live',
    statusLabel: () => 'Live',
    statusDot: () => '<span class="dot"></span>',
    greet: () => 'Hello',
    homeSyncSlot: () => '',
    nurseNavHtml: () => '<nav></nav>',
    wsUpdateBannerHtml: () => '',
    wsUpdateConfirmOverlay: () => '',
    wsAnnouncementOverlay: () => '',
    wsPopupHistoryOverlay: () => '',
    stampSheetEnter: (s) => s,
    pickOverlay: () => '',
    confirmOverlay: () => '',
    busyVeil: () => '',
    BACK_ICON: '<svg class="ico-back"/>',
    ui: {}
  };
  vm.createContext(nurseCtx);
  vm.runInContext(appOverlaysFn + '\n' + nurseFn, nurseCtx);

  for (const rootPage of ['home', 'patients']) {
    nurseCtx.route = { page: rootPage, id: null };
    nurseCtx.nav = { tab: rootPage, root: rootPage, stack: [] };
    const out = nurseCtx.nurseShell('<div>Nurse</div>');
    assert.ok(!out.includes('ws-fixed-back'), `Nurse root tab ${rootPage} must not render fixed Back button`);
  }
  nurseCtx.route = { page: 'nlog', id: 'p1' };
  nurseCtx.nav = { tab: 'patients', root: 'patients', stack: [{ page: 'snap', id: 'p1' }, { page: 'nlog', id: 'p1' }] };
  const nlogOut = nurseCtx.nurseShell('<div>Log</div>');
  const nlogTop = nlogOut.match(/<header class="top[\s\S]*?<\/header>/);
  assert.ok(nlogTop && nlogTop[0].includes('ws-fixed-back') && nlogTop[0].includes('onclick="back()"'), 'Nurse Medication Log (nlog) must include fixed header Back button');
  assert.match(html, /function nurseMedLogView\(\)[\s\S]*ws-inline-back/, 'nurseMedLogView inline Back button must carry .ws-inline-back so fixed header suppresses duplicate button');

  // 4. Split-scroll BDFT + duplicate suppression + desktop sticky rules
  assert.match(html, /#app\.app\s*>\s*\.main\.bdft-full-main[\s\S]*overflow:\s*hidden!important/);
  assert.match(html, /#app\.app\s*>\s*\.main\.bdft-full-main\s*#bdft-root[\s\S]*overflow-y:\s*auto!important/);
  assert.match(html, /#app\.app\.ws-has-fixed-back\s*>\s*\.top\.roster-top/);
  assert.match(html, /#app\.app\.ws-has-fixed-back\s*>\s*\.main:not\(\.bdft-full-main\):not\(\.wchat-full-main\)\s+button\.back\.back-btn/);
  assert.match(html, /wsMainScroller\(\)\{[\s\S]*route\.page==="bdft"[\s\S]*getElementById\("bdft-root"\)/);
  assert.match(html, /el\.classList\.toggle\("ws-has-fixed-back",\s*!!el\.querySelector\(":scope > \.top \.ws-fixed-back"\)\)/);
  assert.match(html, /\.ws-snap-back-bar[\s\S]*position:\s*sticky!important/);
});

test('Admin-only server push popups enforce admin gate, support changelogs/greetings/updates, push dispatch, and all-role routing', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const migrationSql = fs.readFileSync(path.join(rootDir, 'migrations', 'r2_0_34_admin_popups.sql'), 'utf8');
  const edgeTs = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'dispatch-notification', 'index.ts'), 'utf8');
  const swJs = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');

  // 1. SQL migration enforces strict admin gate, multi-session read resolution, RLS, and push constraints
  assert.match(migrationSql, /alter table public\.ward_popup_messages enable row level security/i);
  assert.match(migrationSql, /alter table public\.ward_popup_reads enable row level security/i);
  assert.match(migrationSql, /lower\(coalesce\(r\.role,\s*''\)\)\s*=\s*'admin'/i);
  assert.match(migrationSql, /from public\.ward_intern_sessions ws/i);
  assert.match(migrationSql, /from public\.ward_nurse_sessions ws/i);
  assert.match(migrationSql, /from private\.office_admin_sessions ws/i);
  assert.match(migrationSql, /'announcement'[\s\S]*'announcements'[\s\S]*'announcement_targets'/);

  // 2. Edge function verifies admin caller and routes announcement_targets + popup_id
  assert.match(edgeTs, /event\.event_type === "announcement" \|\| event\.recipient_scope === "announcement_targets"/);
  assert.match(edgeTs, /String\(caller\.role \|\| ""\)\.toLowerCase\(\) !== "admin"/);
  assert.match(edgeTs, /popup_id:\s*String\(event\.metadata\?\.popup_id \|\| ""\)/);
  assert.ok(swJs.includes('popup_id: data.popup_id || null'), 'Service worker must preserve popup_id on notification click');

  // 3. Frontend Admin Server Push & Popup module runs cleanly in VM
  const modStart = html.indexOf('// ==================== ADMIN SERVER PUSH & POPUP ANNOUNCEMENTS ====================');
  const modEnd = html.indexOf('function notifySettingsHtml()', modStart);
  assert.ok(modStart > 0 && modEnd > modStart, 'Admin popup module must exist before notifySettingsHtml');
  const modCode = html.slice(modStart, modEnd);

  const lsStore = new Map();
  const rpcCalls = [];
  const sentBroadcasts = [];
  const fetchCalls = [];
  const copiedLinks = [];
  const toastLog = [];
  let isAdminUser = false;
  let typingActive = false;
  let navTo = null;
  let rendered = 0;

  const ctx = {
    Set, Array, Map, JSON, Object, String, Number, Boolean, Date, Math, Promise, URLSearchParams,
    APP_VERSION: '2.5',
    BACK_ICON: '<svg/>',
    S: { userId: 'u_res', supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'anon_k' },
    ui: { wsPopupItems: [], wsPopupAdminItems: [] },
    route: { page: 'home', id: null },
    navigator: { onLine: true, clipboard: { writeText: async (txt) => { copiedLinks.push(txt); } } },
    sessionVerified: true,
    sessionTok: 'tok-123',
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v))
    },
    user: () => ({ id: 'u_res', displayName: isAdminUser ? 'Dr Admin' : 'Dr Resident' }),
    canAdmin: () => isAdminUser,
    canBroadcast: () => true,
    isIntern: () => false,
    isNurse: () => false,
    isOfficeAdmin: () => false,
    wsShouldBlockWithInstallGate: () => false,
    wsCheckForUpdates: async () => {},
    overlayOpen: () => false,
    typingTarget: () => typingActive,
    ico: (n) => `<ico-${n}/>`,
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    stamp: () => '25 Dec · 19:10',
    rel: () => 'just now',
    go: (p, id) => { navTo = { p, id }; },
    toast: (m, t) => { toastLog.push({ m, t }); },
    setBusy: () => {},
    render: () => { rendered++; },
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; }, clearTimeout,
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      return { ok: true, json: async () => ({ ok: true, sent: 4, fcm_sent: 2 }) };
    },
    sb: {
      channel: () => ({
        on: () => ({ subscribe: () => {} }),
        subscribe: () => {},
        send: async (msg) => { sentBroadcasts.push(msg); }
      }),
      removeChannel: () => {},
      rpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        if (fn === 'ward_admin_popup_upsert') {
          return { data: { ok: true, id: 'pop_new_1', notification_id: 'notif-1', dispatch_required: !!args.p_send_push }, error: null };
        }
        if (fn === 'ward_admin_popup_list') {
          return { data: { ok: true, items: [{ id: 'pop_new_1', kind: 'greeting', theme: 'festive', title: 'Happy New Year', body: 'Warm wishes!', link_url: 'https://ward-command.vercel.app', target_roles: ['admin', 'resident'], active: true, is_live: true, seen_count: 1, dismissed_count: 0, audience_count: 10, created_at: '2026-12-25T13:30:00Z' }] }, error: null };
        }
        if (fn === 'ward_popup_inbox') {
          return { data: { ok: true, items: [{ id: 'pop_new_1', kind: 'greeting', theme: 'festive', title: 'Happy New Year', subtitle: '2027 Celebration', body: '- Safe shifts\n- Great year ahead <script>x</script>', cta_action: 'route_broadcast', cta_label: 'Open Ward Chat', dismiss_label: 'Cheers!', target_roles: ['admin', 'resident'], active: true, is_live: true, created_by_name: 'Dr Admin', created_at: '2026-12-25T13:30:00Z', seen_at: null, dismissed_at: null }] }, error: null };
        }
        if (fn === 'ward_popup_dismiss') {
          return { data: { ok: true }, error: null };
        }
        return { data: { ok: true }, error: null };
      }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(
    modCode + '\nObject.assign(this, { WS_POPUP_KINDS, wsPopupResolveTone, wsPopupRenderBodyHtml, wsPopupNormalizeUrl, wsPopupSafeHref, wsPopupExtractFirstUrl, wsPopupResolvedLink, wsPopupCopyActiveLink, wsPopupCopyDraftLink, wsPopupCopyItemLink, wsPopupEditItem, wsPopupActionAllowed, wsPopupUnreadCount, wsPopupBusyState, wsLoadPopups, wsAnnouncementOverlay, wsDismissPopup, announcementsView, wsAdminSavePopup, wsPopupApplyPreset, wsPopupEnsureForm, wsPopupPreviewDraft, wsPopupNotifSectionHtml });',
    ctx
  );

  // Non-admin user receives structured festive greeting safely (bullets + escaped XSS + CTA) and cannot see composer
  const nonAdminView = ctx.announcementsView();
  assert.ok(!nonAdminView.includes('ADMIN BROADCAST'), 'Non-admin users must not see admin composer controls');

  typingActive = true;
  await ctx.wsLoadPopups({ force: true });
  assert.equal(ctx.ui.wsPopupActiveId, undefined, 'Auto popup must defer while user is typing');
  typingActive = false;
  await ctx.wsLoadPopups({ force: true });
  assert.equal(ctx.ui.wsPopupActiveId, 'pop_new_1', 'Unread live popup opens cleanly once idle');

  const modalHtml = ctx.wsAnnouncementOverlay();
  assert.ok(modalHtml.includes('ws-pop-confetti') && modalHtml.includes('theme-festive'), 'Festive greeting renders celebratory header');
  assert.ok(modalHtml.includes('<ul class="ws-pop-list"><li>Safe shifts</li><li>Great year ahead &lt;script&gt;x&lt;/script&gt;</li></ul>'), 'Changelog/greeting bullets render safely with HTML escaped');
  assert.ok(modalHtml.includes('Open Ward Chat') && modalHtml.includes('Cheers!'));
  assert.ok(modalHtml.includes('25 Dec · 19:10'), 'Push popup footer retains timestamp');
  assert.ok(!modalHtml.includes('From Dr Admin') && !modalHtml.includes('Dr Admin'), 'Push popup must not display sender name at bottom');

  ctx.wsDismissPopup(true);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(ctx.ui.wsPopupActiveId, null);
  assert.equal(ctx.wsPopupUnreadCount(), 0);
  assert.deepEqual(navTo, { p: 'broadcast', id: undefined }, 'Action CTA executes navigation after dismiss');
  assert.ok(rpcCalls.some((c) => c.fn === 'ward_popup_dismiss' && c.args.p_popup_id === 'pop_new_1' && c.args.p_dismiss === true));

  // Admin user sees Compose + Sent & Active tabs, applies preset, previews, and publishes with push dispatch
  isAdminUser = true;
  const adminHtml = ctx.announcementsView();
  assert.ok(adminHtml.includes('ADMIN BROADCAST') && adminHtml.includes('Publish popup'));
  ctx.wsPopupApplyPreset('changelog');
  const form = ctx.wsPopupEnsureForm();
  assert.equal(form.kind, 'changelog');
  form.title = 'Build R2.0.45 Release Notes';
  form.body = '- Added admin push popups\n- Fixed header back button';
  form.send_push = true;
  ctx.wsPopupPreviewDraft();
  assert.ok(ctx.wsAnnouncementOverlay().includes('Preview') && ctx.wsAnnouncementOverlay().includes('Build R2.0.45 Release Notes'));
  ctx.ui.wsPopupPreview = null;

  await ctx.wsAdminSavePopup();
  assert.ok(rpcCalls.some((c) => c.fn === 'ward_admin_popup_upsert' && c.args.p_send_push === true));
  assert.equal(fetchCalls.length, 1, 'Enabled OS push toggle must invoke dispatch-notification Edge Function');
  assert.ok(fetchCalls[0].url.endsWith('/functions/v1/dispatch-notification'));
  assert.ok(sentBroadcasts.some((b) => b.event === 'popup_sync'), 'Publishing must broadcast live popup_sync signal');

  // Admin composer link field + Copy link button (draft, popup overlay, manage tab) & unsafe URL validation
  assert.match(adminHtml, /id="wsPopLinkInp"[^>]*placeholder="https:\/\/\.\.\."/);
  assert.match(adminHtml, /wsPopupCopyDraftLink\(this\)[^>]*>Copy link<\/button>/);
  assert.equal(ctx.wsPopupNormalizeUrl('forms.gle/abc123'), 'https://forms.gle/abc123');
  assert.equal(ctx.wsPopupNormalizeUrl('javascript:alert(1)'), null);
  assert.equal(ctx.wsPopupSafeHref('javascript:alert(1)'), '');

  const f2 = ctx.wsPopupEnsureForm();
  f2.title = 'Reinstall PsychOasis';
  f2.body = '- Uninstall old version and reinstall';
  f2.link_url = 'javascript:alert(1)';
  const savesBeforeInvalid = rpcCalls.filter((c) => c.fn === 'ward_admin_popup_upsert').length;
  await ctx.wsAdminSavePopup();
  assert.equal(rpcCalls.filter((c) => c.fn === 'ward_admin_popup_upsert').length, savesBeforeInvalid, 'Unsafe link scheme must be blocked before saving');

  f2.link_url = 'ward-command.vercel.app/guide';
  const copyDraftBtn = { textContent: 'Copy link' };
  assert.equal(await ctx.wsPopupCopyDraftLink(copyDraftBtn), true);
  assert.equal(copiedLinks.at(-1), 'https://ward-command.vercel.app/guide');
  assert.equal(copyDraftBtn.textContent, 'Copied');

  ctx.wsPopupPreviewDraft();
  const linkOverlayHtml = ctx.wsAnnouncementOverlay();
  assert.match(linkOverlayHtml, /class="ws-pop-link-card"><span class="ws-pop-link-url">https:\/\/ward-command\.vercel\.app\/guide<\/span><\/div>/);
  assert.doesNotMatch(linkOverlayHtml, /<a\b|href=/i, 'Popup link must be unclickable text');
  assert.match(linkOverlayHtml, /<div class="ws-pop-actions has-cta">\s*<button type="button" class="btn ws-pop-cta ws-pop-copy-btn" onclick="wsPopupCopyActiveLink\(this\)">Copy link<\/button>/, 'Popup action bar must prominently expose Copy link when a link is present');
  const copyActiveBtn = { textContent: 'Copy link' };
  assert.equal(await ctx.wsPopupCopyActiveLink(copyActiveBtn), true);
  assert.equal(copiedLinks.at(-1), 'https://ward-command.vercel.app/guide');

  // When a popup has both a navigation CTA and a link, the link card keeps its inline Copy link button alongside the CTA
  ctx.ui.wsPopupPreview = { id: 'p_both', kind: 'notice', title: 'Form', body: 'Open https://ward-command.vercel.app/form2 today.', cta_action: 'route_broadcast', cta_label: 'Open Ward Chat' };
  const pairedOverlayHtml = ctx.wsAnnouncementOverlay();
  assert.match(pairedOverlayHtml, /class="ws-pop-link-card"[\s\S]*https:\/\/ward-command\.vercel\.app\/form2[\s\S]*wsPopupCopyActiveLink\(this\)[^>]*>Copy link<\/button>/);
  assert.match(pairedOverlayHtml, /wsDismissPopup\(true\)">Open Ward Chat<\/button>/);
  assert.equal(ctx.wsPopupActionAllowed('copy_link'), true);
  ctx.ui.wsPopupPreview = null;

  await ctx.wsAdminSavePopup();
  const lastUpsert = rpcCalls.filter((c) => c.fn === 'ward_admin_popup_upsert').at(-1);
  assert.equal(lastUpsert.args.p_link_url, 'https://ward-command.vercel.app/guide');

  ctx.ui.wsPopupAdminTab = 'manage';
  const manageHtml = ctx.announcementsView();
  assert.match(manageHtml, /wsPopupCopyItemLink\('pop_new_1',this\)[^>]*>Copy link<\/button>/);
  assert.equal(await ctx.wsPopupCopyItemLink('pop_new_1'), true);
  assert.equal(copiedLinks.at(-1), 'https://ward-command.vercel.app');
  ctx.wsPopupEditItem('pop_new_1');
  assert.equal(ctx.wsPopupEnsureForm().link_url, 'https://ward-command.vercel.app');

  const linkMigSql = fs.readFileSync(path.join(rootDir, 'migrations', 'r2_0_37_admin_popup_link.sql'), 'utf8');
  assert.match(linkMigSql, /add column if not exists link_url text null/i);
  assert.match(linkMigSql, /p_link_url text default null::text/i);
  const copyCtaMigSql = fs.readFileSync(path.join(rootDir, 'migrations', 'r2_0_38_popup_copy_cta.sql'), 'utf8');
  assert.match(copyCtaMigSql, /'copy_link'/);
});

test('PsychOasis rebrand and flat Classic accent colours apply cleanly across app surfaces', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const privacyHtml = fs.readFileSync(path.join(rootDir, 'privacy.html'), 'utf8');
  const notFoundHtml = fs.readFileSync(path.join(rootDir, '404.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');

  assert.ok(html.includes('<title>PsychOasis</title>'));
  assert.ok(html.includes('<h1 class="about-name">PSYCHOASIS</h1>'));
  assert.ok(html.includes('<span class="oa-brand-mark">PO</span><div><small>PSYCHOASIS · OFFICE ADMINISTRATION</small>'));
  assert.ok(privacyHtml.includes('PsychOasis') && !/Ward Sync/i.test(privacyHtml));
  assert.ok(notFoundHtml.includes('PsychOasis') && !/Ward Sync/i.test(notFoundHtml));
  const swNonComment = swJs.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.ok(swJs.includes('"PsychOasis"') && !/Ward Command|Ward Sync/i.test(swNonComment));

  // Verify no user-facing Ward Sync / Ward Command string remains in index.html outside comments, styles, and internal identifiers
  const strippedHtml = html.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '');
  const userFacingLines = strippedHtml.split('\n').filter((line) => {
    if (!/ward\s*sync|ward\s*command/i.test(line)) return false;
    if (/^\s*\/\//.test(line)) return false;
    if (/localStorage|ward-command|ward-sync|style id=|function wardSync|wardSync[A-Z]|wsMoreMobileView/.test(line)) return false;
    return true;
  });
  assert.deepEqual(userFacingLines, [], 'No user-facing Ward Sync strings should remain in index.html');

  // Verify Classic accent theme tokens, palette swatches, and interactive controls use solid plain colours (no linear-gradient)
  const r218Match = html.match(/<style id="ward-sync-r218-theme-tokens">([\s\S]*?)<\/style>/);
  const r217Match = html.match(/<style id="ward-sync-r217-patient-button-gradients">([\s\S]*?)<\/style>/);
  assert.ok(r218Match && r217Match);
  assert.ok(!/linear-gradient/i.test(r218Match[1]), 'Classic palette theme tokens and controls must not use linear-gradient');
  assert.ok(!/linear-gradient/i.test(r217Match[1]), 'Patient navigation and filter pills must not use linear-gradient');
  assert.match(html, /violet:\{label:"Violet",day:\["#7C3AED","#7C3AED","#7C3AED"\],night:\["#7C3AED","#7C3AED","#7C3AED"\]\}/);
});

test('BDFT manual adjustments resist background Supabase pulls, concurrent renders, DOM morphs, and Edit mode pulls', async () => {
  const rulesMatch = html.match(/\/\* BDFT_RULES_START[\s\S]*?\/\* BDFT_RULES_END \*\//);
  const bdftStart = html.indexOf('// ==================== BDFT v7.0 NATIVE INTEGRATION ====================');
  const bdftEnd = html.indexOf('// ==================== BDFT SETTINGS VIEW ====================');
  const morphMatch = html.match(/function morphSame\(a,b\)\{[\s\S]*?\nfunction morphNode\(from,to,ctx\)\{[\s\S]*?\n\}/);
  assert.ok(rulesMatch && bdftStart > 0 && bdftEnd > bdftStart && morphMatch, 'BDFT blocks and morphNode must exist');

  // Verify doCloudPull and render guards exist in index.html
  assert.match(html, /const inBdftWork=[\s\S]{0,300}if\(sessionTok&&canWrite\(\)&&!isIntern\(\)&&!isConsultant\(\)&&!inBdftWork\)/);
  assert.match(html, /bdftMount\(\{bg:true\}\)/);
  assert.match(html, /bdftMount\(\{bg:!!opts\.bg\}\)/);

  const storageMap = new Map();
  let renderCount = 0;
  let routePage = 'bdft';
  const rootEl = {
    id: 'bdft-root',
    innerHTML: '',
    firstChild: null,
    scrollTop: 0,
    dataset: {},
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {}
  };
  const outputEl = { innerHTML: '' };
  const kpiEl = { innerHTML: '' };
  const docMap = {
    'bdft-root': rootEl,
    'bdft-distribution-output': outputEl,
    'bdft-wiz-step3-kpis': kpiEl
  };

  let tomorrowIso = '2026-12-27';
  const remoteCurrent = {
    id: 'bdft-20261227-old',
    planDate: tomorrowIso,
    status: 'current',
    version: 3,
    createdBy: 'r-asha',
    rows: [
      { bedId: 'b1', label: 'M-01', ownerId: 'r-asha', holderId: 'r-asha', occupied: true },
      { bedId: 'b2', label: 'M-02', ownerId: 'r-ravi', holderId: 'r-ravi', occupied: true },
      { bedId: 'b3', label: 'M-03', ownerId: 'r-asha', holderId: 'r-asha', occupied: true }
    ]
  };
  const remotePayload = {
    ok: true,
    me: { id: 'r-asha', role: 'resident', name: 'Dr Asha' },
    people: [
      { id: 'r-asha', name: 'Dr Asha', batch: '2nd Year', short: 'ASH', active: true, ord: 0 },
      { id: 'r-ravi', name: 'Dr Ravi', batch: '2nd Year', short: 'RAV', active: true, ord: 1 }
    ],
    owners: [
      { bedId: 'b1', residentId: 'r-asha' },
      { bedId: 'b2', residentId: 'r-ravi' },
      { bedId: 'b3', residentId: 'r-asha' }
    ],
    beds: [
      { id: 'b1', label: 'M-01', occupied: true },
      { id: 'b2', label: 'M-02', occupied: true },
      { id: 'b3', label: 'M-03', occupied: true }
    ],
    current: remoteCurrent
  };

  let resolveSlowPull = null;
  let slowMode = false;
  const ctx = {
    Math, Date, Number, String, Boolean, Array, Set, Map, JSON, Object, RegExp, Promise, Error,
    CSS: { escape: (x) => x },
    localStorage: {
      getItem: (k) => storageMap.has(k) ? storageMap.get(k) : null,
      setItem: (k, v) => storageMap.set(k, String(v))
    },
    document: {
      getElementById: (id) => docMap[id] || { innerHTML: '', textContent: '', classList: { remove() {}, add() {}, toggle() {} }, querySelector: () => null, querySelectorAll: () => [] },
      activeElement: null
    },
    window: { confirm: () => true },
    S: {
      userId: 'r-asha',
      sections: [{ id: 'sec-m', name: 'Male', active: true }],
      beds: [
        { id: 'b1', no: 'M-01', sectionId: 'sec-m', active: true, patientId: 'p1' },
        { id: 'b2', no: 'M-02', sectionId: 'sec-m', active: true, patientId: 'p2' },
        { id: 'b3', no: 'M-03', sectionId: 'sec-m', active: true, patientId: 'p3' }
      ],
      residents: [
        { id: 'r-asha', username: 'asha', displayName: 'Dr Asha', role: 'resident', active: true, bdft_batch: '2nd Year', bdft_short: 'ASH', bdft_order: 0 },
        { id: 'r-ravi', username: 'ravi', displayName: 'Dr Ravi', role: 'resident', active: true, bdft_batch: '2nd Year', bdft_short: 'RAV', bdft_order: 1 }
      ]
    },
    sessionTok: 'tok-123',
    sb: {
      rpc: async (name) => {
        if (name === 'ward_bdft_state') {
          if (slowMode) {
            return await new Promise((resolve) => { resolveSlowPull = () => resolve({ data: JSON.parse(JSON.stringify(remotePayload)), error: null }); });
          }
          return { data: JSON.parse(JSON.stringify(remotePayload)), error: null };
        }
        return { data: { ok: true }, error: null };
      }
    },
    route: { get page() { return routePage; }, set page(v) { routePage = v; }, id: null },
    ui: { bdftInitDone: false, bdftEditMode: false, bdftMode: 'menu', bdftWizStep: 1, bdftWizManualBeds: false, bdftWizSec: 'all', bdftBedSearchQuery: '', _bdftWizInputsDirty: true, bdftConsecPopup: null, bdftWizConsecAck: false },
    isResidentRosterRole: (r) => r && r.role === 'resident',
    canAdmin: () => false,
    canWrite: () => true,
    isIntern: () => false,
    isConsultant: () => false,
    dutyRecord: () => null,
    currentShift: () => 'evening',
    occupied: () => ctx.S.beds.slice(),
    patient: () => null,
    dmyShow: (iso) => iso.split('-').reverse().join('/'),
    go: (p) => { routePage = p; ctx.bdftMount(); },
    render: (opts) => { renderCount++; ctx.bdftMount({ bg: !!(opts && opts.bg) }); },
    back: () => {},
    wsMainScroller: () => null,
    toast: () => {},
    setBusy: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    bdftCanonicalBatch: (v) => v,
    bdftGetResidentBatch: (r) => r.bdft_batch || '2nd Year',
    bdftGetResidentShort: (r) => r.bdft_short || 'DR',
    bdftGetPatientForBed: () => null,
    bdftToggleDoctorUnavailable: (docName) => {
      const i = ctx.AppState.selectedUnavailable.indexOf(docName);
      if (i >= 0) ctx.AppState.selectedUnavailable.splice(i, 1);
      else ctx.AppState.selectedUnavailable.push(docName);
    },
    bdftToggleBatchUnavailable: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(
    rulesMatch[0].replace(/function bdftIstTomorrow\(v\)\{[\s\S]*?\n\}/, `function bdftIstTomorrow(){ return '${tomorrowIso}'; }`) +
    '\n' + html.slice(bdftStart, bdftEnd) +
    '\n' + morphMatch[0] +
    '\nObject.defineProperty(globalThis,"AppState",{get:()=>AppState,configurable:true});' +
    '\nObject.defineProperty(globalThis,"bdftSupabasePullPromise",{get:()=>bdftSupabasePullPromise,configurable:true});',
    ctx
  );

  // Align bdftDayOffset's "today" reference with our fixed test date by using tomorrow = real IST tomorrow
  const realTomorrowIso = new Date(Date.now() + 330 * 60000 + 86400000).toISOString().slice(0, 10);
  remoteCurrent.planDate = realTomorrowIso;
  vm.runInContext(`bdftIstTomorrow = function(){ return '${realTomorrowIso}'; };`, ctx);

  // 1. Initial pull loads tomorrow's already-published server BDFT into AppState
  await ctx.bdftLoadFromSupabase(true);
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Ravi'].length, 1);

  // 2. User starts Make BDFT while a slow bdftLoadFromSupabase(true) is in flight
  slowMode = true;
  ctx.bdftOpenGenerate();
  assert.equal(ctx.ui.bdftMode, 'generate');
  assert.equal(ctx.ui.bdftWizStep, 1);

  // User goes Step 1 -> Step 2 (marks Dr Ravi unavailable) -> Step 3 (generates fresh BDFT with M-02 redistributed to Dr Asha? No, M-02 is consecutive with M-01/M-03 so orphan or redistributed)
  ctx.bdftWizGo(2);
  ctx.bdftWizToggleDocUnavail('Dr Ravi');
  ctx.ui._bdftWizInputsDirty = true;
  ctx.bdftWizGo(3);
  assert.equal(ctx.AppState._bdftWizDraftActive, true);
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Ravi'], undefined, 'Dr Ravi was marked unavailable');

  // Move M-01 to Orphan Pool as a manual adjustment
  ctx.bdftTransferBed('M-01', { type: 'orphan' });
  assert.equal(ctx.AppState.distribution.orphans.some((b) => b.code === 'M-01'), true);
  assert.equal(ctx.AppState.undoStack.length, 1);

  // 3. The slow in-flight pull from bdftOpenGenerate resolves AND a fresh realtime pull runs while on Step 3!
  const beforeRenderCount = renderCount;
  resolveSlowPull();
  const slowRes = await ctx.bdftSupabasePullPromise;
  slowMode = false;
  const rtRes = await ctx.bdftLoadFromSupabase(true);
  assert.equal(slowRes.ok, false, 'Stale in-flight pull must be rejected');
  assert.equal(rtRes.skipped, 'editing', 'Background pull during Step 3 must skip overwriting');
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Ravi'], undefined, 'Manual adjustment must NOT reset to server current');
  assert.equal(ctx.AppState.distribution.orphans.some((b) => b.code === 'M-01'), true, 'Manual orphan move must survive background pulls');
  assert.equal(renderCount, beforeRenderCount, 'Background pull must not trigger full re-render during wizard adjustments');

  // 4. Background render({bg:1}) must not wipe #bdft-root DOM or reset scrollTop while in generate mode
  rootEl.firstChild = { nodeType: 1 };
  rootEl.innerHTML = '<div id="sentinel">kept</div>';
  rootEl.scrollTop = 240;
  ctx.bdftMount({ bg: true });
  assert.equal(rootEl.innerHTML, '<div id="sentinel">kept</div>', 'Background mount must preserve existing generate-mode DOM');
  assert.equal(rootEl.scrollTop, 240);

  // morphNode preserves #bdft-root children when overlays re-render shell
  const fromRoot = { nodeType: 1, tagName: 'DIV', id: 'bdft-root', firstChild: { nodeType: 1 }, classList: { contains: () => false }, attributes: [{ name: 'id', value: 'bdft-root' }], hasAttribute: (n) => n === 'id', getAttribute: (n) => (n === 'id' ? 'bdft-root' : null), setAttribute() {}, removeAttribute() {} };
  const toRoot = { nodeType: 1, tagName: 'DIV', id: 'bdft-root', firstChild: null, classList: { contains: () => false }, attributes: [{ name: 'id', value: 'bdft-root' }], hasAttribute: (n) => n === 'id', getAttribute: (n) => (n === 'id' ? 'bdft-root' : null) };
  let childrenReplaced = false;
  fromRoot.replaceWith = () => { childrenReplaced = true; };
  assert.equal(ctx.morphNode(fromRoot, toRoot, { bg: false }), fromRoot);
  assert.equal(childrenReplaced, false);

  // 5. Abandoning Make BDFT to Read-Only restores the true published distribution
  ctx.bdftOpenReadOnly();
  assert.equal(ctx.AppState._bdftWizDraftActive, false);
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Ravi'].length, 1, 'Read-Only view restores published board');

  // 6. Edit Current BDFT mode protects manual edits and AppState.bdftEditMeta from background pulls
  await ctx.bdftStartCurrentEdit();
  assert.equal(ctx.ui.bdftEditMode, true);
  ctx.bdftTransferBed('M-02', { type: 'doctor', name: 'Dr Asha', year: '2nd Year' });
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Ravi'].length, 0);
  const editPull = await ctx.bdftLoadFromSupabase(true);
  assert.equal(editPull.skipped, 'editing');
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Ravi'].length, 0, 'Edit mode adjustments must survive background pulls');

  // Cancelling Edit cleanly reloads server state
  ctx.bdftCancelCurrentEdit();
  await new Promise((r) => setImmediate(r));
  assert.equal(ctx.ui.bdftEditMode, false);
  assert.equal(ctx.AppState.distribution.tiers['2nd Year']['Dr Ravi'].length, 1);
});

test('Published BDFT can be deleted only by its maker, cleans UI/local cache, and clears stale client state on sync', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const delSql = fs.readFileSync(path.join(rootDir, 'migrations', 'r2_0_35_bdft_delete.sql'), 'utf8');
  assert.match(delSql, /create or replace function public\.ward_bdft_delete\(/i);
  assert.match(delSql, /d\.created_by <> a\.actor_id/);
  assert.match(delSql, /delete from public\.bdft_distributions where id = d\.id/);
  assert.match(delSql, /delete from public\.bdft_rows where distribution_id = d\.id/);
  assert.match(delSql, /delete from public\.notification_events[\s\S]*event_type = 'bdft'/);

  const rulesMatch = html.match(/\/\* BDFT_RULES_START[\s\S]*?\/\* BDFT_RULES_END \*\//);
  const bdftStart = html.indexOf('// ==================== BDFT v7.0 NATIVE INTEGRATION ====================');
  const bdftEnd = html.indexOf('// ==================== BDFT SETTINGS VIEW ====================');
  const confirmFnMatch = html.match(/function confirmYes\(\)\{[\s\S]*?\n\}/);
  assert.ok(rulesMatch && bdftStart > 0 && bdftEnd > bdftStart && confirmFnMatch);

  const storageMap = new Map();
  let currentUserId = 'r-asha';
  let serverCurrent = {
    id: 'bdft-20261227-del1',
    planDate: new Date(Date.now() + 330 * 60000 + 86400000).toISOString().slice(0, 10),
    status: 'current',
    version: 1,
    createdBy: 'r-asha',
    rows: [
      { bedId: 'b1', label: 'M-01', ownerId: 'r-asha', holderId: 'r-asha', occupied: true },
      { bedId: 'b2', label: 'M-02', ownerId: 'r-ravi', holderId: 'r-ravi', occupied: true }
    ]
  };
  const rpcCalls = [];
  const toasts = [];
  const rootEl = { id: 'bdft-root', innerHTML: '', firstChild: null, scrollTop: 0, dataset: {} };
  const outputEl = { innerHTML: '' };
  const kpiEl = { innerHTML: '' };
  const docMap = { 'bdft-root': rootEl, 'bdft-distribution-output': outputEl, 'bdft-wiz-step3-kpis': kpiEl };
  let routePage = 'bdft';

  const ctx = {
    Math, Date, Number, String, Boolean, Array, Set, Map, JSON, Object, RegExp, Promise, Error,
    CSS: { escape: (x) => x },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    document: {
      getElementById: (id) => docMap[id] || { innerHTML: '', textContent: '', classList: { remove() {}, add() {}, toggle() {} }, querySelector: () => null, querySelectorAll: () => [] },
      activeElement: null
    },
    window: { confirm: () => true },
    S: {
      get userId() { return currentUserId; },
      sections: [{ id: 'sec-m', name: 'Male', active: true }],
      beds: [
        { id: 'b1', no: 'M-01', sectionId: 'sec-m', active: true, patientId: 'p1' },
        { id: 'b2', no: 'M-02', sectionId: 'sec-m', active: true, patientId: 'p2' }
      ],
      residents: [
        { id: 'r-asha', username: 'asha', displayName: 'Dr Asha', role: 'resident', active: true, bdft_batch: '2nd Year', bdft_short: 'ASH', bdft_order: 0 },
        { id: 'r-ravi', username: 'ravi', displayName: 'Dr Ravi', role: 'resident', active: true, bdft_batch: '2nd Year', bdft_short: 'RAV', bdft_order: 1 }
      ]
    },
    sessionTok: 'tok-del',
    sb: {
      rpc: async (name, args) => {
        rpcCalls.push({ name, args });
        const buildState = () => ({
          ok: true,
          me: { id: currentUserId, role: 'resident', name: currentUserId === 'r-asha' ? 'Dr Asha' : 'Dr Ravi' },
          people: [
            { id: 'r-asha', name: 'Dr Asha', batch: '2nd Year', short: 'ASH', active: true, ord: 0 },
            { id: 'r-ravi', name: 'Dr Ravi', batch: '2nd Year', short: 'RAV', active: true, ord: 1 }
          ],
          owners: [{ bedId: 'b1', residentId: 'r-asha' }, { bedId: 'b2', residentId: 'r-ravi' }],
          beds: [{ id: 'b1', label: 'M-01', occupied: true }, { id: 'b2', label: 'M-02', occupied: true }],
          current: serverCurrent ? JSON.parse(JSON.stringify(serverCurrent)) : null
        });
        if (name === 'ward_bdft_state') return { data: buildState(), error: null };
        if (name === 'ward_bdft_delete') {
          if (!serverCurrent || serverCurrent.createdBy !== currentUserId) {
            return { data: null, error: { message: 'Only the maker can delete this distribution' } };
          }
          const deletedId = serverCurrent.id;
          serverCurrent = null;
          return { data: { ok: true, deletedId, state: buildState() }, error: null };
        }
        return { data: { ok: true }, error: null };
      }
    },
    route: { get page() { return routePage; }, set page(v) { routePage = v; }, id: null },
    ui: {
      bdftInitDone: false, bdftEditMode: false, bdftMode: 'readonly', bdftWizStep: 1,
      notifyInbox: [{ id: 'n-bdft', event_type: 'bdft', metadata: { distribution_id: 'bdft-20261227-del1' } }]
    },
    isResidentRosterRole: (r) => r && r.role === 'resident',
    canAdmin: () => false,
    canWrite: () => true,
    isIntern: () => false,
    isConsultant: () => false,
    dutyRecord: () => null,
    currentShift: () => 'evening',
    occupied: () => ctx.S.beds.slice(),
    patient: () => null,
    dmyShow: (iso) => iso.split('-').reverse().join('/'),
    go: (p) => { routePage = p; ctx.bdftMount(); },
    render: () => { if (routePage === 'bdft') ctx.bdftMount(); },
    dismissOverlay: ({ after } = {}) => { const c = ctx.ui.confirm; ctx.ui.confirm = null; if (after) after(c); },
    loadNotificationInbox: async () => {},
    back: () => {},
    wsMainScroller: () => null,
    toast: (msg, kind) => toasts.push({ msg, kind }),
    setBusy: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    bdftCanonicalBatch: (v) => v,
    bdftGetResidentBatch: (r) => r.bdft_batch || '2nd Year',
    bdftGetResidentShort: (r) => r.bdft_short || 'DR',
    bdftGetPatientForBed: () => null,
    bdftToggleDoctorUnavailable: () => {},
    bdftToggleBatchUnavailable: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(
    rulesMatch[0] + '\n' + html.slice(bdftStart, bdftEnd) + '\n' + confirmFnMatch[0] +
    '\nObject.defineProperty(globalThis,"AppState",{get:()=>AppState,configurable:true});' +
    '\nObject.defineProperty(globalThis,"BDFT_WORKING_SNAPSHOT_KEY",{get:()=>BDFT_WORKING_SNAPSHOT_KEY,configurable:true});',
    ctx
  );

  // 1. Non-maker loads published BDFT -> cannot see Edit or Delete buttons, renders unified sheet matching Make BDFT Step 4
  currentUserId = 'r-ravi';
  await ctx.bdftLoadFromSupabase(true);
  ctx.bdftMountReadOnly(rootEl);
  assert.equal(ctx.bdftCanDeleteCurrent(), false);
  assert.ok(!rootEl.innerHTML.includes('bdftConfirmDeleteCurrent'), 'Non-maker must not see Delete button on published BDFT');
  assert.ok(rootEl.innerHTML.includes('id="distribution-card"') && rootEl.innerHTML.includes('id="bdft-export-sheet"'), 'Read-only view keeps both export container IDs');
  assert.ok(rootEl.innerHTML.includes('bdft-wiz-s3-bar') && rootEl.innerHTML.includes('bdft-wiz-batch-card') && rootEl.innerHTML.includes('bdft-wiz-pub-row'), 'Read-only view shares Step 4 batch card sheet layout');
  assert.ok(rootEl.innerHTML.includes('Dr Asha') && rootEl.innerHTML.includes('Dr Ravi') && rootEl.innerHTML.includes('bdft-key'), 'Read-only view displays full resident names and legend');
  assert.ok(!rootEl.innerHTML.includes('Department of Psychiatry, AMCH'), 'Legacy v7 header must be replaced by unified summary card');
  assert.match(html, /const title=mode==="readonly"\?"BDFT":mode==="setup"\?"BDFT Settings":mode==="menu"\?"BDFT"/, 'Read-only BDFT header must show BDFT title');
  ctx.bdftConfirmDeleteCurrent();
  assert.equal(ctx.ui.confirm, undefined, 'Non-maker must not open delete confirmation modal');

  // 2. Maker loads published BDFT -> sees Delete on both Read-Only board and Edit Current BDFT mode
  currentUserId = 'r-asha';
  await ctx.bdftLoadFromSupabase(true);
  ctx.bdftMountReadOnly(rootEl);
  assert.equal(ctx.bdftCanDeleteCurrent(), true);
  assert.ok(rootEl.innerHTML.includes('bdftConfirmDeleteCurrent'), 'Maker sees Delete button on published BDFT');
  assert.ok(rootEl.innerHTML.includes('bdftStartCurrentEdit'), 'Maker sees Edit button on published BDFT');
  assert.ok(storageMap.has(ctx.BDFT_WORKING_SNAPSHOT_KEY), 'Working snapshot is cached locally before deletion');

  await ctx.bdftStartCurrentEdit();
  assert.equal(ctx.ui.bdftEditMode, true);
  assert.ok(rootEl.innerHTML.includes('bdftConfirmDeleteCurrent'), 'Edit Current BDFT bar also includes Delete option for maker');

  // 3. Maker confirms deletion -> RPC deletes server board, clears local state/cache/inbox, exits edit mode cleanly
  ctx.bdftConfirmDeleteCurrent();
  assert.equal(ctx.ui.confirm.fn, 'bdftDelete');
  assert.equal(ctx.ui.confirm.id, 'bdft-20261227-del1');
  ctx.confirmYes();
  await new Promise((r) => setImmediate(r));

  assert.ok(rpcCalls.some((c) => c.name === 'ward_bdft_delete' && c.args.p_id === 'bdft-20261227-del1'));
  assert.equal(ctx.AppState.distribution, null, 'Published distribution is cleared from AppState after deletion');
  assert.equal(ctx.AppState.bdftEditMeta, null);
  assert.equal(ctx.ui.bdftEditMode, false);
  assert.equal(storageMap.has(ctx.BDFT_WORKING_SNAPSHOT_KEY), false, 'Local BDFT snapshot cache must be removed on delete');
  assert.equal(ctx.ui.notifyInbox.length, 0, 'Deleted BDFT notification is cleared from local inbox');
  assert.ok(rootEl.innerHTML.includes('No bed distribution has been finalised for tomorrow yet.'));

  // 4. Another client holding a cached snapshot clears it when bdftLoadFromSupabase syncs current: null
  ctx.AppState.distribution = { dateStr: 'Tomorrow', tiers: { '2nd Year': { 'Dr Asha': [{ code: 'M-01' }] } }, orphans: [] };
  storageMap.set(ctx.BDFT_WORKING_SNAPSHOT_KEY, JSON.stringify({ distribution: ctx.AppState.distribution }));
  currentUserId = 'r-ravi';
  await ctx.bdftLoadFromSupabase(true);
  assert.equal(ctx.AppState.distribution, null, 'Remote clients clear cached distribution when server reports current: null');
  assert.equal(storageMap.has(ctx.BDFT_WORKING_SNAPSHOT_KEY), false, 'Remote clients remove stale BDFT localStorage snapshot');
});

test('Push popups stay permanently dismissed across PostgrestBuilder thenables, CTA actions, offline sync races, Back dismissal, and cold-launch URLs', async () => {
  const modStart = html.indexOf('// ==================== ADMIN SERVER PUSH & POPUP ANNOUNCEMENTS ====================');
  const modEnd = html.indexOf('function notifySettingsHtml()', modStart);
  const notifCaptureMatch = html.match(/function notifCaptureLaunch\(\)\{[\s\S]*?\n\}/);
  assert.ok(modStart > 0 && modEnd > modStart && notifCaptureMatch);

  // Verify Intern and Nurse RPC allowlists permit popup inbox + dismiss
  const internRpcsMatch = html.match(/const INTERN_RPCS=new Set\(\[([^\]]+)\]\)/);
  const nurseRpcsMatch = html.match(/const NURSE_RPCS=new Set\(\[([^\]]+)\]\)/);
  assert.ok(internRpcsMatch && internRpcsMatch[1].includes('"ward_popup_inbox"') && internRpcsMatch[1].includes('"ward_popup_dismiss"'));
  assert.ok(nurseRpcsMatch && nurseRpcsMatch[1].includes('"ward_popup_inbox"') && nurseRpcsMatch[1].includes('"ward_popup_dismiss"'));

  const lsStore = new Map();
  let serverPopup = {
    id: 'pop_persist_1',
    kind: 'greeting',
    theme: 'festive',
    title: 'Ward Update',
    body: 'Details here',
    cta_action: 'route_broadcast',
    cta_label: 'Open Ward Chat',
    dismiss_label: 'Got it',
    target_roles: ['admin', 'resident'],
    active: true,
    is_live: true,
    created_at: '2026-12-26T03:56:32Z',
    updated_at: '2026-12-26T03:56:32Z',
    seen_at: null,
    dismissed_at: null
  };
  let failDismissRpc = false;
  let serverDelayMs = 0;
  const dismissPayloads = [];
  let navTo = null;

  // Strict Thenable matching @supabase/supabase-js PostgrestBuilder (has .then(), NO .catch()!)
  function makePostgrestThenable(exec) {
    return {
      then(onFulfilled, onRejected) {
        return Promise.resolve().then(exec).then(onFulfilled, onRejected);
      }
    };
  }

  const ctx = {
    Set, Array, Map, JSON, Object, String, Number, Boolean, Date, Math, Promise, URLSearchParams,
    APP_VERSION: '2.5',
    BACK_ICON: '<svg/>',
    S: { userId: 'u_doc_1', supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'anon_k' },
    ui: { wsPopupItems: [], wsPopupAdminItems: [] },
    route: { page: 'home', id: null },
    navigator: { onLine: true, clipboard: { writeText: async (txt) => { copiedLinks.push(txt); } } },
    sessionVerified: true,
    sessionTok: 'tok-pop',
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v))
    },
    user: () => ({ id: 'u_doc_1', displayName: 'Dr Doc' }),
    canAdmin: () => false,
    canBroadcast: () => true,
    isIntern: () => false,
    isNurse: () => false,
    isOfficeAdmin: () => false,
    wsShouldBlockWithInstallGate: () => false,
    wsCheckForUpdates: async () => {},
    overlayOpen: () => false,
    typingTarget: () => false,
    ico: () => '<ico/>',
    esc: (s) => String(s ?? ''),
    stamp: () => '26 Dec',
    rel: () => 'just now',
    go: (p, id) => { navTo = { p, id }; },
    toast: (m, t) => { toastLog.push({ m, t }); },
    setBusy: () => {},
    render: () => {},
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; },
    clearTimeout,
    sb: {
      channel: () => ({ on: () => ({ subscribe: () => {} }), subscribe: () => {} }),
      removeChannel: () => {},
      rpc: (fn, args) => makePostgrestThenable(async () => {
        if (serverDelayMs) await new Promise((r) => setTimeout(r, serverDelayMs));
        if (fn === 'ward_popup_inbox') {
          return { data: { ok: true, items: [Object.assign({}, serverPopup)] }, error: null };
        }
        if (fn === 'ward_popup_dismiss') {
          if (args.p_dismiss) {
            dismissPayloads.push(args);
            if (failDismissRpc) return { data: null, error: { message: 'offline' } };
            serverPopup.seen_at = serverPopup.seen_at || '2026-12-26T04:00:00Z';
            serverPopup.dismissed_at = '2026-12-26T04:00:05Z';
          } else {
            serverPopup.seen_at = serverPopup.seen_at || '2026-12-26T04:00:00Z';
          }
          return { data: { ok: true }, error: null };
        }
        return { data: { ok: true }, error: null };
      })
    }
  };
  vm.createContext(ctx);
  vm.runInContext(
    html.slice(modStart, modEnd) +
    '\nObject.assign(this, { wsLoadPopups, wsDismissPopup, wsPopupUnreadCount, wsPopupReset, wsMaybePresentQueuedPopup });',
    ctx
  );

  // 1. Load & present popup while offline/failing dismiss RPC (strict Thenable without .catch must not throw)
  await ctx.wsLoadPopups({ force: true });
  assert.equal(ctx.ui.wsPopupActiveId, 'pop_persist_1');

  failDismissRpc = true;
  ctx.wsDismissPopup(true); // CTA action taken while dismiss RPC fails!
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(ctx.ui.wsPopupActiveId, null);
  assert.equal(ctx.wsPopupUnreadCount(), 0);
  assert.deepEqual(navTo, { p: 'broadcast', id: undefined });

  // 2. Concurrent / later inbox pull when server still has dismissed_at: null must NOT resurrect popup!
  await ctx.wsLoadPopups({ force: true });
  assert.equal(ctx.ui.wsPopupActiveId, null, 'Failed/in-flight dismiss must not reappear on subsequent wsLoadPopups');
  assert.equal(ctx.wsPopupUnreadCount(), 0);

  // 3. Reconnect + reload app session: wsLoadPopups flushes pending dismissal BEFORE inbox query & keeps it dismissed
  failDismissRpc = false;
  ctx.wsPopupReset();
  await ctx.wsLoadPopups({ force: true });
  assert.equal(ctx.ui.wsPopupActiveId, null, 'Dismissed popup must stay dismissed across fresh sessions');
  assert.equal(serverPopup.dismissed_at, '2026-12-26T04:00:05Z');
  assert.ok(dismissPayloads.length >= 2, 'Pending dismiss retries on reconnect');

  // 4. Only if admin explicitly resets reads (bumping updated_at + clearing server dismissed_at) does it reappear once
  serverPopup.dismissed_at = null;
  serverPopup.updated_at = '2026-12-26T05:00:00Z';
  await ctx.wsLoadPopups({ force: true });
  assert.equal(ctx.ui.wsPopupActiveId, 'pop_persist_1', 'Explicit admin reset (new updated_at + cleared reads) re-shows once');

  // 5. Cold-launch ?wn= announcement URL param is stripped once by notifCaptureLaunch() so reload never replays popup
  let replacedUrl = null;
  let queuedRaw = null;
  const wnPayload = encodeURIComponent(JSON.stringify({ id: 'notif-1', type: 'announcement', popup_id: 'pop_persist_1' }));
  const launchCtx = {
    URLSearchParams, JSON, decodeURIComponent,
    location: { pathname: '/ward/', search: '?wn=' + wnPayload, hash: '#/home' },
    history: { state: { a: 1 }, replaceState: (_s, _t, u) => { replacedUrl = u; } },
    notifParseUrl: () => null,
    notifQueue: (r) => { queuedRaw = r; }
  };
  vm.createContext(launchCtx);
  vm.runInContext(notifCaptureMatch[0] + '\nnotifCaptureLaunch();', launchCtx);
  assert.equal(queuedRaw.popup_id, 'pop_persist_1');
  assert.equal(replacedUrl, '/ward/#/home', 'notifCaptureLaunch must strip ?wn= so reload cannot re-open dismissed popup');
});

test('ECT list Not done button shares Session done activation/deactivation rules and syncs without incrementing sessions', async () => {
  const dayKeyFn = html.match(/function wardLocalDayKey\(v\)\{[\s\S]*?\n\}/)?.[0];
  const ectTodayFns = html.match(/function ectLoggedToday\(pid\)\{[\s\S]*?function ectRecordedToday\(pid\)\{[\s\S]*?\n\}/)?.[0];
  const schedStart = html.indexOf('function ectPlan(pid){');
  const disStart = html.indexOf('function disEctFromRecords(');
  const disEnd = html.indexOf('function disDefaultTreat(', disStart);
  const actStart = html.indexOf('async function markEctDone(id){');
  const cancelStart = html.indexOf('function cancelEct(id){');

  assert.ok(dayKeyFn && ectTodayFns && schedStart > 0 && disStart > schedStart && disEnd > disStart && actStart > disEnd && cancelStart > actStart);
  assert.match(html, /\.ect-actions \.btn\[disabled\],\.ect-actions \.btn\.ghost\[disabled\]/);
  assert.match(html, /html\[data-style="minimal"\]:not\(\.ws-nurse\) #app\.app:not\(\.oa-mode\) \.ect-actions \.btn\[disabled\]/);
  assert.match(html, /const TAP_LOCK_RX=\/\^\([^\n]*\bmark\b/);

  const RealDate = Date;
  let fakeNowMs = new RealDate(2026, 11, 29, 9, 30, 0).getTime(); // Tuesday Dec 29, 2026 09:30 local (default ECT day: Tue/Sat)
  class MockDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fakeNowMs]));
    }
    static now() {
      return fakeNowMs;
    }
  }

  let writable = true;
  let upsertCalls = [];
  let notifyCalls = [];
  let rpcCalls = [];
  let queuedEct = [];
  let queuedEvents = [];
  let toasts = [];
  let failEctPlanUpsert = false;
  let failNotify = false;
  let evSeq = 0;

  const ctx = {
    Date: MockDate,
    Math, JSON, Array, Object, String, Number, Boolean, Set, Map, RegExp, Error, console,
    encodeURIComponent,
    localStorage: { getItem: () => null, setItem: () => {} },
    document: { hidden: false, addEventListener: () => {} },
    window: { addEventListener: () => {}, confirm: () => false },
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    fmt: (iso) => String(iso || ''),
    now: () => new MockDate(fakeNowMs).toISOString(),
    uid: (p) => `${p || 'id'}_${++evSeq}`,
    BACK_ICON: '<',
    route: { page: 'ect' },
    ui: {},
    S: {
      userId: 'res_1',
      patients: [{ id: 'p1', name: 'Asha', age: 30, sex: 'F', diagnosis: 'Catatonia', admittedAt: '2026-12-01T05:00:00.000Z', status: 'admitted' }],
      ect: [{ id: 'ect_1', pid: 'p1', indication: 'Catatonia', sessionsDone: 3, nextAt: '2026-12-29T02:30:00.000Z', npo: true, status: 'planned', by: 'res_1', at: '2026-12-20T05:00:00.000Z' }],
      ectSessions: [],
      events: [],
    },
    onWard: (pid) => ctx.S.patients.some((p) => p.id === pid && p.status !== 'discharged'),
    patient: (pid) => ctx.S.patients.find((p) => p.id === pid),
    bedOf: () => 'F-04',
    canWrite: () => writable,
    needWrite: () => writable,
    evKind: (t) => (/^failed/i.test(String(t || '')) ? 'fail' : 'ect'),
    ev: (pid, title, ok, kind, detail, opts) => {
      const item = { id: `ev_${++evSeq}`, pid, title, ok: ok !== false, kind: kind || 'ect', detail: detail || '', at: (opts && opts.at) || ctx.now(), ...(opts && opts.local ? { local: true } : {}) };
      ctx.S.events.unshift(item);
      if (ctx.sessionTok && !(opts && opts.local)) queuedEvents.push(item);
      return item;
    },
    evFail: (pid, action, err) => {
      const item = { id: `ev_${++evSeq}`, pid, title: `FAILED ${action} — ${err?.message || err}`, ok: false, kind: 'fail', at: ctx.now() };
      ctx.S.events.unshift(item);
      return item;
    },
    qEct: (e) => { queuedEct.push({ ...e }); },
    qEvent: (e) => { queuedEvents.push({ ...e }); },
    save: () => {},
    render: () => {},
    setBusy: () => {},
    toast: (m, t) => { toasts.push({ m, t }); },
    sb: {
      rpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        return { data: { ok: true, session_number: 4 }, error: null };
      },
    },
    sessionTok: 'tok_1',
    upsert: async (table, rows) => {
      if (failEctPlanUpsert && table === 'ect_plans') throw new Error('Network down');
      upsertCalls.push({ table, rows });
    },
    notifyServerEvent: async (payload) => {
      if (failNotify) throw new Error('Push service unavailable');
      notifyCalls.push(payload);
      return { notificationId: 'n1', dispatch: { ok: true, sent: 2 } };
    },
  };

  vm.createContext(ctx);
  vm.runInContext(
    dayKeyFn + '\n' + ectTodayFns + '\n' + html.slice(schedStart, disStart) + '\n' + html.slice(disStart, disEnd) + '\n' + html.slice(actStart, cancelStart) +
    '\nObject.assign(this, { ectView, markEctDone, markEctNotDone, ectLoggedToday, ectNotDoneToday, ectRecordedToday, isEctDay, disEctFromRecords });',
    ctx
  );

  // 1. Non-ECT day (Monday Dec 28, 2026): BOTH Session done and Not done are disabled
  fakeNowMs = new RealDate(2026, 11, 28, 9, 30, 0).getTime();
  assert.equal(ctx.isEctDay(), false);
  const nonEctHtml = ctx.ectView();
  assert.match(nonEctHtml, /<button[^>]*disabled[^>]*onclick="markEctDone\('ect_1'\)"[^>]*>Session done<\/button>/);
  assert.match(nonEctHtml, /<button[^>]*disabled[^>]*onclick="markEctNotDone\('ect_1'\)"[^>]*>Not done<\/button>/);
  assert.match(nonEctHtml, /Session done &amp; Not done open on Tue · Sat\./);

  // 2. Read-only account on ECT day (Tuesday Dec 29, 2026): action buttons are hidden
  fakeNowMs = new RealDate(2026, 11, 29, 7, 30, 0).getTime(); // Early morning Tue before 08:00
  assert.equal(ctx.isEctDay(), true);
  writable = false;
  assert.doesNotMatch(ctx.ectView(), /markEctDone|markEctNotDone/);

  // 3. Writable account on ECT day: BOTH Session done and Not done are enabled initially
  writable = true;
  const openHtml = ctx.ectView();
  const doneBtn = openHtml.match(/<button[^>]*onclick="markEctDone\('ect_1'\)"[^>]*>Session done<\/button>/)?.[0];
  const notDoneBtn = openHtml.match(/<button[^>]*onclick="markEctNotDone\('ect_1'\)"[^>]*>Not done<\/button>/)?.[0];
  assert.ok(doneBtn && !/\bdisabled\b/.test(doneBtn), 'Session done must be enabled on ECT day before recording');
  assert.ok(notDoneBtn && !/\bdisabled\b/.test(notDoneBtn), 'Not done must be enabled on ECT day before recording');

  // 4. Failed sync attempt does NOT lock Not done or Session done
  failEctPlanUpsert = true;
  const prevNext = ctx.S.ect[0].nextAt;
  await ctx.markEctNotDone('ect_1');
  assert.equal(ctx.S.ect[0].nextAt, prevNext, 'Failed ect_plans upsert must roll back nextAt');
  assert.equal(ctx.ectNotDoneToday('p1'), false, 'Failed attempt must not lock today');
  failEctPlanUpsert = false;

  // 5. Clicking Not done before 08:00 on Tuesday advances nextAt to Saturday Jan 2, leaves sessionsDone & discharge count at 3, logs activity & notifies
  await ctx.markEctNotDone('ect_1');
  assert.equal(ctx.S.ect[0].sessionsDone, 3, 'Not done must not increment sessionsDone');
  assert.equal(ctx.disEctFromRecords(ctx.S.patients[0]), 3, 'Not done must not inflate discharge ECT session count');
  assert.equal(ctx.S.ectSessions.length, 0, 'Not done must not insert into ectSessions');
  assert.equal(rpcCalls.length, 0, 'Not done must not call ward_record_ect_session');
  assert.notEqual(ctx.wardLocalDayKey(ctx.S.ect[0].nextAt), '2026-12-29', 'Not done before 08:00 must advance nextAt past today');
  assert.equal(ctx.wardLocalDayKey(ctx.S.ect[0].nextAt), '2027-01-02', 'Next ECT day after Tuesday is Saturday Jan 2');
  assert.equal(upsertCalls.length, 2);
  assert.equal(upsertCalls[0].table, 'ect_plans');
  assert.equal(upsertCalls[0].rows[0].sessions_done, 3);
  assert.equal(upsertCalls[1].table, 'activity_log');
  assert.equal(upsertCalls[1].rows[0].kind, 'ect');
  assert.equal(upsertCalls[1].rows[0].title, 'ECT not done');
  assert.equal(notifyCalls.length, 1);
  assert.equal(notifyCalls[0].eventType, 'ect');
  assert.equal(notifyCalls[0].ectPlanId, 'ect_1');
  assert.equal(notifyCalls[0].metadata.action, 'not_done');
  assert.equal(notifyCalls[0].metadata.sessions_done, 3);

  // 6. Once Not done is recorded today, BOTH Session done and Not done become disabled
  assert.equal(ctx.ectNotDoneToday('p1'), true);
  assert.equal(ctx.ectRecordedToday('p1'), true);
  const afterNotDoneHtml = ctx.ectView();
  assert.match(afterNotDoneHtml, /<button[^>]*disabled[^>]*onclick="markEctDone\('ect_1'\)"[^>]*>Session done<\/button>/);
  assert.match(afterNotDoneHtml, /<button[^>]*disabled[^>]*onclick="markEctNotDone\('ect_1'\)"[^>]*>Not done<\/button>/);
  assert.match(afterNotDoneHtml, /ECT has already been marked not done for today\./);

  // Calling markEctDone right after Not done is blocked without touching DB
  await ctx.markEctDone('ect_1');
  assert.equal(ctx.S.ect[0].sessionsDone, 3);
  assert.equal(rpcCalls.length, 0);

  // 7. Conversely, if Session done was logged today first, BOTH Session done and Not done become disabled & markEctNotDone is blocked
  ctx.S.events = [];
  ctx.S.ectSessions = [{ id: 's1', planId: 'ect_1', pid: 'p1', sessionNumber: 4, at: ctx.now() }];
  assert.equal(ctx.ectLoggedToday('p1'), true);
  assert.equal(ctx.ectRecordedToday('p1'), true);
  const afterDoneHtml = ctx.ectView();
  assert.match(afterDoneHtml, /<button[^>]*disabled[^>]*onclick="markEctDone\('ect_1'\)"[^>]*>Session done<\/button>/);
  assert.match(afterDoneHtml, /<button[^>]*disabled[^>]*onclick="markEctNotDone\('ect_1'\)"[^>]*>Not done<\/button>/);
  const upsertCountBefore = upsertCalls.length;
  await ctx.markEctNotDone('ect_1');
  assert.equal(upsertCalls.length, upsertCountBefore, 'markEctNotDone must no-op when Session done already recorded today');

  // 8. Notification failure after DB write must keep Not done recorded without rolling back; offline queues cleanly
  ctx.S.ectSessions = [];
  ctx.S.events = [];
  ctx.S.ect[0].nextAt = '2026-12-29T02:30:00.000Z';
  failNotify = true;
  await ctx.markEctNotDone('ect_1');
  failNotify = false;
  assert.equal(ctx.ectNotDoneToday('p1'), true, 'Notification outage must not roll back saved Not done record');
  assert.equal(ctx.wardLocalDayKey(ctx.S.ect[0].nextAt), '2027-01-02');

  ctx.S.ectSessions = [];
  ctx.S.events = [];
  ctx.S.ect[0].nextAt = '2026-12-29T02:30:00.000Z';
  ctx.sb = null;
  ctx.sessionTok = null;
  await ctx.markEctNotDone('ect_1');
  assert.equal(ctx.S.ect[0].sessionsDone, 3);
  assert.equal(ctx.wardLocalDayKey(ctx.S.ect[0].nextAt), '2027-01-02');
  assert.equal(queuedEct.length, 1);
  assert.equal(ctx.ectNotDoneToday('p1'), true);
  assert.equal(toasts.at(-1).m, 'ECT not done queued for sync');
});

test('Push notification routing deterministically maps all event types, roles, async hydration races, and overlay cleanup', async () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const swJs = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  const pageTabSnip = html.match(/const PAGE_TAB=\{[^}]+\};/)?.[0];
  const notifMatch = html.match(/const NOTIF_NAV_KEY="ws_notif_nav";[\s\S]*?(?=function setupView\()/);
  const popupModStart = html.indexOf('// ==================== ADMIN SERVER PUSH & POPUP ANNOUNCEMENTS ====================');
  const popupModEnd = html.indexOf('function notifySettingsHtml()', popupModStart);
  assert.ok(pageTabSnip && notifMatch && popupModStart > 0 && popupModEnd > popupModStart, 'Notification and popup modules must extract cleanly');

  // Verify sw.js preserves structured notification IDs cleanly & nurse/office_admin login calls notifFlush()
  assert.ok(swJs.includes('notification_id: cleanId(data.notification_id || data.event_id || data.id)'));
  assert.ok(swJs.includes('task_id: cleanId(data.task_id)'));
  assert.ok(swJs.includes('handover_id: cleanId(data.handover_id)'));
  assert.ok(swJs.includes('ect_plan_id: cleanId(data.ect_plan_id)'));
  assert.doesNotMatch(html, /bdftReadHash/, 'Duplicate bdftReadHash IIFE must be removed in favor of unified notifCaptureLaunch');
  assert.match(html, /if\(normRole\(res\.resident\.role\)==="office_admin"\)\{[\s\S]{0,650}notifFlush\(\);/);
  assert.match(html, /if\(normRole\(res\.resident\.role\)==="nurse"\)\{[\s\S]{0,650}go\("home"\);\s*notifFlush\(\);/);

  let role = 'resident';
  let online = true;
  let patientsList = [
    { id: 'p_adm', name: 'Admitted Patient', status: 'admitted' },
    { id: 'p_obs', name: 'Obs Patient', status: 'observation' },
    { id: 'p_dis', name: 'Discharged Patient', status: 'discharged', dischargedAt: '2026-12-26T05:00:00Z' }
  ];
  let rostersList = [];
  let popupItemsServer = [
    { id: 'pop_1', kind: 'notice', title: 'First Notice', body: 'Body 1', active: true, is_live: true, updated_at: '2026-12-26T01:00:00Z', dismissed_at: '2026-12-26T01:05:00Z' },
    { id: 'pop_2', kind: 'update', title: 'Second Update', body: 'Body 2', active: true, is_live: true, updated_at: '2026-12-26T02:00:00Z', dismissed_at: null }
  ];
  let deferCloudPull = null;
  let deferRosterLoad = null;
  let deferPopupLoad = null;
  let bdftLoads = 0;
  let abandonedDrafts = 0;
  const goHistory = [];
  const toasts = [];
  const readsMarked = [];
  const ssMap = new Map();
  const lsMap = new Map();

  const ctx = {
    Set, Array, Map, JSON, Object, String, Number, Boolean, Date, Math, Promise, URLSearchParams, decodeURIComponent,
    APP_VERSION: '2.5',
    BACK_ICON: '<svg/>',
    S: {
      userId: 'u_1',
      patients: patientsList,
      tasks: [
        { id: 't_done', pid: 'p_adm', to: 'u_2', status: 'done' },
        { id: 't_mine', pid: 'p_adm', to: 'u_1', status: 'open' }
      ],
      handovers: [
        { id: 'h_old', status: 'acknowledged', at: '2026-12-20T10:00:00Z' }
      ]
    },
    ui: {
      fields: {},
      ptab: 'mse',
      ptabPid: 'p_adm',
      bdftOpenId: 'stale-bdft',
      bdftEditMode: true,
      bdftMode: 'generate',
      bdftWizStep: 3,
      notifySet: true,
      wsPopupHistoryOpen: true,
      wsPopupItems: [],
      wsPopupAdminItems: [],
      wsPopupActiveId: null,
      notifyInbox: [
        { id: 'inbox_fac', event_type: 'roster_publish', category: 'rosters', target_url: './#/pgts/fac_9', metadata: { roster_id: 'fac_9', roster_type: 'faculty_weekly' } },
        { id: 'inbox_bdft', event_type: 'bdft', category: 'clinical', target_url: './#/bdft/bdft-1', metadata: { distribution_id: 'bdft-1' } }
      ]
    },
    nav: { tab: 'home', stack: [] },
    route: { page: 'home', id: null },
    navigator: { get onLine() { return online; }, clipboard: { writeText: async () => {} } },
    sessionTok: 'tok-nav',
    sessionVerified: true,
    cloudOn: () => online,
    wsShouldBlockWithInstallGate: () => false,
    wsCheckForUpdates: async () => {},
    overlayOpen: () => false,
    typingTarget: () => false,
    ico: (n) => `<ico-${n}/>`,
    esc: (s) => String(s ?? ''),
    stamp: () => '26 Dec',
    rel: () => 'now',
    sessionStorage: {
      getItem: (k) => (ssMap.has(k) ? ssMap.get(k) : null),
      setItem: (k, v) => ssMap.set(k, String(v)),
      removeItem: (k) => ssMap.delete(k)
    },
    localStorage: {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v))
    },
    isIntern: () => role === 'intern',
    isNurse: () => role === 'nurse',
    isOfficeAdmin: () => role === 'office_admin',
    isConsultant: () => role === 'consultant',
    canAdmin: () => role === 'admin',
    canBroadcast: () => role === 'admin' || role === 'resident' || role === 'consultant',
    user: () => ({ id: 'u_1', displayName: 'Tester', role }),
    patient: (id) => patientsList.find((p) => p.id === id) || null,
    toast: (m, t) => toasts.push({ m, t }),
    setBusy: () => {},
    render: () => {},
    clearOverlayState: () => {
      ctx.ui.sheet = null;
      ctx.ui.panel = null;
      ctx.ui.confirm = null;
      ctx.ui.notifySet = false;
      ctx.ui.wsPopupHistoryOpen = false;
      ctx.ui.wsPopupActiveId = null;
      ctx.ui.wsPopupPreview = null;
    },
    bdftAbandonUnpublishedDraft: () => { abandonedDrafts++; },
    bdftLoadFromSupabase: async () => { bdftLoads++; return { ok: true }; },
    wardRosterRouteForKind: (kind, rosterId) => {
      if (kind === 'faculty_weekly') return 'facultyrosters';
      if (kind === 'pgt_monthly') return 'pgrosters';
      const hit = rostersList.find((r) => String(r.id) === String(rosterId));
      return hit ? (hit.roster_type === 'faculty_weekly' ? 'facultyrosters' : 'pgrosters') : 'rosters';
    },
    get wardPublishedRosters() { return rostersList; },
    wardRosterSelectedId: null,
    wardRosterViewMode: 'mine',
    wardLoadPublishedRosters: async () => {
      if (deferRosterLoad) await deferRosterLoad;
      rostersList = [
        { id: 'fac_9', roster_type: 'faculty_weekly' },
        { id: 'pg_9', roster_type: 'pgt_monthly' }
      ];
    },
    cloudPull: async () => {
      if (deferCloudPull) await deferCloudPull;
    },
    hoIsFresh: () => false,
    go: (page, id, keepTab) => {
      ctx.route = { page, id: id || null };
      ctx.nav.stack.push({ page, id: id || null, keepTab: !!keepTab });
      goHistory.push({ page, id: id || null, keepTab: !!keepTab, role });
    },
    markNotificationRead: async (id) => { readsMarked.push(id); },
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; },
    clearTimeout,
    sb: {
      channel: () => ({ on: () => ({ subscribe: () => {} }), subscribe: () => {} }),
      removeChannel: () => {},
      rpc: (fn) => ({
        then(onFulfilled, onRejected) {
          return Promise.resolve().then(async () => {
            if (fn === 'ward_popup_inbox') {
              if (deferPopupLoad) await deferPopupLoad;
              return { data: { ok: true, items: popupItemsServer.map((x) => Object.assign({}, x)) }, error: null };
            }
            return { data: { ok: true }, error: null };
          }).then(onFulfilled, onRejected);
        }
      })
    }
  };
  vm.createContext(ctx);
  vm.runInContext(
    pageTabSnip + '\n' +
    html.slice(popupModStart, popupModEnd) + '\n' +
    notifMatch[0] +
    '\nObject.assign(this, { notifDest, notifRoleDest, notifQueue, notifFlush, notifCaptureLaunch, openNotification, wsLoadPopups, wsOpenPopupById });',
    ctx
  );

  // 1. FCM empty string fields must not masquerade as entity IDs, and clinical snap events reset ptab to 'summary' & clear overlays
  const fcmAdm = ctx.notifDest({
    event_type: 'admission',
    category: 'clinical',
    url: './#/snap/p_adm',
    patient_id: 'p_adm',
    task_id: '',
    handover_id: '',
    ect_plan_id: '',
    roster_id: '',
    roster_type: '',
    popup_id: ''
  });
  assert.equal(fcmAdm.page, 'snap');
  assert.equal(fcmAdm.routeId, 'p_adm');
  assert.equal(fcmAdm.rosterId, null);
  assert.equal(fcmAdm.popupId, null);

  ctx.notifQueue({ event_type: 'ect', patient_id: 'p_adm', url: './#/snap/p_adm' });
  assert.equal(ctx.route.page, 'snap');
  assert.equal(ctx.ui.ptab, 'summary', 'Patient notification tap resets ptab from mse to summary');
  assert.equal(ctx.ui.notifySet, false, 'Transient overlays are cleared when opening notification');
  assert.equal(ctx.ui.wsPopupHistoryOpen, false);

  // 2. Nurse role cannot leak to resident-only routes (#/ect, #/handover, #/tasks, #/dsummary, #/bdft, #/broadcast, #/rosters)
  role = 'nurse';
  const nurseDis = ctx.notifRoleDest(ctx.notifDest({ type: 'discharge', patient_id: 'p_dis', url: './#/snap/p_dis' }));
  assert.equal(nurseDis.page, 'home', 'Discharged patient notice for Nurse must route cleanly to home (not snap not-on-ward or setup)');
  assert.equal(nurseDis.missed, true);

  const nurseEctWithPatient = ctx.notifRoleDest(ctx.notifDest({ event_type: 'ect', category: 'ect', patient_id: 'p_adm', url: './#/ect' }));
  assert.equal(nurseEctWithPatient.page, 'snap', 'Nurse patient-linked ECT notice falls back safely to Nurse MAR snap');
  assert.equal(nurseEctWithPatient.routeId, 'p_adm');

  const nurseBdft = ctx.notifRoleDest(ctx.notifDest({ type: 'bdft', url: './#/bdft/bdft-1' }));
  assert.equal(nurseBdft.page, 'home', 'Nurse must fall back to home (never setup Appearance settings)');
  assert.equal(nurseBdft.missed, true);

  // 3. Intern & Office Admin boundaries
  role = 'intern';
  assert.equal(ctx.notifRoleDest(ctx.notifDest({ type: 'broadcast', url: './#/broadcast' })).page, 'home');
  assert.equal(ctx.notifRoleDest(ctx.notifDest({ type: 'admission', patient_id: 'p_adm', url: './#/snap/p_adm' })).page, 'snap');

  role = 'office_admin';
  assert.equal(ctx.notifRoleDest(ctx.notifDest({ type: 'announcement', popup_id: 'pop_2', url: './#/announcements/pop_2' })).page, 'announcements');
  assert.equal(ctx.notifRoleDest(ctx.notifDest({ type: 'handover', url: './#/handover' })).page, 'home');

  // 4. BDFT notification clears dirty draft & ui.bdftOpenId, switches to readonly, and fetches remote BDFT
  role = 'resident';
  const bdftBeforeLoads = bdftLoads;
  const bdftBeforeAbandons = abandonedDrafts;
  ctx.openNotification('inbox_bdft');
  assert.equal(ctx.route.page, 'bdft');
  assert.equal(ctx.route.id, null);
  assert.equal(ctx.ui.bdftOpenId, null, 'notifFlush must not retain stale bdftOpenId');
  assert.equal(ctx.ui.bdftMode, 'readonly');
  assert.equal(ctx.ui.bdftEditMode, false);
  assert.equal(abandonedDrafts, bdftBeforeAbandons + 1);
  assert.equal(bdftLoads, bdftBeforeLoads + 1);

  // 5. Missing newly-admitted patient waits for cloudPull() instead of prematurely failing to Settings
  let releasePull;
  deferCloudPull = new Promise((res) => { releasePull = () => { patientsList.push({ id: 'p_brand_new', name: 'New Admission', status: 'admitted' }); res(); }; });
  goHistory.length = 0;
  ctx.notifQueue({ event_type: 'admission', patient_id: 'p_brand_new', url: './#/snap/p_brand_new' });
  assert.equal(goHistory.length, 0, 'Must await cloudPull before giving up on newly admitted patient');
  releasePull();
  await new Promise((r) => setTimeout(r, 20));
  deferCloudPull = null;
  assert.equal(ctx.route.page, 'snap');
  assert.equal(ctx.route.id, 'p_brand_new');

  // Genuinely purged patient falls back to 'home' (not 'setup')
  toasts.length = 0;
  ctx.notifQueue({ id: 'n_gone', event_type: 'admission', patient_id: 'p_nonexistent', url: './#/snap/p_nonexistent' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ctx.route.page, 'home', 'Missing patient after server sync falls back cleanly to home (never setup theme)');
  assert.equal(toasts.at(-1).t, 'bad');

  // 6. Legacy ./#/pgts/<id> roster without roster_type upgrades from generic 'rosters' to exact 'facultyrosters' once wardLoadPublishedRosters resolves
  rostersList = [];
  let releaseRosters;
  deferRosterLoad = new Promise((res) => { releaseRosters = res; });
  ctx.notifQueue({ id: 'n_ros_async', url: './#/pgts/fac_9' });
  assert.equal(ctx.route.page, 'rosters');
  releaseRosters();
  await new Promise((r) => setTimeout(r, 20));
  deferRosterLoad = null;
  assert.equal(ctx.route.page, 'facultyrosters', 'Generic rosters route upgrades to facultyrosters once loaded');
  assert.equal(ctx.route.id, 'fac_9');
  assert.equal(ctx.wardRosterViewMode, 'all');

  // 7. Announcement click during an in-flight background wsLoadPopups() preserves openId and opens the exact requested popup (never list[0])
  let releasePopups;
  deferPopupLoad = new Promise((res) => { releasePopups = res; });
  const bgLoad = ctx.wsLoadPopups({ force: true }); // in-flight boot pull WITHOUT openId!
  ctx.notifQueue({ id: 'n_ann_race', type: 'announcement', popup_id: 'pop_1', url: './#/announcements/pop_1' });
  releasePopups();
  await bgLoad;
  await new Promise((r) => setTimeout(r, 20));
  deferPopupLoad = null;
  assert.equal(ctx.ui.wsPopupActiveId, 'pop_1', 'Concurrent wsLoadPopups must open exact notified popup pop_1 rather than dropping openId or opening pop_2');

  // 8. Requesting a deleted popup ID must NOT fall back to opening an unrelated popup[0]
  ctx.ui.wsPopupActiveId = null;
  toasts.length = 0;
  await ctx.wsOpenPopupById('pop_deleted_999');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ctx.ui.wsPopupActiveId, null, 'Deleted/unavailable popup ID must never open another random popup');

  // 9. Historical acknowledged handover expands Earlier handovers; completed task opens Tasks in 'all' filter
  ctx.ui.hHist = false;
  ctx.notifQueue({ id: 'n_ho_old', type: 'handover', handover_id: 'h_old', url: './#/handover' });
  assert.equal(ctx.route.page, 'handover');
  assert.equal(ctx.ui.hHist, true, 'Tapping an acknowledged handover notification expands Earlier handovers so it is visible');

  ctx.notifQueue({ id: 'n_tk_done', type: 'task', task_id: 't_done', url: './#/tasks' });
  assert.equal(ctx.route.page, 'tasks');
  assert.equal(ctx.ui.tfilter, 'all', 'Tapping a completed task notification sets Tasks filter to All');

  ctx.notifQueue({ id: 'n_tk_mine', type: 'task', task_id: 't_mine', url: './#/tasks' });
  assert.equal(ctx.route.page, 'tasks');
  assert.equal(ctx.ui.tfilter, 'mine', 'Tapping my open task notification sets Tasks filter to My tasks');
});

test('App update snooze persists across reloads, wsApplyAppUpdate awaits installing SW, and wsPopupReset clears _wsPopupSig', async () => {
  const swPath = path.resolve(import.meta.dirname, '../sw.js');
  const swJs = fs.readFileSync(swPath, 'utf8');
  assert.ok(swJs.includes('isNav ? 10000 : 12000'), 'sw.js navigation timeout must allow 10s for 3MB index.html');

  const updStart = html.indexOf('/* APP_UPDATE_CHECK_START */');
  const updEnd = html.indexOf('function pushLaunchPromptOverlay()');
  const popStart = html.indexOf('// ==================== ADMIN SERVER PUSH & POPUP ANNOUNCEMENTS ====================');
  const popEnd = html.indexOf('async function wsLoadAdminPopups');
  assert.ok(updStart > 0 && updEnd > updStart && popStart > updEnd && popEnd > popStart);

  const ssMap = new Map();
  const lsMap = new Map();
  const swListeners = [];
  let skipWaitingCalled = false;
  let reloadCalled = false;
  const instListeners = new Set();
  const installingWorker = {
    state: 'installing',
    addEventListener: (_e, fn) => instListeners.add(fn),
    removeEventListener: (_e, fn) => instListeners.delete(fn)
  };
  const waitingWorker = {
    postMessage: (msg) => {
      if (msg && msg.type === 'SKIP_WAITING') {
        skipWaitingCalled = true;
        swListeners.slice().forEach((fn) => fn());
      }
    }
  };
  const reg = {
    installing: installingWorker,
    waiting: null,
    update: async () => {},
    addEventListener: () => {}
  };
  let renderCount = 0;

  const ctx = {
    APP_VERSION: '2.5',
    APP_BUILD: 'psychoasis-pwa-2.5',
    S: { userId: 'u_res_1', residents: [{ id: 'u_res_1', role: 'resident', displayName: 'Dr Res' }] },
    ui: { appUpdateBanner: false, appUpdateModal: false, appUpdateWarnConfirm: false, wsPopupItems: [] },
    route: { page: 'home', id: null },
    OA: {}, FB: {}, pending: [],
    myOutbox: () => [],
    typingTarget: () => false,
    overlayOpen: () => false,
    wsShouldBlockWithInstallGate: () => false,
    isOfficeAdmin: () => false,
    isIntern: () => false,
    isNurse: () => false,
    canAdmin: () => false,
    canBroadcast: () => true,
    sessionVerified: true,
    sessionTok: 'tok-upd',
    sb: {
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
      rpc: async (fn) => {
        if (fn === 'ward_popup_inbox') {
          return {
            data: {
              ok: true,
              items: [{
                id: 'pop_sig_1', kind: 'notice', theme: 'auto', title: 'Notice', body: 'Hi',
                is_live: true, active: true, updated_at: '2026-12-28T10:00:00Z',
                dismissed_at: '2026-12-28T10:01:00Z', seen_at: '2026-12-28T10:00:30Z'
              }]
            },
            error: null
          };
        }
        return { data: { ok: true }, error: null };
      }
    },
    user: () => ({ id: 'u_res_1', role: 'resident', displayName: 'Dr Res' }),
    ico: () => '<ico/>',
    esc: (s) => String(s ?? ''),
    stamp: () => '28 Dec',
    go: () => {},
    toast: () => {},
    setBusy: () => {},
    render: () => { renderCount++; },
    flushPending: async () => {},
    sessionStorage: {
      getItem: (k) => (ssMap.has(k) ? ssMap.get(k) : null),
      setItem: (k, v) => ssMap.set(k, String(v)),
      removeItem: (k) => ssMap.delete(k)
    },
    localStorage: {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v)),
      removeItem: (k) => lsMap.delete(k)
    },
    location: { protocol: 'https:', reload: () => { reloadCalled = true; } },
    navigator: {
      onLine: true,
      serviceWorker: {
        controller: {},
        getRegistration: async () => reg,
        addEventListener: (ev, fn) => { if (ev === 'controllerchange') swListeners.push(fn); }
      }
    },
    fetch: async () => ({ ok: true, json: async () => ({ version: '2.6', build: 'psychoasis-pwa-2.6' }) }),
    AbortController: class { abort() {} },
    Date, Math, Promise, Set, Array, Object, Number, String, JSON,
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; },
    clearTimeout
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(
    html.slice(updStart, updEnd) + '\n' + html.slice(popStart, popEnd) +
    '\nObject.assign(this, { wsCheckForUpdates, wsDismissUpdatePrompt, wsApplyAppUpdate, wsUpdateState, wsLoadPopups, wsPopupReset });',
    ctx
  );

  // 1. Auto check finds 2.6 -> dismiss with "Later" -> simulated reload keeps snooze active!
  await ctx.wsCheckForUpdates();
  assert.equal(ctx.ui.appUpdateModal, true);
  ctx.wsDismissUpdatePrompt();
  assert.equal(ctx.ui.appUpdateModal, false);
  assert.equal(ctx.ui.appUpdateBanner, false);

  ctx.ui.appUpdate = null;
  ctx.ui.appUpdateModal = false;
  ctx.ui.appUpdateBanner = false;
  await ctx.wsCheckForUpdates({ manual: false });
  // Trigger bypass debounce by resetting _wsUpdateLastCheckAt
  vm.runInContext('_wsUpdateLastCheckAt = 0;', ctx);
  await ctx.wsCheckForUpdates();
  assert.equal(ctx.ui.appUpdateModal, false, 'Snoozed version must not re-open automatically after reload in same session');
  assert.equal(ctx.ui.appUpdateBanner, false, 'Snoozed version must not show banner automatically after reload');
  assert.equal(ctx.wsUpdateState().hasUpdate, true, 'About page must still know an update is available');

  // Manual check clears snooze and opens modal
  await ctx.wsCheckForUpdates({ manual: true });
  assert.equal(ctx.ui.appUpdateModal, true);

  // 2. wsApplyAppUpdate awaits reg.installing -> reg.waiting -> SKIP_WAITING -> reload
  const applyP = ctx.wsApplyAppUpdate(false);
  setTimeout(() => {
    reg.installing = null;
    reg.waiting = waitingWorker;
    installingWorker.state = 'installed';
    instListeners.forEach((fn) => fn());
  }, 20);
  await applyP;
  assert.equal(skipWaitingCalled, true, 'wsApplyAppUpdate must await installing SW and send SKIP_WAITING');
  assert.equal(reloadCalled, true, 'wsApplyAppUpdate must reload after activating SW');

  // 3. wsPopupReset clears _wsPopupSig so login reload re-renders bell button for dismissed popups
  await ctx.wsLoadPopups({ force: true });
  const beforeResetRenders = renderCount;
  ctx.wsPopupReset();
  await ctx.wsLoadPopups({ force: true });
  assert.ok(renderCount > beforeResetRenders, 'wsLoadPopups after wsPopupReset must call render() even when popup items are dismissed');
});
