document.addEventListener("DOMContentLoaded", () => {
  const hostStatusEl = document.getElementById("hostStatus");
  const serviceStatusEl = document.getElementById("serviceStatus");
  const portDisplayEl = document.getElementById("portDisplay");
  const wsUrlDisplayEl = document.getElementById("wsUrlDisplay");
  const logBoxEl = document.getElementById("logBox");

  const btnCheck = document.getElementById("btnCheck");
  const btnStart = document.getElementById("btnStart");

  function log(msg) {
    const time = new Date().toTimeString().split(" ")[0];
    logBoxEl.textContent = `[${time}] ${msg}\n` + logBoxEl.textContent;
  }

  function checkStatus() {
    log("正在查询 Native Host 服务信息...");
    hostStatusEl.className = "badge badge-ok";
    hostStatusEl.textContent = "检测中...";

    chrome.runtime.sendMessage({ action: "GET_PORT" }, (response) => {
      const lastErr = chrome.runtime.lastError;
      if (lastErr || !response || !response.success) {
        const errMsg = lastErr ? lastErr.message : (response ? response.error : "未知错误");
        hostStatusEl.className = "badge badge-err";
        hostStatusEl.textContent = "连接失败";
        serviceStatusEl.className = "badge badge-err";
        serviceStatusEl.textContent = "未知";
        portDisplayEl.textContent = "--";
        wsUrlDisplayEl.textContent = "--";
        log("Native Host 错误: " + errMsg);
        return;
      }

      const data = response.data;
      hostStatusEl.className = "badge badge-success";
      hostStatusEl.textContent = "已连接";

      if (data.processRunning) {
        serviceStatusEl.className = "badge badge-success";
        serviceStatusEl.textContent = data.portListening ? "运行中 (已监听)" : "运行中 (未监听)";
      } else {
        serviceStatusEl.className = "badge badge-err";
        serviceStatusEl.textContent = "已停止";
      }

      portDisplayEl.textContent = data.port ? `${data.port} (类型 ${data.serverType || 4})` : "未知";
      wsUrlDisplayEl.textContent = data.wsUrl || "--";
      log(`检测成功! 端口: ${data.port}, 服务进程: ${data.processRunning ? "运行中" : "未运行"}`);
    });
  }

  btnCheck.addEventListener("click", checkStatus);

  btnStart.addEventListener("click", () => {
    log("正在下发静默拉起服务指令...");
    chrome.runtime.sendMessage({ action: "START_SERVICE" }, (response) => {
      if (response && response.success) {
        log("启动指令发送成功，正在重新检测状态...");
        setTimeout(checkStatus, 1500);
      } else {
        log("启动指令失败: " + (response ? response.error : "未知错误"));
      }
    });
  });

  // 初始自动检测一次
  checkStatus();
});
