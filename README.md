# 柜外清通信方案三：Chrome 扩展 + Native Messaging

> **最稳定、企业级、彻底无视端口冲突与跨域限制**

---

## 一、方案核心优势与解决的痛点

在现代 Chrome 浏览器（尤其 Chrome 94+ 启用私有网络访问保护 PNA、全站强制 HTTPS/Mixed-Content 限制后），网页直接通过 HTTP/WebSocket 探测本地端口往往面临以下痛点：
1. **端口冲突与死写**：当本地预设端口（如 12346）被占用，底层改用动态随机端口后，前端网页无法自动感知。
2. **浏览器安全拦截**：`https://bank.com` 网页无法访问 `http://127.0.0.1`（Mixed Content），自签名证书过期或未信任会导致 WSS 握手失败。
3. **CORS 与预检请求**：跨域请求被阻断。
4. **服务存活不可控**：网页无法主动拉起已退出的本地 Windows 服务。

**方案三（Chrome 扩展 + Native Messaging）的解决之道：**
- **通信通道脱离网络层**：Chrome 扩展通过操作系统原生 Stdio 管道（stdin/stdout）直接与本地 Native Host 进程进行二进制通信。**不走 TCP 协议，不存在端口被占、防火墙阻断、CORS 跨域、混合内容限制**。
- **动态探查真实端口**：Native Host 直接读取本地 `websocket.ini` 配置文件，精确获取当前真实监听端口，实时告知网页。
- **支持全 Native 业务透传**：不仅能查端口，甚至可将业务数据直接通过 Native Messaging 双向收发，完全不需开放任何 HTTP 端口。
- **按需静默拉起服务**：当检测到本地 `SCCBAwsSvc` 服务未运行时，可由 Native Host 静默下发命令启动本地服务。

---

## 二、系统架构与数据流图

```mermaid
sequenceDiagram
    autonumber
    participant Page as 业务前端网页 (Any Domain / file://)
    participant CS as Content Script (content.js)
    participant BG as Service Worker (background.js)
    participant Host as Native Host (gwq_native_host.exe)
    participant Service as 柜外清硬件服务 (SCCBAwsSvc)

    Note over Page,Host: 1. 探查真实端口与服务状态
    Page->>CS: window.postMessage({ action: "GET_PORT" })
    CS->>BG: chrome.runtime.sendMessage({ action: "GET_PORT" })
    BG->>Host: chrome.runtime.sendNativeMessage("com.bank.gwq.native")
    Host->>Host: 读取 configuration/websocket.ini 及进程状态
    Host-->>BG: 返回端口 12346、运行状态、版本信息
    BG-->>CS: 转发响应数据
    CS-->>Page: window.postMessage 回传给前端 SDK

    alt 本地服务未运行
        Page->>Host: 触发 START_SERVICE 静默拉起本地 SCCBA 服务
    end

    Note over Page,Service: 2. 建立精准可靠的业务通道
    Page->>Service: 方式A: 直连真实端口 WSS / 方式B: 纯 Native 消息透传
```

---

## 三、目录结构

```text
chrome_extension_native/
│
├── extension/                       # Chrome MV3 扩展源码
│   ├── manifest.json                # 扩展清单配置（固定公钥/ID）
│   ├── background.js                # 后台 Service Worker（管理 Native 消息管道）
│   ├── content.js                   # 页面通信桥梁（双向转发 postMessage）
│   ├── page-sdk.js                  # 前端通用接入 SDK
│   ├── popup.html / popup.js        # 扩展状态查看面板
│   └── icons/                       # 扩展图标 (16, 48, 128)
│
├── native_host/                     # 本地 Native Host 核心
│   ├── NativeHost.cs                # C# 原生实现源码（零依赖，高性能）
│   ├── gwq_native_host.exe          # 预编译的原生二进制程序
│   ├── gwq_native_host.py           # Python 跨平台备用版本
│   ├── com.bank.gwq.native.json     # Chrome Native Host 清单配置
│   ├── build_host.bat               # Windows 自带 csc.exe 一键编译脚本
│   ├── register_host.bat            # 一键写入 Windows 注册表脚本
│   └── unregister_host.bat          # 一键注销脚本
│
└── demo/                            # 演示与测试页面
    ├── index.html                   # 全功能测试控制台
    ├── demo_integration.html        # 模拟业务问卷与 TrlClient 提交
    └── page-sdk.js                  # 配套 SDK
```

