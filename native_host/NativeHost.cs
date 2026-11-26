using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Diagnostics;
using System.Net.Sockets;

namespace GwqNativeHost
{
    class Program
    {
        // 扩展 Host 标识
        const string HOST_NAME = "com.bank.gwq.native";

        static void Main(string[] args)
        {
            // 标准输入输出重定向，以二进制流处理 Chrome Native Messaging 消息
            try
            {
                using (Stream stdin = Console.OpenStandardInput())
                using (Stream stdout = Console.OpenStandardOutput())
                {
                    while (true)
                    {
                        string message = ReadMessage(stdin);
                        if (message == null)
                        {
                            // 输入流结束（Chrome 已关闭连接）
                            break;
                        }

                        string responseJson = ProcessMessage(message);
                        WriteMessage(stdout, responseJson);
                    }
                }
            }
            catch (Exception ex)
            {
                // 静默退出或记录日志
                Log("Fatal error: " + ex.ToString());
            }
        }

        /// <summary>
        /// 从 stdin 读取 Chrome 格式消息：[4字节长度，小端序] + [UTF-8 JSON字符串]
        /// </summary>
        static string ReadMessage(Stream stream)
        {
            byte[] lengthBytes = new byte[4];
            int bytesRead = 0;
            while (bytesRead < 4)
            {
                int read = stream.Read(lengthBytes, bytesRead, 4 - bytesRead);
                if (read <= 0) return null; // EOF
                bytesRead += read;
            }

            int length = BitConverter.ToInt32(lengthBytes, 0);
            if (length <= 0 || length > 10 * 1024 * 1024) // 限制最大 10MB
            {
                return null;
            }

            byte[] buffer = new byte[length];
            bytesRead = 0;
            while (bytesRead < length)
            {
                int read = stream.Read(buffer, bytesRead, length - bytesRead);
                if (read <= 0) return null;
                bytesRead += read;
            }

            return Encoding.UTF8.GetString(buffer);
        }

        /// <summary>
        /// 向 stdout 写入 Chrome 格式消息：[4字节长度，小端序] + [UTF-8 JSON字符串]
        /// </summary>
        static void WriteMessage(Stream stream, string json)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            byte[] lengthBytes = BitConverter.GetBytes(bytes.Length);
            stream.Write(lengthBytes, 0, 4);
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush();
        }

