/**
 * 柜外清 Native Messaging 前端专用 SDK (page-sdk.js)
 * 支持双通道模式：
 * 1. window.postMessage 通道（零权限、任何域名/file协议可用、无视跨域与配置）
 * 2. chrome.runtime.sendMessage 通道（支持 externally_connectable 网页直接通讯）
 */

(function (global) {
  "use strict";

  const FIXED_EXTENSION_ID = "gdcojmniogkodfpnodkfmndjolchefom";
  const CHANNEL_IN = "GWQ_PAGE_REQUEST";
  const CHANNEL_OUT = "GWQ_EXTENSION_RESPONSE";

  // 请求队列
  const pendingRequests = new Map();

  // 监听来自扩展 content script 的回复
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.target !== CHANNEL_OUT || !msg.reqId) return;

    const handler = pendingRequests.get(msg.reqId);
    if (handler) {
      pendingRequests.delete(msg.reqId);
      clearTimeout(handler.timer);
      const res = msg.result;
      if (res && res.success) {
        handler.resolve(res.data);
      } else {
        handler.reject(new Error((res && res.error) || "请求失败"));
      }
    }
  });

  /**
   * 生成唯一请求 ID
   */
  function generateReqId() {
    return "gwq_req_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
  }

  const GwNativeClient = {
    extensionId: FIXED_EXTENSION_ID,

    /**
     * 1. 检测扩展是否已安装并可用
     * @param {number} timeoutMs 等待时间(毫秒)
     * @returns {Promise<boolean>}
     */
    checkExtension(timeoutMs = 1200) {
      if (window.__GWQ_EXTENSION_INSTALLED__) {
        return Promise.resolve(true);
      }

      return new Promise((resolve) => {
        let isResolved = false;

        const onReady = () => {
          if (!isResolved) {
            isResolved = true;
            window.removeEventListener("gwq-extension-ready", onReady);
            resolve(true);
          }
        };

        window.addEventListener("gwq-extension-ready", onReady);

        // 尝试通过 ping 发送探测请求
        this.sendAction("PING_EXTENSION", {}, Math.min(timeoutMs, 800))
          .then(() => {
            if (!isResolved) {
              isResolved = true;
              window.removeEventListener("gwq-extension-ready", onReady);
              resolve(true);
            }
          })
          .catch(() => {
            // 继续等待超时
          });

        setTimeout(() => {
          if (!isResolved) {
            isResolved = true;
            window.removeEventListener("gwq-extension-ready", onReady);
            resolve(!!window.__GWQ_EXTENSION_INSTALLED__);
          }
        }, timeoutMs);
      });
    },

    /**
     * 2. 底层发送指令给扩展（自动选择最优通道）
     * @param {string} action
     * @param {object} payload
     * @param {number} timeoutMs
     * @returns {Promise<any>}
     */
    sendAction(action, payload = {}, timeoutMs = 5000) {
      const reqId = generateReqId();

      // 方式 A：如果网页被配置了 chrome.runtime.sendMessage 权限，优先测试
      if (
        window.chrome &&
        chrome.runtime &&
        typeof chrome.runtime.sendMessage === "function" &&
        window.location.protocol.startsWith("http")
      ) {
        return new Promise((resolve, reject) => {
          let timer = null;
          let settled = false;

          timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              // 回退到 postMessage 通道
              this._sendViaPostMessage(reqId, action, payload, timeoutMs)
                .then(resolve)
                .catch(reject);
            }
          }, 1500);

          try {
            chrome.runtime.sendMessage(
              this.extensionId,
              { action, payload },
              (response) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);

                if (chrome.runtime.lastError || !response || !response.success) {
                  // 出错时自动切换到 postMessage 通道重试
                  this._sendViaPostMessage(reqId, action, payload, timeoutMs)
                    .then(resolve)
                    .catch(reject);
                } else {
                  resolve(response.data);
                }
              }
            );
          } catch (e) {
            clearTimeout(timer);
            this._sendViaPostMessage(reqId, action, payload, timeoutMs)
              .then(resolve)
              .catch(reject);
          }
        });
      }

      // 方式 B：默认通过 window.postMessage 桥接 (最通用稳定)
      return this._sendViaPostMessage(reqId, action, payload, timeoutMs);
    },

    /**
     * 通过 window.postMessage 与 Content Script 通信
     */
    _sendViaPostMessage(reqId, action, payload, timeoutMs) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingRequests.delete(reqId);
          reject(new Error(`请求超时 (${timeoutMs}ms)，请确认 Chrome 扩展与本地服务已正常安装运行。`));
        }, timeoutMs);

        pendingRequests.set(reqId, { resolve, reject, timer });

        window.postMessage(
          {
            target: CHANNEL_IN,
            reqId: reqId,
            action: action,
            payload: payload
          },
          "*"
        );
      });
    },

    /**
     * 3. 查询本地柜外清真实端口及服务状态
     * @returns {Promise<{port: number, wsUrl: string, protocol: string, processRunning: boolean, portListening: boolean}>}
     */
    async getPortInfo() {
      const isInstalled = await this.checkExtension(800);
      if (!isInstalled) {
        throw new Error("未检测到柜外清通信扩展，请先加载安装该扩展！");
      }
      return await this.sendAction("GET_PORT");
    },

    /**
     * 4. 静默启动本地柜外清服务
     */
    async startLocalService() {
      return await this.sendAction("START_SERVICE");
    },

    /**
     * 5. 纯 Native Messaging 传递自定义业务数据（无需开 HTTP/WS 端口）
     */
    async callNative(action, payload = {}) {
      return await this.sendAction("CALL_NATIVE", { action, ...payload });
    },

    /**
     * 6. 快捷建立 WebSocket 连接（自动查询真实端口，自动容错与拉起）
     * @param {object} options { onOpen, onMessage, onError, onClose, autoStartService }
     * @returns {Promise<WebSocket>}
     */
    async connectWebSocket(options = {}) {
      const info = await this.getPortInfo();
      if (!info.processRunning || !info.portListening) {
        if (options.autoStartService !== false) {
          console.warn("[GwNativeClient] 本地柜外清服务未启动，正在尝试通过扩展静默拉起...");
          await this.startLocalService();
          // 等待2秒重新检查端口
          await new Promise((r) => setTimeout(r, 2000));
        }
      }

      const wsUrl = info.wsUrl || `wss://127.0.0.1:${info.port || 12346}`;
      console.log(`[GwNativeClient] 正在连接柜外清 WebSocket: ${wsUrl}`);

      return new Promise((resolve, reject) => {
        try {
          const ws = new WebSocket(wsUrl);

          ws.onopen = (e) => {
            console.log("[GwNativeClient] WebSocket 连接成功！");
            if (options.onOpen) options.onOpen(e);
            resolve(ws);
          };

          ws.onmessage = (e) => {
            if (options.onMessage) options.onMessage(e);
          };

          ws.onerror = (e) => {
            console.error("[GwNativeClient] WebSocket 连接发生错误", e);
            if (options.onError) options.onError(e);
            reject(new Error(`无法连接到 ${wsUrl}，请检查系统证书或服务状态`));
          };

          ws.onclose = (e) => {
            console.log("[GwNativeClient] WebSocket 已断开", e);
            if (options.onClose) options.onClose(e);
          };
        } catch (err) {
          reject(err);
        }
      });
    },

    /**
     * 7. 兼容模式：为历史旧页面注入兼容的 TrlClient 对象
     */
    setupTrlClientPolyfill(onSubmitCallback) {
      if (!window.TrlClient) {
        window.TrlClient = {
          submit: function (jsonStr) {
            console.log("[TrlClient Polyfill] 收到提交数据:", jsonStr);
            if (typeof onSubmitCallback === "function") {
              onSubmitCallback(jsonStr);
            } else {
              // 默认通过 Native Messaging 发送
              GwNativeClient.callNative("submitData", { data: jsonStr })
                .then((res) => console.log("[TrlClient] Native 发送响应:", res))
                .catch((err) => console.error("[TrlClient] Native 发送失败:", err));
            }
          }
        };
        console.log("[GwNativeClient] 已注入兼容性 window.TrlClient");
      }
    }
  };

  global.GwNativeClient = GwNativeClient;
})(typeof window !== "undefined" ? window : this);
