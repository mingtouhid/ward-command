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
  assert.ok(readyHtml.includes('Install Ward Sync'));

  // appinstalled fired
  const installed = createGateCtx({ nav: androidNav, store: { prompt: null, installed: true } });
  const installedSt = installed.ctx.wsInstallMaskStateSnapshot();
  assert.equal(installedSt.mode, 'installed');
  const installedHtml = installed.ctx.wsInstallMaskView(installedSt);
  assert.ok(installedHtml.includes('Ward Sync is installed'));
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
  assert.ok(safariHtml.includes('Add Ward Sync to Home Screen'));
  assert.ok(safariHtml.includes('Share') && safariHtml.includes('Add to Home Screen'));
  assert.ok(!safariHtml.includes('wsTriggerPwaInstall'));

  const iosChrome = createGateCtx({
    nav: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
    },
  });
  const iosChromeSt = iosChrome.ctx.wsInstallMaskStateSnapshot();
  assert.equal(iosChromeSt.mode, 'ios_other');
  assert.ok(iosChrome.ctx.wsInstallMaskView(iosChromeSt).includes('Copy Ward Sync link'));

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
  const vercelJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));

  const appVerMatch = html.match(/const APP_VERSION="([^"]+)";/);
  const appBuildMatch = html.match(/const APP_BUILD="([^"]+)";/);
  const swVerMatch = swJs.match(/const VERSION\s*=\s*"([^"]+)";/);
  assert.ok(appVerMatch && appBuildMatch && swVerMatch);
  assert.equal(versionJson.version, appVerMatch[1]);
  assert.equal(versionJson.build, appBuildMatch[1]);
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
