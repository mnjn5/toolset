const $ = (id) => document.getElementById(id);
const say = (text, color) => { $("msg").textContent = text; $("msg").style.color = color || "#d93025"; };

async function slidesTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.startsWith("https://docs.google.com/presentation/")) {
    throw new Error("구글 슬라이드 탭에서 사용하세요.");
  }
  return tab;
}

// 페이지(최상위 프레임)에서 함수 실행. 콘텐츠 스크립트가 없으면(새로고침 전 등) 먼저 주입
async function runInPage(tabId, func, args = []) {
  const exec = async () => {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
    return r && r.result;
  };
  let res = await exec();
  if (res && res.missing) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    res = await exec();
  }
  return res;
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("응답이 없습니다. 탭을 새로고침(F5) 후 다시 시도하세요.")), ms))]);
}

$("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const n = parseInt($("n").value.replace(/[^\d]/g, ""), 10);
  if (!n) { say("번호를 입력하세요."); return; }
  say("이동 중…", "#5f6368");
  try {
    const tab = await slidesTab();
    const res = await withTimeout(
      runInPage(tab.id, (n) => (window.__slideJumper ? window.__slideJumper.goto(n) : { missing: true }), [n]),
      6000
    );
    if (res && res.ok) window.close();
    else say((res && res.msg) || "이동하지 못했습니다.");
  } catch (err) {
    say(err.message || String(err));
  }
});

$("n").focus();
