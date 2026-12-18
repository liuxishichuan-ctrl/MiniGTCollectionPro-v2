#!/usr/bin/env python3
"""ci/check_ipa.py の自己テスト。

本物の IPA は macOS のビルドでしか作れないため、ここでは同じ形の小さな IPA を作って、
正しいものは合格、壊れたものは不合格になることを確かめる。
実行：python3 ci/test_check_ipa.py
"""
import io
import os
import plistlib
import struct
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_ipa  # noqa: E402

BUNDLE = "com.example.minigt.collectionpro"
APP = "Payload/MiniGTCollectionPro.app/"


def macho(cpu=check_ipa.CPU_TYPE_ARM64):
    return struct.pack("<Ii", check_ipa.MH_MAGIC_64, cpu) + b"\0" * 24


def fat(*cpus):
    head = struct.pack(">II", check_ipa.FAT_MAGIC, len(cpus))
    for c in cpus:
        head += struct.pack(">iiIII", c, 0, 0, 0, 0)
    return head


def info(**over):
    d = {
        "CFBundleIdentifier": BUNDLE,
        "CFBundleExecutable": "MiniGTCollectionPro",
        "CFBundleSupportedPlatforms": ["iPhoneOS"],
        "DTPlatformName": "iphoneos",
        "MinimumOSVersion": "17.0",
        "CFBundleShortVersionString": "0.1.0",
        "CFBundleVersion": "1",
        "CFBundleDisplayName": "MINI GT Pro",
    }
    d.update(over)
    return {k: v for k, v in d.items() if v is not None}


def make_ipa(path, files):
    with zipfile.ZipFile(path, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)


def good_files(plist=None, binary_plist=True):
    fmt = plistlib.FMT_BINARY if binary_plist else plistlib.FMT_XML
    return {
        APP + "Info.plist": plistlib.dumps(plist or info(), fmt=fmt),
        APP + "MiniGTCollectionPro": macho(),
        APP + "catalog_template.csv": "productNumber,name\n",
    }


class CheckIPATests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.ipa = os.path.join(self.dir.name, "テスト アプリ.ipa")  # 日本語と空白を含むパス

    def tearDown(self):
        self.dir.cleanup()

    def run_check(self, files):
        make_ipa(self.ipa, files)
        return check_ipa.check(self.ipa, BUNDLE, "17.0")

    def test_good_ipa_passes_with_binary_plist(self):
        ok, ng, info_ = self.run_check(good_files())
        self.assertEqual(ng, [])
        self.assertTrue(any("署名：なし" in s for s in info_))

    def test_good_ipa_passes_with_xml_plist(self):
        ok, ng, _ = self.run_check(good_files(binary_plist=False))
        self.assertEqual(ng, [])

    def test_fat_binary_with_arm64_passes(self):
        files = good_files()
        files[APP + "MiniGTCollectionPro"] = fat(check_ipa.CPU_TYPE_X86_64, check_ipa.CPU_TYPE_ARM64)
        self.assertEqual(self.run_check(files)[1], [])

    def test_x86_binary_fails(self):
        files = good_files()
        files[APP + "MiniGTCollectionPro"] = macho(check_ipa.CPU_TYPE_X86_64)
        self.assertTrue(any("arm64 ではありません" in s for s in self.run_check(files)[1]))

    def test_simulator_build_fails(self):
        files = good_files(info(CFBundleSupportedPlatforms=["iPhoneSimulator"], DTPlatformName="iphonesimulator"))
        self.assertTrue(any("シミュレーター用" in s for s in self.run_check(files)[1]))

    def test_wrong_bundle_id_fails(self):
        files = good_files(info(CFBundleIdentifier="com.other.app"))
        self.assertTrue(any("バンドルID" in s for s in self.run_check(files)[1]))

    def test_wrong_min_os_fails(self):
        files = good_files(info(MinimumOSVersion="18.0"))
        self.assertTrue(any("MinimumOSVersion" in s for s in self.run_check(files)[1]))

    def test_unexpanded_version_fails(self):
        files = good_files(info(CFBundleShortVersionString="$(MARKETING_VERSION)"))
        self.assertTrue(any("展開されていません" in s for s in self.run_check(files)[1]))

    def test_missing_executable_fails(self):
        files = good_files()
        del files[APP + "MiniGTCollectionPro"]
        self.assertTrue(any("入っていません" in s for s in self.run_check(files)[1]))

    def test_non_macho_executable_fails(self):
        files = good_files()
        files[APP + "MiniGTCollectionPro"] = b"#!/bin/sh\necho hi\n"
        self.assertTrue(any("Mach-O" in s for s in self.run_check(files)[1]))

    def test_extra_top_level_folder_fails(self):
        files = good_files()
        files["Symbols/x"] = b""
        self.assertTrue(any("Payload/ だけ" in s for s in self.run_check(files)[1]))

    def test_app_not_inside_payload_fails(self):
        files = {k.replace("Payload/", ""): v for k, v in good_files().items()}
        ng = self.run_check(files)[1]
        self.assertTrue(ng)

    def test_two_apps_fail(self):
        files = good_files()
        files["Payload/Other.app/Info.plist"] = plistlib.dumps(info())
        self.assertTrue(any(".app は1つ" in s for s in self.run_check(files)[1]))

    def test_xctest_inside_fails(self):
        files = good_files()
        files[APP + "PlugIns/MiniGTCollectionProTests.xctest/Info.plist"] = b""
        self.assertTrue(any("テスト用" in s for s in self.run_check(files)[1]))

    def test_missing_resource_fails(self):
        files = good_files()
        del files[APP + "catalog_template.csv"]
        self.assertTrue(any("catalog_template.csv" in s for s in self.run_check(files)[1]))

    def test_not_a_zip_fails(self):
        with open(self.ipa, "wb") as f:
            f.write(b"not a zip")
        ok, ng, _ = check_ipa.check(self.ipa, BUNDLE, "17.0")
        self.assertTrue(any("zip として読めません" in s for s in ng))

    def test_signed_ipa_is_reported_not_failed(self):
        files = good_files()
        files[APP + "_CodeSignature/CodeResources"] = b""
        ok, ng, info_ = self.run_check(files)
        self.assertEqual(ng, [])
        self.assertTrue(any("署名：あり" in s for s in info_))

    def test_main_exit_codes_and_report(self):
        make_ipa(self.ipa, good_files())
        report = os.path.join(self.dir.name, "report.txt")
        self.assertEqual(check_ipa.main([self.ipa, "--bundle-id", BUNDLE, "--min-os", "17.0", "--report", report]), 0)
        with open(report, encoding="utf-8") as f:
            self.assertIn("判定：合格", f.read())
        self.assertEqual(check_ipa.main([self.ipa, "--bundle-id", "x", "--min-os", "17.0"]), 1)


if __name__ == "__main__":
    # 結果の出力を標準出力にそろえる（ログで読みやすくするため）
    stream = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8") if hasattr(sys.stdout, "buffer") else sys.stdout
    result = unittest.TextTestRunner(stream=stream, verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(CheckIPATests))
    sys.exit(0 if result.wasSuccessful() else 1)
