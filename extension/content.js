/**
 * Content Script
 * 职责：
 * 1. 注入识别标识 window.__GWQ_EXTENSION_INSTALLED__ = true
 * 2. 监听页面的 window.postMessage 消息并转发给 background.js
 * 3. 接收 background.js 的回复并通过 window.postMessage 传回给网页
 */

(() => {
  const EXTENSION_ID = chrome.runtime.id;
  const CHANNEL_IN = "GWQ_PAGE_REQUEST";
  const CHANNEL_OUT = "GWQ_EXTENSION_RESPONSE";

  // 向页面 DOM 派发已加载事件
  try {
    const readyEvent = new CustomEvent("gwq-extension-ready", {
      detail: { extensionId: EXTENSION_ID, version: "1.0.0" }
    });
    window.dispatchEvent(readyEvent);
  } catch (e) {}

  // 监听网页发送过来的 postMessage
  window.addEventListener("message", (event) => {
    // 安全校验：只接受同源窗口且符合标识的消息
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.target !== CHANNEL_IN) return;

    const { reqId, action, payload } = msg;

    // 转发给 Background Service Worker
    chrome.runtime.sendMessage({ action, payload }, (response) => {
      const lastErr = chrome.runtime.lastError;
      const result = lastErr
        ? { success: false, error: lastErr.message }
        : response;

      // 将结果回传给网页端
      window.postMessage(
        {
          target: CHANNEL_OUT,
          reqId: reqId,
          action: action,
          result: result
        },
        "*"
      );
    });
  });

  // 在页面上下文中注入全局标记（通过 DOM script 注入至 window 顶层对象）
  try {
    const script = document.createElement("script");
    script.textContent = `
      window.__GWQ_EXTENSION_INSTALLED__ = true;
      window.__GWQ_EXTENSION_ID__ = "${EXTENSION_ID}";
    `;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  } catch (e) {
    // 忽略在某些极端安全策略下的注入错误
  }
})();
