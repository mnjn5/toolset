// 단축키(Alt+G, 크롬 단축키로 등록된 경우) → 현재 탭에 입력창 열기
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "open-jump") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.startsWith("https://docs.google.com/presentation/")) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.__slideJumper && window.__slideJumper.openOverlay(),
    });
  } catch (e) {
    console.warn("[Slide Jumper]", e);
  }
});
