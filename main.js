const {
  app, BrowserWindow, ipcMain, desktopCapturer, screen, shell,
  clipboard, globalShortcut, Tray, Menu, nativeTheme,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { decodeAll } = require('./decode');
const { makeIcon } = require('./icon');

const HOTKEY = 'CommandOrControl+Shift+Q';
const HOTKEY_LABEL = 'Ctrl+Shift+Q';
const WIN_W = 380;
const WIN_H = 540;
let win, tray, bubble;
const BUBBLE = 56; // floating button window size
let quitting = false;
let scanning = false;

// ---- Theme: 'auto' follows Windows; 'day' / 'night' are fixed choices ----
const BG = { day: '#e7e1d4', night: '#1b1d22' };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { theme: 'auto', lang: 'ar', bubble: true, bubblePos: null }; // Arabic first; English is one click away

// ---- Language: 'auto' follows Windows; 'ar' / 'en' are fixed choices ----
const T = {
  en: {
    scan: 'Scan screen', area: 'Select area', show: 'Show window', startup: 'Start with Windows',
    theme: 'Theme', auto: 'Auto (match Windows)', day: 'Day', night: 'Night',
    language: 'Language', quit: 'Quit', bubble: 'Floating scan button',
    bubbleTip: 'Click to scan · drag to move · right-click for menu',
    tooltip: (hk) => `Screen QR Scanner — click to scan (${hk})`,
    runningTitle: 'Screen QR Scanner is running',
    runningBody: (hk) => `Click the tray icon or press ${hk} to scan your screen.`,
    runningNoHotkey: 'Click the tray icon to scan your screen. (The shortcut is used by another app.)',
  },
  ar: {
    scan: 'امسح الشاشة', area: 'تحديد منطقة', show: 'إظهار النافذة', startup: 'التشغيل مع بدء ويندوز',
    theme: 'المظهر', auto: 'تلقائي (حسب ويندوز)', day: 'نهاري', night: 'ليلي',
    language: 'اللغة', quit: 'خروج', bubble: 'زر المسح العائم',
    bubbleTip: 'انقر للمسح · اسحب للتحريك · انقر بزر الفأرة الأيمن للقائمة',
    tooltip: (hk) => `ماسح QR — انقر للمسح (${hk})`,
    runningTitle: 'ماسح QR يعمل الآن',
    runningBody: (hk) => `انقر على الأيقونة أو اضغط ${hk} لمسح الشاشة.`,
    runningNoHotkey: 'انقر على الأيقونة لمسح الشاشة. (الاختصار مستخدم من تطبيق آخر.)',
  },
};
function effectiveLang() {
  if (settings.lang === 'ar' || settings.lang === 'en') return settings.lang;
  const sys = [...(app.getPreferredSystemLanguages?.() || []), app.getLocale()];
  return sys.some((l) => /^ar\b/i.test(l || '')) ? 'ar' : 'en';
}
const t = () => T[effectiveLang()];
function setLang(pref) {
  settings.lang = pref;
  saveSettings();
  if (tray) tray.setToolTip(t().tooltip(HOTKEY_LABEL));
  buildTrayMenu();
  if (win) win.webContents.send('lang', effectiveLang());
  sendBubbleData();
}
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch {}
}
function saveSettings() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {}
}
function effectiveTheme() {
  if (settings.theme === 'day' || settings.theme === 'night') return settings.theme;
  return nativeTheme.shouldUseDarkColors ? 'night' : 'day';
}
function setTheme(pref) {
  settings.theme = pref;
  saveSettings();
  applyTheme();
  buildTrayMenu();
}
function applyTheme() {
  const t = effectiveTheme();
  if (win) {
    win.setBackgroundColor(BG[t]);
    win.webContents.send('theme', t);
  }
  if (bubble) bubble.webContents.send('theme', t);
}

// Only one copy runs; launching again just shows the existing window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}

function createWindow() {
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    show: false, // starts tucked away in the tray
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    title: 'Screen QR Scanner',
    icon: makeIcon(64),
    backgroundColor: BG[effectiveTheme()],
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'index.html'));

  // Close and minimize both send the app to the tray instead of quitting.
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
  win.on('minimize', (e) => { e.preventDefault(); win.hide(); });
}

// Place the panel in the corner next to the tray, like a flyout.
// Centre the panel on the screen the mouse is on, where the person is looking.
function positionWindow() {
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  win.setPosition(Math.round(wa.x + (wa.width - WIN_W) / 2), Math.round(wa.y + (wa.height - WIN_H) / 2));
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) positionWindow();
  win.show();
  win.focus();
}

