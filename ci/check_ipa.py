#!/usr/bin/env python3
"""MINI GT Collection Pro - IPA の中身を検査する。

GitHub Actions で作った署名なし IPA が、Sideloadly で読み込める形
（Payload/<名前>.app を zip にしたもの、iPhone 実機用 arm64）になっているかを確かめる。

使い方:
  python3 ci/check_ipa.py <IPAファイル> --bundle-id <バンドルID> --min-os 17.0 [--report 結果.txt]

確かめること（どれか1つでも満たさなければ失敗、終了コード 1）:
  1. zip として読める
  2. 一番上が Payload/ だけで、その中に .app がちょうど1つ
  3. Info.plist が読める（XML / バイナリどちらも）
  4. CFBundleIdentifier が期待どおり
  5. CFBundleExecutable のファイルがあり、arm64 の Mach-O（iPhone 実機用）
  6. 実機用である（CFBundleSupportedPlatforms に iPhoneOS、シミュレーター用ではない）
  7. MinimumOSVersion が期待どおり
  8. バージョン番号が展開されている（$(MARKETING_VERSION) のまま残っていない）
  9. テスト用のバンドル（.xctest）が混ざっていない
 10. 同梱するはずのファイル（catalog_template.csv）が入っている

署名の有無は「情報」として記録するだけで、失敗にはしない
（このワークフローは署名なしで作り、署名は Windows の Sideloadly が行う）。

Python 標準ライブラリだけを使う（macOS / Linux / Windows で同じように動く）。
"""
import argparse
import plistlib
import struct
import sys
import zipfile

CPU_TYPE_ARM64 = 0x0100000C
CPU_TYPE_X86_64 = 0x01000007
MH_MAGIC_64 = 0xFEEDFACF          # リトルエンディアンで読んだ値
FAT_MAGIC = 0xCAFEBABE            # ビッグエンディアンで読んだ値
FAT_MAGIC_64 = 0xCAFEBABF
REQUIRED_RESOURCES = ["catalog_template.csv"]


def macho_archs(data: bytes):
    """Mach-O の先頭から CPU の種類を読む。読めなければ None。"""
    if len(data) < 8:
        return None
    (magic_le,) = struct.unpack_from("<I", data, 0)
    if magic_le == MH_MAGIC_64:
        (cpu,) = struct.unpack_from("<i", data, 4)
        return [cpu & 0xFFFFFFFF]
    (magic_be,) = struct.unpack_from(">I", data, 0)
    if magic_be in (FAT_MAGIC, FAT_MAGIC_64):
        (count,) = struct.unpack_from(">I", data, 4)
        size = 20 if magic_be == FAT_MAGIC else 32
        archs = []
        for i in range(min(count, 16)):
            off = 8 + i * size
            if off + 4 > len(data):
                return None
            (cpu,) = struct.unpack_from(">i", data, off)
            archs.append(cpu & 0xFFFFFFFF)
        return archs
    return None


def arch_name(cpu):
    return {CPU_TYPE_ARM64: "arm64", CPU_TYPE_X86_64: "x86_64"}.get(cpu, hex(cpu))


