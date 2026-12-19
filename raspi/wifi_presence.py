"""部室の Wi-Fi に接続している端末の MAC アドレスを Jyogi Rooms に送信する

部室の Raspberry Pi で cron から毎分実行する（設置方法は docs/operations.md）。
Raspberry Pi が部員の端末と同じネットワークにある必要がある。Python の標準機能だけで動く。

環境変数（学生証リーダーの .env と同じもの）:
  API_URL  https://rooms.jyogi.net/api/rooms/<部室ID>/touch
  API_KEY  学生証リーダーの API キー

  python3 wifi_presence.py            送信する
  python3 wifi_presence.py --dry-run  送信せず、見つかった端末の数だけを表示する
"""

import ipaddress
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request

# これより広いネットワーク（大学全体など）は調べない
MAX_ADDRESSES = 512
# 古い近隣情報の再確認（約8秒）が終わるまで待つ
SETTLE_SECONDS = 9


def ip_json(*args):
    result = subprocess.run(
        ["ip", "-j", "-4", *args], check=True, capture_output=True, text=True
    )
    return json.loads(result.stdout or "[]")


def local_network():
    """インターネットに出る側のインターフェースと、そのネットワーク"""
    routes = ip_json("route", "show", "default")
    if not routes:
        sys.exit("ネットワークに接続されていません")
    device = routes[0]["dev"]
    for interface in ip_json("addr", "show", "dev", device):
        for address in interface.get("addr_info", []):
            if address.get("scope") == "global":
                network = ipaddress.ip_network(
                    f"{address['local']}/{address['prefixlen']}", strict=False
                )
                return device, network
    sys.exit("IPv4 アドレスがありません")


def find_mac_addresses():
    device, network = local_network()
    if network.num_addresses > MAX_ADDRESSES:
        sys.exit(f"ネットワークが広すぎるため調べません: {network}")

    # 各アドレスに空のデータを送ると、OS が ARP で端末の有無を確認する
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        for host in network.hosts():
            try:
                sock.sendto(b"", (str(host), 9))
            except OSError:
                pass  # 応答のない端末
    time.sleep(SETTLE_SECONDS)

    return sorted(
        {
            neighbor["lladdr"]
            for neighbor in ip_json("neigh", "show", "dev", device)
            # 今回応答があった端末だけを使う（以前の情報が残っているだけの端末は除く）
            if "lladdr" in neighbor and "REACHABLE" in neighbor.get("state", [])
        }
    )


def report(mac_addresses):
    url = os.environ["API_URL"].strip().removesuffix("/touch") + "/devices"
    request = urllib.request.Request(
        url,
        data=json.dumps({"mac_addresses": mac_addresses}).encode(),
        headers={
            "Content-Type": "application/json",
            "X-Api-Key": os.environ["API_KEY"].strip(),
            "User-Agent": "jyogi-wifi-presence",
        },
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        response.read()


if __name__ == "__main__":
    found = find_mac_addresses()
    if "--dry-run" in sys.argv:
        print(f"{len(found)} 台の端末が見つかりました（送信していません）")
    else:
        report(found)
