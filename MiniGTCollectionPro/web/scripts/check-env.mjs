// 起動前の確認（start.bat / build.bat / test.bat から呼ばれる）。Node.js のバージョンを確かめ、日本語で案内する。
const [major, minor] = process.versions.node.split(".").map(Number);
const ok = major > 22 || (major === 22 && minor >= 12);
if (!ok) {
  console.error(`Node.js ${process.versions.node} では動きません。22.12 以上（おすすめは 24 LTS）が必要です。`);
  console.error("Windows では PowerShell で次を実行すると、公式の Node.js（LTS）が入ります：");
  console.error("  winget install --id OpenJS.NodeJS.LTS -e --source winget");
  console.error("入れたあと、新しいコマンドプロンプトを開いてからもう一度実行してください。");
  process.exit(2);
}
console.log(`Node.js ${process.versions.node}：OK`);
