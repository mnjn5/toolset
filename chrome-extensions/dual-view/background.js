const tabs = globalThis.browser?.tabs ?? chrome.tabs;
const session = chrome.storage.session;
const phone = { width: 390, height: 844, deviceScaleFactor: 3, mobile: true };
let queue = Promise.resolve();

function run(task) {
  const result = queue.then(task);
  queue = result.catch(error => console.warn(error.message));
  return result;
}

function webUrl(url) {
  return /^https?:\/\//i.test(url ?? "");
}

async function getPair(tabId) {
  const { pairs = {} } = await session.get("pairs");
  return Object.values(pairs).find(pair => pair.pc === tabId || pair.mobile === tabId);
}

async function storePair(pair, remove = false) {
  const { pairs = {} } = await session.get("pairs");
  if (remove) delete pairs[pair.pc];
  else pairs[pair.pc] = pair;
  await session.set({ pairs });
}

async function setZoom(tabId, percent) {
  await tabs.setZoomSettings(tabId, { scope: "per-tab" });
  await tabs.setZoom(tabId, percent / 100);
}

async function enableMobile(pair) {
  const target = { tabId: pair.mobile };
  let attached = false;
  try {
    await chrome.debugger.attach(target, "1.3");
    attached = true;
    await chrome.debugger.sendCommand(target, "Emulation.setDeviceMetricsOverride", phone);
    await chrome.debugger.sendCommand(target, "Emulation.setTouchEmulationEnabled", {
      enabled: true, maxTouchPoints: 5
    });
    pair.emulation = true;
  } catch {
    if (attached) await chrome.debugger.detach(target).catch(() => {});
    pair.emulation = false;
  }
}

async function stop(pair) {
  await storePair(pair, true);
  if (pair.emulation) await chrome.debugger.detach({ tabId: pair.mobile }).catch(() => {});
}

async function start(tab) {
  const url = tab.pendingUrl || tab.url;
  if (!(tab.splitViewId >= 0) && !webUrl(url)) throw new Error("HTTP 또는 HTTPS 페이지에서 시작해 주세요.");

  let pc = tab;
  let mobile;
  let created = false;
  if (tab.splitViewId >= 0) {
    const members = await tabs.query({ windowId: tab.windowId, splitViewId: tab.splitViewId });
    if (members.length !== 2) throw new Error("분할 화면의 탭 두 개를 확인할 수 없습니다.");
    [pc, mobile] = members.sort((a, b) => a.index - b.index);
  } else {
    if (!tabs.createSplit) {
      throw new Error("Chrome 탭 메뉴에서 먼저 분할 화면을 만든 뒤 다시 시작해 주세요.");
    }
    mobile = await tabs.create({
      windowId: tab.windowId, index: tab.index + 1,
      active: false, splitWithTabId: tab.id, url: "about:blank"
    });
    created = true;
    if (!(mobile.splitViewId >= 0)) {
      try {
        await tabs.createSplit([pc.id, mobile.id]);
      } catch (error) {
        await tabs.remove(mobile.id);
        throw error;
      }
    }
  }

  const pair = { pc: pc.id, mobile: mobile.id, pcZoom: Math.round(await tabs.getZoom(pc.id) * 100),
    mobileZoom: 100, emulation: false, pending: null, notice: "" };
  const sourceUrl = pc.pendingUrl || pc.url;
  if (!webUrl(sourceUrl)) throw new Error("왼쪽 탭에서 HTTP 또는 HTTPS 페이지를 열어 주세요.");
  await enableMobile(pair);
  await storePair(pair);
  try {
    if (created || (mobile.pendingUrl || mobile.url) !== sourceUrl) {
      await mirror(pair, pair.mobile, sourceUrl);
    }
    await Promise.allSettled([setZoom(pair.pc, pair.pcZoom), setZoom(pair.mobile, pair.mobileZoom)]);
  } catch (error) {
    await stop(pair);
    if (created) await tabs.remove(mobile.id).catch(() => {});
    throw error;
  }
  return pair;
}

