// Slide Jumper - 구글 슬라이드 편집 화면에서 번호로 슬라이드 이동
// 왼쪽 썸네일 목록은 화면 근처만 그려 두므로(가상 스크롤) 목표 위치로 스크롤한 뒤
// 해당 썸네일의 data-slide-page-id 를 읽어 주소를 #slide=id.<ID> 로 바꿔 이동한다.
(() => {
  if (window.__slideJumper) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const scroller = () => document.querySelector(".punch-filmstrip-scroll");
  const thumbs = () => [...document.querySelectorAll(".punch-filmstrip-thumbnail")];

  const thumbIndex = (t) => {
    const g = t.querySelector('[id^="filmstrip-slide-"]');
    const m = g && g.id.match(/^filmstrip-slide-(\d+)-/);
    if (m) return Number(m[1]);
    const num = t.querySelector(".punch-filmstrip-thumbnail-pagenumber");
    return num ? Number(num.textContent) - 1 : -1;
  };
  const thumbY = (t) => {
    const m = (t.getAttribute("transform") || "").match(/translate\(\s*[-\d.]+[ ,]+([-\d.]+)/);
    return m ? Number(m[1]) : null;
  };
  const findThumb = (i) => thumbs().find((t) => thumbIndex(t) === i) || null;
  const thumbStep = () => {
    const ts = thumbs().map((t) => [thumbIndex(t), thumbY(t)]).filter(([i, y]) => i >= 0 && y != null);
    if (ts.length >= 2) {
      const a = ts[0], b = ts[ts.length - 1];
      if (b[0] !== a[0]) return (b[1] - a[1]) / (b[0] - a[0]);
    }
    return 102;
  };

  async function countSlides() {
    const sc = scroller();
    const old = sc.scrollTop;
    sc.scrollTop = sc.scrollHeight;
    let last = -1, stable = 0;
    for (let k = 0; k < 40 && stable < 4; k++) {
      await sleep(50);
      const m = Math.max(-1, ...thumbs().map(thumbIndex));
      if (m === last) stable++; else { last = m; stable = 0; }
    }
    sc.scrollTop = old;
    return last + 1;
  }

  async function goto(n) {
    try {
      n = parseInt(n, 10);
      if (!n || n < 1) return { ok: false, msg: "1 이상의 번호를 입력하세요." };
      const sc = scroller();
      if (!sc) return { ok: false, msg: "편집 화면의 슬라이드 목록을 찾지 못했습니다." };
      const i = n - 1;
      let t = findThumb(i);
      if (!t) {
        sc.scrollTop = Math.max(0, i * thumbStep() - sc.clientHeight / 2);
        for (let k = 0; k < 40 && !t; k++) { await sleep(50); t = findThumb(i); }
      }
      if (!t) {
        const total = await countSlides();
        return { ok: false, msg: total ? `1~${total} 사이로 입력하세요.` : `${n}번 슬라이드를 찾지 못했습니다.` };
      }
      const pageId = t.getAttribute("data-slide-page-id");
      if (!pageId) return { ok: false, msg: "슬라이드 ID를 읽지 못했습니다." };
      location.hash = "slide=id." + pageId;
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: "오류: " + (e && e.message) };
    }
  }

  // ---------- Alt+G 입력창 ----------
  let overlay = null;
  function closeOverlay() { if (overlay) { overlay.remove(); overlay = null; } }

  function openOverlay(errorMsg) {
    if (!scroller()) return false;
    if (overlay && overlay.isConnected) { overlay.querySelector("input").select(); return true; }
    overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;top:72px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
      "display:flex;align-items:center;gap:8px;padding:10px 12px;background:#fff;border-radius:10px;" +
      "box-shadow:0 6px 24px rgba(0,0,0,.25);font:14px/1.4 'Malgun Gothic',Roboto,sans-serif;color:#202124;";
    const label = document.createElement("span");
    label.textContent = "슬라이드";
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "numeric";
    input.autocomplete = "off";
    input.style.cssText =
      "width:90px;padding:6px 8px;font-size:18px;text-align:center;border:2px solid #f4b400;" +
      "border-radius:6px;outline:none;color:#202124;background:#fff;";
    const msg = document.createElement("span");
    msg.style.cssText = "color:#d93025;font-size:12px;";
    msg.textContent = errorMsg || "";
    overlay.append(label, input, msg);
    document.body.appendChild(overlay);

    ["keydown", "keypress", "keyup"].forEach((t) => overlay.addEventListener(t, (e) => e.stopPropagation()));
    input.addEventListener("keydown", async (e) => {
      if (e.key === "Escape") { e.preventDefault(); closeOverlay(); return; }
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      const n = parseInt(input.value.replace(/[^\d]/g, ""), 10);
      if (!n) { msg.textContent = "번호를 입력하세요."; return; }
      closeOverlay();
      const res = await goto(n);
      if (!res.ok) openOverlay(res.msg);
    });
    input.addEventListener("blur", () => setTimeout(() => {
      if (overlay && !overlay.contains(document.activeElement)) closeOverlay();
    }, 150));
    window.focus();
    setTimeout(() => input.focus(), 0);
    return true;
  }

  // 편집 중 키 입력은 숨은 iframe으로 가므로 같은 출처 iframe에도 Alt+G 감지를 연결
  const hookedDocs = new WeakSet();
  function onKey(e) {
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyG") {
      e.preventDefault();
      e.stopPropagation();
      openOverlay();
    }
  }
  function hook(win) {
    try {
      const doc = win.document;
      if (!doc || hookedDocs.has(doc)) return;
      hookedDocs.add(doc);
      win.addEventListener("keydown", onKey, true);
    } catch { /* 다른 출처 iframe */ }
  }
  hook(window);
  setInterval(() => {
    document.querySelectorAll("iframe").forEach((f) => { try { hook(f.contentWindow); } catch {} });
  }, 1000);

  // 팝업/백그라운드에서 chrome.scripting.executeScript 로 호출
  window.__slideJumper = { goto, openOverlay };
})();