---

## 四、快速安装与部署（30秒完成）

### 第一步：注册本地 Native Messaging Host
进入 `native_host` 目录，**鼠标右键管理员运行** `register_host.bat`。
- 脚本会自动检测并生成清单文件 `com.bank.gwq.native.json`（自动填入当前绝对路径）。
- 自动写入 Windows 注册表项：`HKCU\Software\Google\Chrome\NativeMessagingHosts\com.bank.gwq.native`。
- （同时兼顾支持 Microsoft Edge 浏览器）。

### 第二步：在 Chrome 中加载扩展
1. 打开 Google Chrome，在地址栏输入：`chrome://extensions/`。
2. 打开右上角的 **【开发者模式】** 开关。
3. 点击左上角 **【加载已解压的扩展程序】**。
4. 选择当前工程中的 `chrome_extension_native/extension` 目录。
5. 扩展将自动加载，且扩展 ID 固定为：`gdcojmniogkodfpnodkfmndjolchefom`。

### 第三步：打开测试控制台验证
双击打开 `chrome_extension_native/demo/index.html`：
- 点击 **【一键检测全部状态】**，即可看到：
  - Chrome 扩展就绪
  - Native Messaging 管道打通
  - 自动读取 `configuration/websocket.ini` 真实监听端口
  - 检测本地 `SCCBAwsSvc` 进程状态

---

## 五、业务系统接入指南 (仅需 3 行代码)

在您的业务网页（如 React/Vue/传统 HTML）中引入 `page-sdk.js`：

```html
<script src="page-sdk.js"></script>
```

### 1. 自动查询真实端口
```javascript
// 自动探查扩展与本地服务真实端口
const info = await GwNativeClient.getPortInfo();
console.log("柜外清真实端口:", info.port);
console.log("WebSocket 地址:", info.wsUrl);
console.log("本地服务状态:", info.processRunning ? "运行中" : "未启动");
```

### 2. 自动连接 WebSocket（自愈与自动拉起）
```javascript
const ws = await GwNativeClient.connectWebSocket({
  autoStartService: true, // 若服务没启动，自动静默拉起
  onOpen: () => console.log("柜外清连接就绪！"),
  onMessage: (event) => console.log("收到设备返回:", event.data)
});
```

### 3. 彻底不开放端口：纯 Native 传递业务数据
```javascript
// 无需任何本地 Web 端口监听，直接由操作系统 Stdio 发给底层程序
const result = await GwNativeClient.callNative("submitOrder", {
  orderId: "20261126001",
  amount: 5000
});
```

### 4. 兼容老项目 `TrlClient.submit`
```javascript
// 自动注入 TrlClient polyfill，老页面一字不改直接可用
GwNativeClient.setupTrlClientPolyfill((dataJson) => {
  console.log("捕获到表单提交数据:", dataJson);
});
```

---

## 六、企业静默分发与组策略批量部署 (Enterprise)

在面向银行/企事业单位时，可将扩展与 Host 打包入现有客户端安装包（如 `install.bat`）：

1. **自动注册 Host**：在现有安装脚本 `install.bat` 结尾追加一行：
   ```bat
   call "%~dp0chrome_extension_native\native_host\register_host.bat"
   ```
2. **Chrome 扩展企业强制安装 (GPO 策略)**：
   企业可在域控或注册表中配置 Chrome 组策略：
   ```reg
   [HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist]
   "1"="gdcojmniogkodfpnodkfmndjolchefom;https://clients2.google.com/service/update2/crx"
   ```
   即可实现终端员工电脑**全自动安装扩展、用户无感、无需手动点击**。