// The portable exe runs from a temp copy; point autostart at the real file.
// Started by Windows at sign-in: stay quietly in the tray instead of opening the window.
const AUTOSTART_ARG = '--autostart';
function loginItemOptions() {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  return { ...(portable ? { path: portable } : {}), args: [AUTOSTART_ARG] };
}

function createTray() {
  tray = new Tray(makeIcon(32));
  tray.setToolTip(t().tooltip(HOTKEY_LABEL));
  buildTrayMenu();
  tray.on('click', () => scanAndReport());
  tray.on('double-click', () => showWindow());
}

function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

function menuTemplate() {
  const s = t();
  const themeItem = (label, value) => ({
    label, type: 'radio', checked: settings.theme === value, click: () => setTheme(value),
  });
  const langItem = (label, value) => ({
    label, type: 'radio', checked: settings.lang === value, click: () => setLang(value),
  });
  return [
    { label: `${s.scan}\t${HOTKEY_LABEL}`, click: () => scanAndReport() },
    { label: s.area, click: () => selectArea() },
    { label: s.show, click: () => showWindow() },
    { type: 'separator' },
    { label: s.bubble, type: 'checkbox', checked: settings.bubble, click: (item) => setBubble(item.checked) },
    {
      label: s.startup,
      type: 'checkbox',
      checked: app.getLoginItemSettings(loginItemOptions()).openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, ...loginItemOptions() }),
    },
    {
      label: s.theme,
      submenu: [themeItem(s.auto, 'auto'), themeItem(s.day, 'day'), themeItem(s.night, 'night')],
    },
    {
      label: s.language,
      // Language names stay in their own language so anyone can find theirs.
      submenu: [langItem(s.auto, 'auto'), langItem('العربية', 'ar'), langItem('English', 'en')],
    },
    { type: 'separator' },
    { label: s.quit, click: () => { quitting = true; app.quit(); } },
  ];
}