        /// <summary>
        /// 核心业务消息处理路由
        /// </summary>
        static string ProcessMessage(string rawJson)
        {
            try
            {
                string action = GetJsonStringValue(rawJson, "action");
                string reqId = GetJsonStringValue(rawJson, "reqId");

                string payloadResult = "";

                switch (action)
                {
                    case "ping":
                        payloadResult = "\"message\":\"pong\",\"status\":\"ok\"";
                        break;

                    case "getPort":
                    case "getStatus":
                        payloadResult = GetPortAndStatusJson();
                        break;

                    case "startService":
                        payloadResult = StartLocalService();
                        break;

                    case "stopService":
                        payloadResult = StopLocalService();
                        break;

                    case "readConfig":
                        string key = GetJsonStringValue(rawJson, "key");
                        payloadResult = ReadConfigKey(key);
                        break;

                    default:
                        payloadResult = "\"error\":\"Unknown action: " + EscapeJson(action) + "\"";
                        break;
                }

                // 拼装响应
                StringBuilder sb = new StringBuilder();
                sb.Append("{");
                sb.Append("\"success\":true,");
                if (!string.IsNullOrEmpty(reqId))
                {
                    sb.Append("\"reqId\":\"").Append(EscapeJson(reqId)).Append("\",");
                }
                sb.Append("\"action\":\"").Append(EscapeJson(action)).Append("\",");
                sb.Append("\"timestamp\":").Append(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Append(",");
                sb.Append(payloadResult);
                sb.Append("}");

                return sb.ToString();
            }
            catch (Exception ex)
            {
                return "{\"success\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
            }
        }

        /// <summary>
        /// 获取柜外清服务端口和运行状态
        /// </summary>
        static string GetPortAndStatusJson()
        {
            int port = 12346; // 默认端口
            int serverType = 4;
            string version = "";

            // 1. 查找配置文件
            string configPath = FindConfigFile();
            if (!string.IsNullOrEmpty(configPath) && File.Exists(configPath))
            {
                string[] lines = File.ReadAllLines(configPath);
                foreach (string line in lines)
                {
                    string trimmed = line.Trim();
                    if (trimmed.StartsWith("drv_port_no="))
                    {
                        int p;
                        if (int.TryParse(trimmed.Substring("drv_port_no=".Length).Trim(), out p))
                        {
                            port = p;
                        }
                    }
                    else if (trimmed.StartsWith("drv_server_type="))
                    {
                        int st;
                        if (int.TryParse(trimmed.Substring("drv_server_type=".Length).Trim(), out st))
                        {
                            serverType = st;
                        }
                    }
                    else if (trimmed.StartsWith("version="))
                    {
                        version = trimmed.Substring("version=".Length).Trim();
                    }
                }
            }

            // 2. 检测进程是否存在
            bool isProcessRunning = IsProcessRunning("SCCBAwsSvc");

            // 3. 检测端口是否在监听
            bool isPortListening = CheckPortListening(port);

            StringBuilder sb = new StringBuilder();
            sb.Append("\"port\":").Append(port).Append(",");
            sb.Append("\"protocol\":\"wss\",");
            sb.Append("\"host\":\"127.0.0.1\",");
            sb.Append("\"wsUrl\":\"wss://127.0.0.1:").Append(port).Append("\",");
            sb.Append("\"serverType\":").Append(serverType).Append(",");
            sb.Append("\"version\":\"").Append(EscapeJson(version)).Append("\",");
            sb.Append("\"processRunning\":").Append(isProcessRunning ? "true" : "false").Append(",");
            sb.Append("\"portListening\":").Append(isPortListening ? "true" : "false").Append(",");
            sb.Append("\"configFile\":\"").Append(EscapeJson(configPath ?? "")).Append("\"");

            return sb.ToString();
        }

        /// <summary>
        /// 启动本地柜外清服务
        /// </summary>
        static string StartLocalService()
        {
            try
            {
                // 先尝试通过 net start 启动服务
                ProcessStartInfo psi = new ProcessStartInfo("net", "start \"SCCBA service\"")
                {
                    CreateNoWindow = true,
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true
                };
                using (Process proc = Process.Start(psi))
                {
                    proc.WaitForExit(3000);
                }

                // 检查服务是否已拉起
                bool running = IsProcessRunning("SCCBAwsSvc");
                if (!running)
                {
                    // 若服务方式未拉起，尝试直接启动可执行文件
                    string exePath = FindServiceExe();
                    if (!string.IsNullOrEmpty(exePath) && File.Exists(exePath))
                    {
                        ProcessStartInfo exePsi = new ProcessStartInfo(exePath)
                        {
                            WorkingDirectory = Path.GetDirectoryName(exePath),
                            CreateNoWindow = true,
                            UseShellExecute = true
                        };
                        Process.Start(exePsi);
                    }
                }

                return "\"serviceStarted\":true,\"message\":\"服务启动命令已发送\"";
            }
            catch (Exception ex)
            {
                return "\"serviceStarted\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"";
            }
        }

        /// <summary>
        /// 停止本地服务
        /// </summary>
        static string StopLocalService()
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("net", "stop \"SCCBA service\"")
                {
                    CreateNoWindow = true,
                    UseShellExecute = false
                };
                using (Process proc = Process.Start(psi))
                {
                    proc.WaitForExit(3000);
                }
                return "\"serviceStopped\":true";
            }
            catch (Exception ex)
            {
                return "\"serviceStopped\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"";
            }
        }

        static string ReadConfigKey(string key)
        {
            string configPath = FindConfigFile();
            if (string.IsNullOrEmpty(configPath) || !File.Exists(configPath))
            {
                return "\"value\":null,\"found\":false";
            }
            string[] lines = File.ReadAllLines(configPath);
            foreach (string line in lines)
            {
                string trimmed = line.Trim();
                if (trimmed.StartsWith(key + "="))
                {
                    string val = trimmed.Substring((key + "=").Length).Trim();
                    return "\"value\":\"" + EscapeJson(val) + "\",\"found\":true";
                }
            }
            return "\"value\":null,\"found\":false";
        }

        static bool IsProcessRunning(string procName)
        {
            Process[] procs = Process.GetProcessesByName(procName);
            return procs != null && procs.Length > 0;
        }

        static bool CheckPortListening(int port)
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    var result = client.BeginConnect("127.0.0.1", port, null, null);
                    bool success = result.AsyncWaitHandle.WaitOne(300);
                    if (success)
                    {
                        client.EndConnect(result);
                        return true;
                    }
                    return false;
                }
            }
            catch
            {
                return false;
            }
        }

        static string FindConfigFile()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates = new string[]
            {
                Path.Combine(baseDir, "configuration", "websocket.ini"),
                Path.Combine(baseDir, "..", "configuration", "websocket.ini"),
                Path.Combine(baseDir, "..", "..", "configuration", "websocket.ini"),
                @"G:\柜外清脚本\柜外清脚本7hhf\configuration\websocket.ini"
            };

            foreach (string p in candidates)
            {
                try
                {
                    string full = Path.GetFullPath(p);
                    if (File.Exists(full)) return full;
                }
                catch { }
            }
            return null;
        }

        static string FindServiceExe()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates = new string[]
            {
                Path.Combine(baseDir, "SCCBAwsSvc.exe"),
                Path.Combine(baseDir, "..", "SCCBAwsSvc.exe"),
                Path.Combine(baseDir, "..", "..", "SCCBAwsSvc.exe"),
                @"G:\柜外清脚本\柜外清脚本7hhf\SCCBAwsSvc.exe"
            };

            foreach (string p in candidates)
            {
                try
                {
                    string full = Path.GetFullPath(p);
                    if (File.Exists(full)) return full;
                }
                catch { }
            }
            return null;
        }

        static string GetJsonStringValue(string json, string key)
        {
            Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"([^\"]*)\"");
            if (m.Success)
            {
                return m.Groups[1].Value;
            }
            return "";
        }

        static string EscapeJson(string s)
        {
            if (s == null) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n").Replace("\t", "\\t");
        }

        static void Log(string msg)
        {
            try
            {
                string logFile = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "gwq_native_host.log");
                File.AppendAllText(logFile, string.Format("[{0:yyyy-MM-dd HH:mm:ss}] {1}\r\n", DateTime.Now, msg));
            }
            catch { }
        }
    }
}