def check(ipa_path, bundle_id, min_os):
    ok, ng, info = [], [], []

    try:
        zf = zipfile.ZipFile(ipa_path)
    except (zipfile.BadZipFile, OSError) as e:
        return ok, [f"zip として読めません：{e}"], info

    with zf:
        names = zf.namelist()
        bad_zip_member = zf.testzip()
        if bad_zip_member:
            ng.append(f"zip 内のファイルが壊れています：{bad_zip_member}")
        else:
            ok.append(f"zip として読める（{len(names)} 項目）")

        tops = sorted({n.split("/", 1)[0] for n in names if n})
        apps = sorted({n.split("/")[1] for n in names
                       if n.startswith("Payload/") and len(n.split("/")) > 2
                       and n.split("/")[1].endswith(".app")})
        if tops != ["Payload"]:
            ng.append(f"一番上は Payload/ だけのはずが {tops}")
        elif len(apps) != 1:
            ng.append(f"Payload/ の中の .app は1つのはずが {apps}")
        else:
            ok.append(f"構成：Payload/{apps[0]}/")
        if not apps:
            return ok, ng, info
        app = f"Payload/{apps[0]}/"

        try:
            plist = plistlib.loads(zf.read(app + "Info.plist"))
        except KeyError:
            ng.append("Info.plist がありません")
            return ok, ng, info
        except Exception as e:  # plistlib は形式違いで色々な例外を出す
            ng.append(f"Info.plist が読めません：{e}")
            return ok, ng, info
        ok.append("Info.plist が読める")

        got_id = plist.get("CFBundleIdentifier")
        if got_id == bundle_id:
            ok.append(f"バンドルID：{got_id}")
        else:
            ng.append(f"バンドルIDが {got_id!r}（期待値 {bundle_id!r}）")

        exe = plist.get("CFBundleExecutable")
        if not exe:
            ng.append("CFBundleExecutable がありません")
        else:
            try:
                head = zf.read(app + exe)[:4096]
            except KeyError:
                head = None
                ng.append(f"実行ファイル {exe} が入っていません")
            if head is not None:
                archs = macho_archs(head)
                if archs is None:
                    ng.append(f"実行ファイル {exe} が Mach-O として読めません")
                elif CPU_TYPE_ARM64 in archs:
                    ok.append(f"実行ファイル：{exe}（{', '.join(arch_name(a) for a in archs)}）")
                else:
                    ng.append(f"実行ファイルが arm64 ではありません（{', '.join(arch_name(a) for a in archs)}）")

        platforms = plist.get("CFBundleSupportedPlatforms") or []
        if "iPhoneSimulator" in platforms or plist.get("DTPlatformName") == "iphonesimulator":
            ng.append(f"シミュレーター用のビルドです（{platforms}）。実機には入りません")
        elif "iPhoneOS" in platforms:
            ok.append("iPhone 実機用（CFBundleSupportedPlatforms = iPhoneOS）")
        else:
            ng.append(f"対象機種が読み取れません（CFBundleSupportedPlatforms = {platforms}）")

        got_min = plist.get("MinimumOSVersion")
        if got_min == min_os:
            ok.append(f"対応 iOS：{got_min} 以降")
        else:
            ng.append(f"MinimumOSVersion が {got_min!r}（期待値 {min_os!r}）")

        short = str(plist.get("CFBundleShortVersionString", ""))
        build = str(plist.get("CFBundleVersion", ""))
        if not short or not build or "$(" in short or "$(" in build:
            ng.append(f"バージョン番号が展開されていません（{short!r} / {build!r}）")
        else:
            ok.append(f"バージョン：{short}（ビルド {build}）")

        xctests = sorted({n for n in names if ".xctest/" in n or n.endswith(".xctest")})
        if xctests:
            ng.append(f"テスト用のバンドルが混ざっています：{xctests[0]}")
        else:
            ok.append("テスト用のバンドルは入っていない")

        for res in REQUIRED_RESOURCES:
            if app + res in names:
                ok.append(f"同梱ファイル：{res}")
            else:
                ng.append(f"同梱するはずの {res} が入っていません")

        frameworks = sorted({n[len(app + "Frameworks/"):].split("/")[0]
                             for n in names if n.startswith(app + "Frameworks/")} - {""})
        info.append("埋め込みフレームワーク：" + (", ".join(frameworks) if frameworks else "なし"))

        signed = (app + "_CodeSignature/CodeResources") in names
        profile = (app + "embedded.mobileprovision") in names
        info.append("署名：" + ("あり" if signed else "なし（Sideloadly が署名する前提）"))
        info.append("プロビジョニングプロファイル：" + ("あり" if profile else "なし"))
        info.append(f"表示名：{plist.get('CFBundleDisplayName', '（なし）')}")

    return ok, ng, info


def main(argv=None):
    p = argparse.ArgumentParser(description="IPA の中身を検査する")
    p.add_argument("ipa")
    p.add_argument("--bundle-id", required=True)
    p.add_argument("--min-os", required=True)
    p.add_argument("--report")
    a = p.parse_args(argv)

    ok, ng, info = check(a.ipa, a.bundle_id, a.min_os)
    lines = [f"IPA 検査：{a.ipa}", "判定：" + ("合格" if not ng else "不合格"), ""]
    lines += ["[OK]   " + s for s in ok]
    lines += ["[NG]   " + s for s in ng]
    lines += ["[情報] " + s for s in info]
    text = "\n".join(lines) + "\n"
    sys.stdout.write(text)
    if a.report:
        with open(a.report, "w", encoding="utf-8") as f:
            f.write(text)
    return 0 if not ng else 1


if __name__ == "__main__":
    sys.exit(main())
