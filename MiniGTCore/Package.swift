// swift-tools-version:5.9
// MINI GT Collection Pro の共通ロジック。Foundation だけに依存し、iPhone アプリと Windows / macOS / Linux のテストで同じコードを使う。
import PackageDescription

let package = Package(
    name: "MiniGTCore",
    platforms: [
        // Apple 以外（Windows・Linux）ではこの指定は使われない
        .iOS(.v17),
        .macOS(.v14),
    ],
    products: [
        .library(name: "MiniGTCore", targets: ["MiniGTCore"]),
    ],
    targets: [
        .target(name: "MiniGTCore"),
        .testTarget(name: "MiniGTCoreTests", dependencies: ["MiniGTCore"]),
    ]
)