// ---- Floating scan button: a small always-on-top tile; click = scan ----
function bubbleDefaultPos() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - BUBBLE - 16, y: wa.y + Math.round(wa.height * 0.62) };
}
// Keep the button fully on some screen, even after monitors change.
function clampToScreen(p) {
  const wa = screen.getDisplayNearestPoint({ x: p.x + BUBBLE / 2, y: p.y + BUBBLE / 2 }).workArea;
  return {
    x: Math.min(Math.max(p.x, wa.x), wa.x + wa.width - BUBBLE),
    y: Math.min(Math.max(p.y, wa.y), wa.y + wa.height - BUBBLE),
  };
}
function sendBubbleData() {
  if (!bubble) return;
  bubble.webContents.send('bubble-data', {
    icon: makeIcon(48).toDataURL({ scaleFactor: 2 }), theme: effectiveTheme(), tip: t().bubbleTip,
  });
}
function createBubble() {
  if (bubble) return;
  const pos = clampToScreen(settings.bubblePos || bubbleDefaultPos());
  bubble = new BrowserWindow({
    ...pos, width: BUBBLE, height: BUBBLE,
    frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, skipTaskbar: true, focusable: false, hasShadow: false, show: false,
    title: 'Screen QR Scanner button',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  bubble.setAlwaysOnTop(true, 'pop-up-menu');
  // Leave the button out of screenshots so it never hides a code underneath.
  bubble.setContentProtection(true);
  bubble.loadFile(path.join(__dirname, 'bubble.html'));
  bubble.webContents.on('did-finish-load', () => { sendBubbleData(); bubble.showInactive(); keepBubbleOnTop(); });
  bubble.on('closed', () => { bubble = null; });
}
// Windows can drop a window's "always on top" when other top-most windows come and go
// (our own picker, full-screen apps), and ignores it if set before the window shows. Put the
// button back on top every couple of seconds. ('status' and 'floating' don't stick on Windows.)
function keepBubbleOnTop() {
  if (!bubble || bubble.isDestroyed() || pickers.length) return;
  bubble.setAlwaysOnTop(false);
  bubble.setAlwaysOnTop(true, 'pop-up-menu');
}
setInterval(keepBubbleOnTop, 2000);

function setBubble(on) {
  settings.bubble = on;
  saveSettings();
  if (on) createBubble(); else if (bubble) bubble.destroy();
  buildTrayMenu();
}
let dragFrom = null;
ipcMain.on('bubble-drag-start', () => {
  if (!bubble) return;
  const [x, y] = bubble.getPosition();
  dragFrom = { x, y, cursor: screen.getCursorScreenPoint() };
});
ipcMain.on('bubble-drag', () => {
  if (!bubble || !dragFrom) return;
  const c = screen.getCursorScreenPoint();
  bubble.setBounds({ x: dragFrom.x + c.x - dragFrom.cursor.x, y: dragFrom.y + c.y - dragFrom.cursor.y, width: BUBBLE, height: BUBBLE });
});
ipcMain.on('bubble-drag-end', () => {
  if (!bubble) return;
  const [x, y] = bubble.getPosition();
  const p = clampToScreen({ x, y });
  bubble.setBounds({ ...p, width: BUBBLE, height: BUBBLE });
  settings.bubblePos = p;
  saveSettings();
});
ipcMain.on('bubble-menu', () => Menu.buildFromTemplate(menuTemplate()).popup({ window: bubble }));

function webUrl(text) {
  try {
    const u = new URL(text.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch { return null; }
}

function parseWifi(text) {
  if (!/^WIFI:/i.test(text)) return null;
  const field = (k) => {
    const m = text.match(new RegExp(`[:;]${k}:((?:\\\\.|[^;])*)`, 'i'));
    return m ? m[1].replace(/\\(.)/g, '$1') : '';
  };
  return { ssid: field('S'), password: field('P'), security: field('T') || '' };
}

// Official sites whose certificate/licence links can be trusted. A link that only
// looks like one of them (similar name, a copied page path, a fake "gov") is flagged as forged.
const OFFICIAL = [
  { domain: 'alriyadh.gov.sa', ar: 'أمانة الرياض', en: 'Riyadh Municipality', names: ['alriyadh', 'riyadh'] },
];
const OFFICIAL_PATHS = /BuildingLicense|DisplayLicenseDetails|OccupancyCertificate/i;

function levenshtein(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

// Returns { official } for a real official site, { fake } for an imitation, or {}.
function officialCheck(u) {
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  for (const o of OFFICIAL) {
    if (host === o.domain || host.endsWith('.' + o.domain)) return { official: { ar: o.ar, en: o.en } };
  }
  // Undo the usual disguises: punycode look-alikes, accents, Cyrillic letters, digits for letters, dashes.
  let shown = host;
  try { shown = require('node:url').domainToUnicode(host) || host; } catch {}
  const skel = shown.normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[Ѐ-ӿ]/g, (c) => ({ 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ӏ': 'l' }[c] || c))
    .replace(/[0134578]/g, (c) => ({ 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' }[c]))
    .replace(/[-_]/g, '');
  const flat = skel.replace(/\./g, '');
  // Is some piece of the name within 2 letters of an official name?
  const near = (n) => {
    for (let len = n.length - 2; len <= n.length + 2; len++) {
      for (let i = 0; i + len <= flat.length; i++) if (len > 3 && levenshtein(flat.slice(i, i + len), n) <= 2) return true;
    }
    return false;
  };
  for (const o of OFFICIAL) {
    if (o.names.some((n) => flat.includes(n) || (n.length >= 6 && near(n)))) return { fake: { ar: o.ar, en: o.en } };
  }
  if (OFFICIAL_PATHS.test(u.pathname)) return { fake: OFFICIAL.length === 1 ? { ar: OFFICIAL[0].ar, en: OFFICIAL[0].en } : null };
  // Pretends to be a Saudi government site without being one.
  const realGov = /\.gov(\.[a-z]{2})?$/.test(host);
  if (!realGov && (/(^|[.-])gov([.-]|$)/.test(host) || flat.includes('govsa'))) return { fake: null };
  return {};
}

// Describe a decoded code so the UI can show it (and any warnings) inline.
function analyze(text) {
  const u = webUrl(text);
  if (u) {
    const warnings = [];
    // Codes, translated by the page into the current language.
    if (u.protocol === 'http:') warnings.push('http');
    if (u.hostname.split('.').some((p) => p.startsWith('xn--'))) warnings.push('lookalike');
    if (u.username || u.password) warnings.push('login');
    const oc = officialCheck(u);
    if (oc.fake !== undefined) warnings.unshift('fake');
    return { kind: 'link', text, host: u.hostname.replace(/^www\./, ''), warnings, official: oc.official || null, fakeOf: oc.fake || null };
  }
  const wifi = parseWifi(text);
  if (wifi) return { kind: 'wifi', text, wifi };
  return { kind: 'text', text };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Capture and decode ----
// The last screenshots stay in memory so a dragged area can be re-scanned.
let lastCaptures = []; // [{ image: NativeImage, display }]
let lastResults = [];
let panelWasVisible = false;
let pickers = [];

// Screenshot every monitor (with our panel hidden) and decode all QR codes.
async function capture() {
  panelWasVisible = !!(win && win.isVisible());
  if (panelWasVisible) { win.hide(); await sleep(250); }

  const displays = screen.getAllDisplays();
  let maxW = 0, maxH = 0;
  for (const d of displays) {
    maxW = Math.max(maxW, Math.round(d.size.width * d.scaleFactor));
    maxH = Math.max(maxH, Math.round(d.size.height * d.scaleFactor));
  }
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: maxW, height: maxH },
  });
  lastCaptures = sources
    .map((src, i) => ({
      image: src.thumbnail,
      display: displays.find((d) => String(d.id) === String(src.display_id)) || displays[i] || screen.getPrimaryDisplay(),
    }))
    .filter((c) => !c.image.isEmpty());

  const results = [];
  const seen = new Set();
  for (let ci = 0; ci < lastCaptures.length; ci++) {
    const { width, height } = lastCaptures[ci].image.getSize();
    for (const f of await decodeAll(lastCaptures[ci].image.toBitmap(), width, height)) { // BGRA on Windows
      if (seen.has(f.data)) continue;
      seen.add(f.data);
      results.push(describe(f, ci));
    }
  }
  // Number codes in reading order: by screen, then row, then across the row
  // (right to left in Arabic, left to right in English).
  const rtl = effectiveLang() === 'ar';
  results.sort((a, b) => {
    if (a.capture !== b.capture) return a.capture - b.capture;
    const ay = a.box.y + a.box.h / 2, by = b.box.y + b.box.h / 2;
    const sameRow = Math.abs(ay - by) < Math.max(a.box.h, b.box.h) / 2;
    if (!sameRow) return ay - by;
    return rtl ? b.box.x - a.box.x : a.box.x - b.box.x;
  });
  lastResults = results;
  return results;
}

// A decoded code plus where it is (as fractions of its screen) and a small picture of it.
function describe(found, ci) {
  const cap = lastCaptures[ci];
  const { width, height } = cap.image.getSize();
  const b = found.box;
  const info = analyze(found.data);
  if (found.barcode && info.kind === 'text') info.kind = 'barcode'; // product number etc.
  return {
    ...info,
    screen: lastCaptures.length > 1 ? ci + 1 : null,
    capture: ci,
    box: { x: b.x0 / width, y: b.y0 / height, w: (b.x1 - b.x0) / width, h: (b.y1 - b.y0) / height },
    thumb: thumbnail(cap.image, b),
  };
}

function thumbnail(img, b) {
  const { width, height } = img.getSize();
  const pad = Math.round(Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.08) + 4;
  const x = Math.max(0, b.x0 - pad), y = Math.max(0, b.y0 - pad);
  const w = Math.min(width - x, b.x1 - b.x0 + pad * 2), h = Math.min(height - y, b.y1 - b.y0 + pad * 2);
  if (w < 2 || h < 2) return null;
  return img.crop({ x, y, width: w, height: h }).resize({ width: 128, height: 128, quality: 'best' }).toDataURL();
}

// Decode only the dragged area, enlarged so small or soft codes read better.
async function scanArea(ci, r) {
  const cap = lastCaptures[ci];
  if (!cap) return [];
  const { width, height } = cap.image.getSize();
  const x = Math.max(0, Math.round(r.x * width)), y = Math.max(0, Math.round(r.y * height));
  const w = Math.min(width - x, Math.round(r.w * width)), h = Math.min(height - y, Math.round(r.h * height));
  if (w < 8 || h < 8) return [];
  const crop = cap.image.crop({ x, y, width: w, height: h });
  const scale = Math.min(4, 900 / Math.min(w, h));
  const attempts = scale > 1.2
    ? [crop.resize({ width: Math.round(w * scale), height: Math.round(h * scale), quality: 'best' }), crop]
    : [crop];
  for (const img of attempts) {
    const s = img.getSize();
    const found = await decodeAll(img.toBitmap(), s.width, s.height);
    if (!found.length) continue;
    const seen = new Set();
    return found
      .filter((f) => !seen.has(f.data) && seen.add(f.data))
      .map((f) => describe({
        data: f.data, barcode: f.barcode,
        box: { // back to screenshot pixels
          x0: x + Math.floor((f.box.x0 / s.width) * w), y0: y + Math.floor((f.box.y0 / s.height) * h),
          x1: x + Math.ceil((f.box.x1 / s.width) * w), y1: y + Math.ceil((f.box.y1 / s.height) * h),
        },
      }, ci));
  }
  return [];
}

// ---- History: the last codes shown, newest first, kept on this PC only ----
const HISTORY_MAX = 30;
const historyFile = () => path.join(app.getPath('userData'), 'history.json');
let history = null;
function loadHistory() {
  if (history) return history;
  try { history = JSON.parse(fs.readFileSync(historyFile(), 'utf8')); } catch { history = []; }
  if (!Array.isArray(history)) history = [];
  return history;
}
function saveHistory() {
  try { fs.writeFileSync(historyFile(), JSON.stringify(history)); } catch {}
  if (win) win.webContents.send('history', history);
}
function addToHistory(results) {
  loadHistory();
  for (const r of [...results].reverse()) {
    history = history.filter((h) => h.text !== r.text); // scanning again moves it to the top
    const { screen: _s, capture: _c, box: _b, ...keep } = r;
    history.unshift({ ...keep, at: Date.now() });
  }
  history = history.slice(0, HISTORY_MAX);
  saveHistory();
}
ipcMain.handle('get-history', () => loadHistory());
ipcMain.handle('clear-history', () => { history = []; saveHistory(); return history; });

function showResult(res) {
  if (res.ok && res.results && res.results.length) addToHistory(res.results);
  win.webContents.send('scan-result', res);
  positionWindow();
  showWindow();
  return res;
}

// One scan from the tray, the hotkey or the panel. Several codes: let the person
// point at the one they mean. One or none: show it in the panel straight away.
async function scanFlow({ pickAlways = false } = {}) {
  if (scanning) return { busy: true };
  scanning = true;
  try {
    let results;
    try {
      results = await capture();
    } catch (err) {
      return showResult({ ok: false, error: String((err && err.message) || err) });
    }
    // Always point at the code on the frozen screen, even when there's only one (or none: drag an area).
    openPickers(results, pickAlways);
    return { picking: true };
  } finally {
    scanning = false;
  }
}
const scanAndReport = () => scanFlow();
const selectArea = () => scanFlow({ pickAlways: true });

// ---- On-screen picker: one full-screen window per monitor over a frozen screenshot ----
function openPickers(results, areaMode) {
  closePickers();
  lastCaptures.forEach((cap, ci) => {
    const b = cap.display.bounds;
    const p = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height,
      frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
      enableLargerThanScreen: true, backgroundColor: '#000000', title: 'Screen QR Scanner picker',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
    });
    p.setAlwaysOnTop(true, 'screen-saver');
    p.loadFile(path.join(__dirname, 'picker.html'));
    p.webContents.once('did-finish-load', () => {
      p.webContents.send('picker-data', {
        capture: ci,
        image: 'data:image/jpeg;base64,' + cap.image.toJPEG(90).toString('base64'),
        total: results.length,
        areaMode,
        lang: effectiveLang(),
        theme: effectiveTheme(),
        codes: pickerCodes(results, ci),
      });
      p.setBounds(b);
      p.show();
      // Focus the picker under the mouse so Esc and number keys work there.
      const cur = screen.getCursorScreenPoint();
      if (cur.x >= b.x && cur.x < b.x + b.width && cur.y >= b.y && cur.y < b.y + b.height) p.focus();
    });
    p.on('closed', () => { pickers = pickers.filter((w) => w !== p); });
    p.captureIndex = ci;
    pickers.push(p);
  });
}

// What each picker window needs to draw the codes on its own screen.
function pickerCodes(results, ci) {
  return results.map((r, i) => ({ r, i })).filter(({ r }) => r.capture === ci).map(({ r, i }) => ({
    index: i, number: i + 1, box: r.box, kind: r.kind,
    label: r.kind === 'link' ? r.host : r.kind === 'wifi' ? (r.wifi.ssid || 'Wi-Fi') : r.text.slice(0, 48),
    // What the quick-action card needs. Wi-Fi passwords stay here in the main process.
    text: r.kind === 'wifi' ? '' : r.text.slice(0, 300), warnings: r.warnings || [],
    hasPassword: !!(r.wifi && r.wifi.password), security: r.wifi ? r.wifi.security : '',
    official: r.official || null, fakeOf: r.fakeOf || null,
  }));
}

function closePickers() {
  for (const p of pickers) if (!p.isDestroyed()) p.destroy();
  pickers = [];
  keepBubbleOnTop();
}

ipcMain.handle('picker-choose', (_e, index) => {
  const chosen = lastResults[index];
  closePickers();
  if (chosen) showResult({ ok: true, results: [chosen] });
});
// Quick actions on the card shown over a code: act right away, no panel in between.
ipcMain.handle('picker-act', async (_e, index, action) => {
  const r = lastResults[index];
  if (!r) return false;
  addToHistory([r]);
  if (action === 'open') {
    const u = r.kind === 'link' && webUrl(r.text); // only web links, checked here again
    closePickers();
    if (u) await shell.openExternal(u.href);
    return !!u;
  }
  const value = { 'copy-pass': r.wifi && r.wifi.password, 'copy-name': r.wifi && r.wifi.ssid }[action] ?? r.text;
  clipboard.writeText(String(value || ''));
  return true;
});
ipcMain.handle('picker-close', () => closePickers());

// A dragged area: read just that part, then show what it found right there on the frozen screen.
ipcMain.handle('picker-area', async (_e, ci, rect) => {
  const results = await scanArea(ci, rect);
  results.forEach((r) => { r.capture = ci; });
  lastResults = results;
  for (const p of pickers) {
    if (!p.isDestroyed()) p.webContents.send('picker-update', { codes: pickerCodes(results, p.captureIndex), total: results.length, area: true });
  }
});
ipcMain.handle('picker-cancel', () => {
  closePickers();
  if (panelWasVisible) showWindow();
});

ipcMain.handle('scan', () => scanFlow());
ipcMain.handle('select-area', () => selectArea());

ipcMain.handle('copy', (_e, text) => { clipboard.writeText(String(text)); return true; });

// Opening only happens from the explicit Open button on a result card, and only
// for web links (checked again here, never trusting the page).
ipcMain.handle('open', async (_e, text) => {
  const u = webUrl(String(text));
  if (!u) return false;
  await shell.openExternal(u.href);
  win.hide();
  return true;
});

ipcMain.handle('hide', () => win.hide());
ipcMain.handle('get-theme', () => effectiveTheme());
ipcMain.handle('get-lang', () => effectiveLang());
// The panel's ع / EN button: switch to the other language.
ipcMain.handle('toggle-lang', () => {
  setLang(effectiveLang() === 'ar' ? 'en' : 'ar');
  return effectiveLang();
});
// The panel's sun/moon button: switch to the opposite of what's showing now.
ipcMain.handle('toggle-theme', () => {
  setTheme(effectiveTheme() === 'night' ? 'day' : 'night');
  return effectiveTheme();
});

app.whenReady().then(() => {
  app.setAppUserModelId('ScreenQRScanner');
  loadSettings();
  nativeTheme.on('updated', () => { if (settings.theme === 'auto') applyTheme(); });
  createWindow();
  createTray();
  if (settings.bubble) createBubble();
  // Start with Windows is on by default. Done once, so turning it off in the menu sticks.
  // (Only the installed app: a dev run would register electron.exe.)
  if (app.isPackaged && !settings.autostartDefaultApplied) {
    app.setLoginItemSettings({ openAtLogin: true, ...loginItemOptions() });
    settings.autostartDefaultApplied = true;
    saveSettings();
    buildTrayMenu();
  }
  screen.on('display-removed', () => { if (bubble) bubble.setBounds({ ...clampToScreen(settings.bubblePos || bubbleDefaultPos()), width: BUBBLE, height: BUBBLE }); });
  const ok = globalShortcut.register(HOTKEY, () => scanAndReport());
  // Opened by the person: show the window. Started with Windows: just the tray and the button.
  if (!process.argv.includes(AUTOSTART_ARG)) {
    win.once('ready-to-show', () => { positionWindow(); showWindow(); });
    return;
  }
  tray.displayBalloon({
    iconType: 'info',
    title: t().runningTitle,
    content: ok ? t().runningBody(HOTKEY_LABEL) : t().runningNoHotkey,
  });
});

app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
// Stay alive in the tray when the window is closed.
app.on('window-all-closed', () => {});
