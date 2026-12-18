#!/usr/bin/env python3
"""使える iPhone シミュレーターを1台選び、"UDID<TAB>名前<TAB>iOSバージョン" を出力する。

GitHub のランナーに入っている機種やバージョンは時期によって変わるため、
名前を決め打ちせず、`xcrun simctl list devices available --json` の結果から選ぶ。
iOS のバージョンが一番新しいものの中から、名前順で最初の iPhone を選ぶ。

使い方:
  python3 ci/select_simulator.py             # xcrun を実行して選ぶ（macOS）
  python3 ci/select_simulator.py 一覧.json    # 保存した JSON から選ぶ（確認用）
見つからなければ終了コード 1。
"""
import json
import re
import subprocess
import sys


def runtime_version(key):
    # 例: com.apple.CoreSimulator.SimRuntime.iOS-26-5 -> (26, 5)
    m = re.search(r"SimRuntime\.iOS-(\d+)-(\d+)(?:-(\d+))?$", key)
    if not m:
        return None
    return tuple(int(x) for x in m.groups() if x is not None)


def choose(data):
    candidates = []
    for key, devices in data.get("devices", {}).items():
        ver = runtime_version(key)
        if ver is None:
            continue
        for d in devices:
            if d.get("isAvailable", True) and str(d.get("name", "")).startswith("iPhone"):
                candidates.append((ver, d["name"], d["udid"]))
    if not candidates:
        return None
    best = max(c[0] for c in candidates)
    ver, name, udid = sorted(c for c in candidates if c[0] == best)[0]
    return udid, name, ".".join(str(x) for x in ver)


def main(argv):
    if len(argv) > 1:
        with open(argv[1], encoding="utf-8") as f:
            data = json.load(f)
    else:
        out = subprocess.run(["xcrun", "simctl", "list", "devices", "available", "--json"],
                             check=True, capture_output=True, text=True).stdout
        data = json.loads(out)
    picked = choose(data)
    if picked is None:
        sys.stderr.write("使える iPhone シミュレーターが見つかりません\n")
        return 1
    print("\t".join(picked))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