async function mirror(pair, tabId, url) {
  pair.pending = { tabId, url };
  pair.notice = "";
  await storePair(pair);
  try {
    await tabs.update(tabId, { url });
  } catch (error) {
    pair.pending = null;
    pair.notice = "반대쪽 탭을 이동할 수 없습니다.";
    await storePair(pair);
    throw error;
  }
}

async function navigate(details, committed) {
  if (details.frameId !== 0 || !webUrl(details.url)) return;
  const pair = await getPair(details.tabId);
  if (!pair) return;
  if (committed) {
    const percent = details.tabId === pair.pc ? pair.pcZoom : pair.mobileZoom;
    await setZoom(details.tabId, percent).catch(() => {});
  }

  if (pair.pending?.tabId === details.tabId) {
    if (!committed && pair.pending.url !== details.url) {
      // A user changing the current SPA route can take over synchronization.
      pair.pending = null;
      await storePair(pair);
    } else {
      if (committed && pair.pending.url !== details.url) {
        pair.notice = "사이트 리디렉션으로 두 탭의 URL이 달라졌습니다.";
      }
      pair.pending = null;
      await storePair(pair);
      return;
    }
  }

  const other = details.tabId === pair.pc ? pair.mobile : pair.pc;
  const tab = await tabs.get(other);
  if ((tab.pendingUrl || tab.url) !== details.url) {
    await mirror(pair, other, details.url);
  } else if (pair.notice) {
    pair.notice = "";
    await storePair(pair);
  }
}

chrome.webNavigation.onCommitted.addListener(details => run(() => navigate(details, true)));
chrome.webNavigation.onHistoryStateUpdated.addListener(details => run(() => navigate(details, false)));
chrome.webNavigation.onReferenceFragmentUpdated.addListener(details => run(() => navigate(details, false)));
chrome.webNavigation.onErrorOccurred.addListener(details => run(async () => {
  if (details.frameId !== 0 || details.error === "net::ERR_ABORTED") return;
  const pair = await getPair(details.tabId);
  if (pair?.pending?.tabId === details.tabId) {
    pair.pending = null;
    pair.notice = "반대쪽 탭에서 페이지를 열 수 없습니다.";
    await storePair(pair);
  }
}));

chrome.debugger.onDetach.addListener(({ tabId }) => run(async () => {
  const pair = await getPair(tabId);
  if (pair?.mobile !== tabId || !pair.emulation) return;
  pair.emulation = false;
  await storePair(pair);
}));

tabs.onRemoved.addListener(tabId => run(async () => {
  const pair = await getPair(tabId);
  if (pair) await stop(pair);
}));

tabs.onUpdated.addListener((tabId, changes) => {
  if (changes.splitViewId === -1) run(async () => {
    const pair = await getPair(tabId);
    if (pair && (await tabs.get(tabId).catch(() => null))?.splitViewId === -1) await stop(pair);
  });
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("popup.html")) return;
  run(async () => {
    const [tab] = await tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error("현재 탭을 찾을 수 없습니다.");
    let pair = await getPair(tab.id);
    if (message.type === "start") pair ??= await start(tab);
    if (pair && message.type === "restore" && !pair.emulation) {
      await enableMobile(pair);
      await storePair(pair);
      if (!pair.emulation) throw new Error("오른쪽 탭의 개발자 도구를 닫고 다시 시도해 주세요.");
    }
    if (pair && message.type === "zoom") {
      const { side, percent } = message;
      if (!["pc", "mobile"].includes(side) || !Number.isInteger(percent) || percent < 25 || percent > 500) {
        throw new Error("25~500 사이의 정수 배율을 입력해 주세요.");
      }
      await setZoom(pair[side], percent);
      pair[side + "Zoom"] = percent;
      await storePair(pair);
    }
    if (pair && message.type === "stop") {
      const splitViewId = tab.splitViewId;
      if (splitViewId >= 0 && tabs.unsplit) await tabs.unsplit(splitViewId);
      await stop(pair);
      pair = null;
    }
    return { pair, canSplit: Boolean(tabs.createSplit), isSplit: tab.splitViewId >= 0 };
  }).then(reply, error => reply({ error: error.message }));
  return true;
});
