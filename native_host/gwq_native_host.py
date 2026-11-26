#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Python 版 Chrome Native Messaging Host (用于跨平台测试或免编译调试)
"""
import sys
import struct
import json
import os
import subprocess
import socket

def read_message():
    raw_length = sys.stdin.buffer.read(4)
    if not raw_length or len(raw_length) < 4:
        return None
    message_length = struct.unpack('@I', raw_length)[0]
    raw_data = sys.stdin.buffer.read(message_length)
    if not raw_data:
        return None
    return json.loads(raw_data.decode('utf-8'))

def send_message(message_dict):
    encoded = json.dumps(message_dict).encode('utf-8')
    sys.stdout.buffer.write(struct.pack('@I', len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()

def find_config_file():
    candidates = [
        os.path.join(os.path.dirname(__file__), '..', '..', 'configuration', 'websocket.ini'),
        os.path.join(os.path.dirname(__file__), '..', 'configuration', 'websocket.ini'),
        os.path.join(os.path.dirname(__file__), 'configuration', 'websocket.ini'),
        r'G:\柜外清脚本\柜外清脚本7hhf\configuration\websocket.ini'
    ]
    for p in candidates:
        if os.path.isfile(p):
            return os.path.abspath(p)
    return None

def check_port(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.3)
        return s.connect_ex(('127.0.0.1', port)) == 0

def get_status():
    port = 12346
    server_type = 4
    cfg_file = find_config_file()
    version = ""
    if cfg_file and os.path.exists(cfg_file):
        try:
            with open(cfg_file, 'r', encoding='utf-8', errors='ignore') as f:
                for line in f:
                    line = line.strip()
                    if line.startswith('drv_port_no='):
                        port = int(line.split('=', 1)[1].strip())
                    elif line.startswith('drv_server_type='):
                        server_type = int(line.split('=', 1)[1].strip())
                    elif line.startswith('version='):
                        version = line.split('=', 1)[1].strip()
        except Exception:
            pass

    is_listening = check_port(port)
    return {
        "port": port,
        "protocol": "wss",
        "host": "127.0.0.1",
        "wsUrl": f"wss://127.0.0.1:{port}",
        "serverType": server_type,
        "version": version,
        "portListening": is_listening,
        "configFile": cfg_file or ""
    }

def main():
    while True:
        try:
            msg = read_message()
            if msg is None:
                break
            
            action = msg.get("action", "")
            req_id = msg.get("reqId", "")

            resp = {
                "success": True,
                "action": action,
                "reqId": req_id
            }

            if action == "ping":
                resp["message"] = "pong"
                resp["status"] = "ok"
            elif action in ("getPort", "getStatus"):
                resp.update(get_status())
            elif action == "startService":
                try:
                    subprocess.run(["net", "start", "SCCBA service"], capture_output=True, timeout=5)
                    resp["serviceStarted"] = True
                    resp["message"] = "启动服务命令已发送"
                except Exception as e:
                    resp["serviceStarted"] = False
                    resp["error"] = str(e)
            else:
                resp["success"] = False
                resp["error"] = f"Unknown action: {action}"

            send_message(resp)
        except Exception as e:
            try:
                send_message({"success": False, "error": str(e)})
            except Exception:
                pass
            break

if __name__ == '__main__':
    main()
