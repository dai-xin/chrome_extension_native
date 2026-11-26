/**
 * Chrome MV3 Service Worker (Background)
 * 核心职责：桥接网页/扩展与本地 Native Messaging Host (com.bank.gwq.native)
 */

const NATIVE_HOST_NAME = "com.bank.gwq.native";

// 缓存最近一次检测到的服务状态
let cachedStatus = {
  connected: false,
  port: null,
  wsUrl: null,
  serviceRunning: false,
  lastCheckTime: null
};

/**
 * 封装与 Native Host 的单次异步消息发送 (带超时)
 */
function sendNativeMessageAsync(payload, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    let responded = false;
    const timer = setTimeout(() => {
      if (!responded) {
        responded = true;
        reject(new Error(`Native Messaging 请求超时 (${timeoutMs}ms)`));
      }
    }, timeoutMs);

    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, payload, (response) => {
        if (responded) return;
        responded = true;
        clearTimeout(timer);

        const lastErr = chrome.runtime.lastError;
        if (lastErr) {
          console.error("[Background] Native Messaging Error:", lastErr.message);
          reject(new Error(lastErr.message || "无法连接到本地 Native Host 程序，请检查注册表和程序路径。"));
        } else {
          resolve(response);
        }
      });
    } catch (err) {
      clearTimeout(timer);
      reject(err);
    }
  });
}

/**
 * 核心请求分发
 */
async function handleAction(action, payload = {}) {
  switch (action) {
    case "PING_EXTENSION":
      return {
        success: true,
        extensionVersion: "1.0.0",
        extensionId: chrome.runtime.id,
        timestamp: Date.now()
      };

    case "PING_HOST": {
      const res = await sendNativeMessageAsync({ action: "ping" });
      return res;
    }

    case "GET_PORT":
    case "GET_STATUS": {
      try {
        const res = await sendNativeMessageAsync({ action: "getPort" });
        if (res && res.success) {
          cachedStatus = {
            connected: true,
            port: res.port,
            wsUrl: res.wsUrl,
            serviceRunning: res.processRunning,
            portListening: res.portListening,
            lastCheckTime: Date.now()
          };
        }
        return res;
      } catch (err) {
        cachedStatus.connected = false;
        throw err;
      }
    }

    case "START_SERVICE": {
      const res = await sendNativeMessageAsync({ action: "startService" });
      return res;
    }

    case "STOP_SERVICE": {
      const res = await sendNativeMessageAsync({ action: "stopService" });
      return res;
    }

    case "READ_CONFIG": {
      const res = await sendNativeMessageAsync({ action: "readConfig", key: payload.key });
      return res;
    }

    case "CALL_NATIVE": {
      const res = await sendNativeMessageAsync(payload);
      return res;
    }

    default:
      throw new Error(`未知的操作类型: ${action}`);
  }
}

// 1. 监听来自 content script 的内部消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.action) {
    return false;
  }

  handleAction(message.action, message.payload || {})
    .then((result) => {
      sendResponse({ success: true, data: result });
    })
    .catch((error) => {
      sendResponse({ success: false, error: error.message || String(error) });
    });

  return true; // 保持异步通道开放
});

// 2. 监听来自网页的外部消息 (通过 externally_connectable)
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  console.log("[Background] 收到外部网页消息:", sender.url, message);
  if (!message || !message.action) {
    sendResponse({ success: false, error: "消息缺少 action 字段" });
    return false;
  }

  handleAction(message.action, message.payload || {})
    .then((result) => {
      sendResponse({ success: true, data: result });
    })
    .catch((error) => {
      sendResponse({ success: false, error: error.message || String(error) });
    });

  return true;
});

// 监听扩展安装/启动事件
chrome.runtime.onInstalled.addListener(() => {
  console.log("[Background] 柜外清通信扩展已就绪，Extension ID:", chrome.runtime.id);
});
