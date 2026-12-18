import Foundation

// OS に依存する処理：ファイルとフォルダの操作（パスの書き方が OS で違う）のため、このフォルダに分けている。

/// データベースファイルのスナップショット（コピー）と世代管理。元のファイルには書き込まない。
/// パスの組み立ては appendingPathComponent だけを使い、Windows のパスでも同じように動くようにしている。
public enum FileSnapshot {
    /// 「yyyyMMdd'T'HHmmss_ラベル」のフォルダ名。UTC で付けるので、名前の順 = 作成順
    public static func folderName(now: Date, label: String) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(secondsFromGMT: 0)
        f.dateFormat = "yyyyMMdd'T'HHmmss"
        return "\(f.string(from: now))_\(label)"
    }

    /// store とその -wal / -shm を新しいフォルダにコピーする。途中で失敗したらそのフォルダを消して失敗を返す。
    @discardableResult
    public static func take(store: URL, into parent: URL, label: String, now: Date) throws -> URL {
        let fm = FileManager.default
        let dir = parent.appendingPathComponent(folderName(now: now, label: label), isDirectory: true)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let folder = store.deletingLastPathComponent()
        let base = store.lastPathComponent
        do {
            for suffix in ["", "-wal", "-shm"] {
                let src = folder.appendingPathComponent(base + suffix)
                if fm.fileExists(atPath: src.path) {
                    try fm.copyItem(at: src, to: dir.appendingPathComponent(base + suffix))
                }
            }
        } catch {
            try? fm.removeItem(at: dir)
            throw error
        }
        return dir
    }

    /// FileSnapshot が付けた名前（yyyyMMdd'T'HHmmss_ラベル）か
    public static func isSnapshotFolderName(_ name: String) -> Bool {
        let c = Array(name.unicodeScalars)
        guard c.count >= 17, c[8] == "T", c[15] == "_" else { return false }
        let digitIndexes = Array(0..<8) + Array(9..<15)
        return digitIndexes.allSatisfy { (48...57).contains(c[$0].value) }
    }

    /// スナップショットのフォルダを名前の新しい順に keep 件（最低1件）残し、それより古いものを消す。消した名前を返す。
    /// 対象は FileSnapshot が付けた名前のものだけ（ほかのファイルやフォルダには触らない）。
    /// フォルダかどうかの判定に resourceValues は使わない：Windows では 260 文字を超えるパスで読めず、
    /// 何も消えないまま成功したように見えたため（2026-12-19 の Windows テストで判明）。
    @discardableResult
    public static func rotate(_ parent: URL, keep: Int) throws -> [String] {
        let fm = FileManager.default
        let names = try fm.contentsOfDirectory(atPath: parent.path)
            .filter { isSnapshotFolderName($0) }
            .filter { name in
                // 同じ名前の「ファイル」だと確かに分かるものだけ除く（判定できない場合はフォルダとして扱う）
                var isDir: ObjCBool = false
                let exists = fm.fileExists(atPath: parent.appendingPathComponent(name).path, isDirectory: &isDir)
                return !(exists && !isDir.boolValue)
            }
            .sorted(by: >)
        var removed: [String] = []
        for name in names.dropFirst(max(keep, 1)) {
            try fm.removeItem(at: parent.appendingPathComponent(name, isDirectory: true))
            removed.append(name)
        }
        return removed
    }
}
