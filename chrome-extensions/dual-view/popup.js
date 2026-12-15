const start = document.querySelector("#start");
const controls = document.querySelector("#controls");
const restore = document.querySelector("#restore");
const stop = document.querySelector("#stop");
const status = document.querySelector("#status");
const error = document.querySelector("#error");
const buttons = document.querySelectorAll("button");

function render({ pair, canSplit, isSplit }) {
  start.hidden = Boolean(pair) || (!canSplit && !isSplit);
  controls.hidden = !pair;
  if (!pair) {
    status.textContent = canSplit || isSplit
      ? "현재 페이지를 PC와 모바일로 나란히 검수합니다."
      : "Chrome 탭 메뉴에서 두 탭을 분할 화면으로 연 뒤 확장을 다시 열어 주세요.";
    return;
  }
  document.querySelector("#pcZoom").value = pair.pcZoom;
  document.querySelector("#mobileZoom").value = pair.mobileZoom;
  restore.hidden = pair.emulation;
  status.textContent = [
    pair.emulation ? "모바일 390 × 844 · URL 동기화 켜짐"
      : "URL 동기화 켜짐 · 확장 모바일 에뮬레이션 중단",
    pair.notice
  ].filter(Boolean).join(" / ");
}

async function request(message) {
  buttons.forEach(button => { button.disabled = true; });
  error.hidden = true;
  try {
    const result = await chrome.runtime.sendMessage(message);
    if (result.error) throw new Error(result.error);
    render(result);
  } catch (failure) {
    error.textContent = failure.message;
    error.hidden = false;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

start.addEventListener("click", () => request({ type: "start" }));
restore.addEventListener("click", () => request({ type: "restore" }));
stop.addEventListener("click", () => request({ type: "stop" }));
document.querySelectorAll("form").forEach(form => {
  form.addEventListener("submit", event => {
    event.preventDefault();
    request({ type: "zoom", side: form.dataset.side, percent: form.querySelector("input").valueAsNumber });
  });
});
request({ type: "status" });
