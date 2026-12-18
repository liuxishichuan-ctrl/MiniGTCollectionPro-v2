// SETTINGS：iPhone 版 SettingsView（所有率の設定・件数・バックアップ・CSV・店舗連携の予定）に、
// 復元前の確認画面、世代バックアップ、整合性の確認、保存領域の状態、ホーム画面への追加方法を加えたもの。
import { useEffect, useRef, useState } from "react";
import { BackupError, CatalogCSV, describeDecodeFailure, TextDecoding, type ParseResult } from "../core";
import { SCHEMA_VERSION } from "../data/db";
import {
  BackupService, checkIntegrity, CSVRepository, type IntegrityIssue, type RestorePreview, Settings, SNAPSHOT_KEEP, type SnapshotInfo, SnapshotService,
} from "../data/repository";
import { Banner, Eyebrow, Panel, Switch, useOnline } from "../ui/components";
import { readFileBytes, saveFile, stampedName } from "../ui/files";
import { Format } from "../ui/format";
import * as I from "../ui/icons";
import { useLibrary } from "../ui/library";
import { Sheet } from "../ui/sheet";
import { errorMessage, useToast } from "../ui/toast";
import { TopBar } from "./Shell";

type CSVPreview = { fileName: string; text: string; encoding: string; parsed: ParseResult; duplicates: string[] };

export function SettingsPage() {
  const { lib, catalogMarkedComplete } = useLibrary();
  const toast = useToast();
  const online = useOnline();
  const backupInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const [restorePreview, setRestorePreview] = useState<{ fileName: string; text: string; preview: RestorePreview } | null>(null);
  const [csvPreview, setCSVPreview] = useState<CSVPreview | null>(null);
  const [result, setResult] = useState<{ title: string; body: string } | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotInfo[]>([]);
  const [issues, setIssues] = useState<IntegrityIssue[] | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshSnapshots = () => SnapshotService.list().then(setSnapshots).catch(() => setSnapshots([]));
  useEffect(() => {
    void refreshSnapshots();
    navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
    navigator.storage?.estimate?.().then((e) => setUsage({ usage: e.usage ?? 0, quota: e.quota ?? 0 })).catch(() => undefined);
  }, [lib]);

  const exportFile = async (make: () => Promise<string> | string, name: string, ext: "json" | "csv") => {
    try {
      const content = await make();
      const r = await saveFile(content, stampedName(name, ext), ext === "json" ? "application/json" : "text/csv", { bom: ext === "csv" });
      if (r !== "cancelled") toast.show(`${stampedName(name, ext)} を書き出しました`);
    } catch (e) {
      toast.error(`書き出しに失敗しました：${errorMessage(e)}`);
    }
  };

  const onBackupChosen = async (file: File) => {
    try {
      const bytes = await readFileBytes(file);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      setRestorePreview({ fileName: file.name, text, preview: await BackupService.preview(text) });
    } catch (e) {
      const msg = e instanceof BackupError ? e.message : `ファイルを読めませんでした（${errorMessage(e)}）`;
      setResult({ title: "復元できません", body: `${msg}\nデータは変更していません。` });
    }
  };

  const doRestore = async () => {
    if (!restorePreview || busy) return;
    setBusy(true);
    try {
      const s = await BackupService.restore(restorePreview.text);
      setRestorePreview(null);
      setResult({ title: "復元しました", body: [
        `商品 追加 ${s.productsAdded} / 既存 ${s.productsSkipped}`,
        `所有個体 追加 ${s.unitsAdded} / 既存 ${s.unitsSkipped}`,
        `売却 追加 ${s.salesAdded} / 既存 ${s.salesSkipped}`,
        `欲しい 追加 ${s.wishesAdded} / 既存 ${s.wishesSkipped}`,
        s.orphans > 0 ? `紐付け先が見つからず復元できなかったもの ${s.orphans} 件` : "",
        s.conflicts > 0 ? `二重計上になるため戻さなかった売却 ${s.conflicts} 件` : "",
        "復元の直前のデータは「世代バックアップ」に保存しました。",
      ].filter(Boolean).join("\n") });
      void refreshSnapshots();
    } catch (e) {
      setRestorePreview(null);
      setResult({ title: "復元に失敗しました", body: `${errorMessage(e)}\n途中までの変更はすべて取り消し、復元前のデータのままです。` });
    } finally {
      setBusy(false);
    }
  };

  const onCSVChosen = async (file: File) => {
    const decoded = TextDecoding.decodeDetailed(await readFileBytes(file));
    if (!decoded.ok) return setResult({ title: "CSV を読めません", body: describeDecodeFailure(decoded.error) });
    const parsed = CatalogCSV.parse(decoded.value.text);
    setCSVPreview({ fileName: file.name, text: decoded.value.text, encoding: decoded.value.encoding === "utf8" ? (decoded.value.hadBOM ? "UTF-8（BOM あり）" : "UTF-8") : "Shift_JIS", parsed, duplicates: CatalogCSV.duplicateRows(parsed) });
  };

  const doImportCSV = async () => {
    if (!csvPreview || busy) return;
    setBusy(true);
    try {
      await SnapshotService.take("before-csv-import");
      const s = await CSVRepository.importCatalog(csvPreview.text);
      setCSVPreview(null);
      if (s.saveError) return setResult({ title: "取り込みに失敗しました", body: s.saveError });
      setResult({ title: "取り込みました", body: [
        `追加 ${s.added} 件、スキップ ${s.skipped.length} 件、エラー ${s.errors.length} 件`,
        ...s.warnings.slice(0, 5), ...s.errors.slice(0, 5).map((e) => `${e.line}行目：${e.message}`), ...s.skipped.slice(0, 5),
      ].join("\n") });
      void refreshSnapshots();
    } catch (e) {
      setResult({ title: "取り込みに失敗しました", body: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const requestPersist = async () => {
    const ok = await navigator.storage?.persist?.();
    setPersisted(!!ok);
    toast.show(ok ? "ブラウザがこのデータを自動で消さない設定になりました" : "ブラウザが許可しませんでした（ホーム画面に追加すると許可されやすくなります）");
  };

  const unitsCount = lib.data.units.length;
  const standalone = typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

  return (
    <>
      <TopBar title="SETTINGS" />
      <div className="page">
        <div className="settings-grid">
          <div className="stack">
            <Panel>
              <Eyebrow>所有率</Eyebrow>
              <div className="row" style={{ marginTop: 10 }}>
                <span>カタログの網羅を確認済み</span>
                <Switch label="カタログの網羅を確認済み" checked={catalogMarkedComplete} onChange={(v) => void Settings.set("catalogMarkedComplete", v)} />
              </div>
              <div className="tiny faint" style={{ marginTop: 8 }}>オンにするまで、所有率は「暫定」と表示されます。公式の全商品数を確認できるまではオフのままにしてください。</div>
            </Panel>

            <Panel>
              <Eyebrow>データ</Eyebrow>
              <div className="kv"><span className="k">商品</span><span className="mono" data-testid="count-products">{lib.products.length}</span></div>
              <div className="kv"><span className="k">所有個体（売却済み含む）</span><span className="mono" data-testid="count-units">{unitsCount}</span></div>
              <div className="kv"><span className="k">売却記録</span><span className="mono">{lib.data.sales.length}</span></div>
              <div className="kv"><span className="k">欲しい❤️</span><span className="mono">{lib.data.wishes.length}</span></div>
              <div className="kv"><span className="k">保存場所</span><span className="small">この端末のブラウザ（IndexedDB）</span></div>
              <div className="kv"><span className="k">自動削除されない設定</span><span className="small">{persisted === null ? "確認できません" : persisted ? "許可済み" : "未許可"}</span></div>
              {usage ? <div className="kv"><span className="k">使用量</span><span className="small mono">{Format.bytes(usage.usage)}</span></div> : null}
              {persisted === false ? <button type="button" className="btn btn-block" style={{ marginTop: 10 }} onClick={requestPersist}>自動削除されないように許可を求める</button> : null}
              <div className="tiny faint" style={{ marginTop: 8 }}>データはこの端末のこのブラウザの中にだけあります。ほかの端末とは同期しません。ブラウザの「サイトデータを削除」をすると消えるため、定期的にバックアップを書き出してください。</div>
            </Panel>

            <Panel>
              <Eyebrow>バックアップ（JSON）</Eyebrow>
              <div className="stack-s" style={{ marginTop: 10 }}>
                <button type="button" className="btn btn-block" onClick={() => exportFile(() => BackupService.makeBackup(), "MiniGT_backup", "json")} data-testid="export-backup"><I.Download />全データをバックアップ（JSON）</button>
                <button type="button" className="btn btn-block" onClick={() => backupInput.current?.click()} data-testid="restore-backup"><I.Upload />バックアップから復元…</button>
                <input ref={backupInput} type="file" accept="application/json,.json" hidden data-testid="restore-input"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onBackupChosen(f); }} />
              </div>
              <div className="tiny faint" style={{ marginTop: 8 }}>iPhone アプリ版のバックアップもそのまま読めます。復元は追加のみで、いまあるデータは消えず、同じIDのデータは今のものを残します。復元の前に内容を確認できます。</div>
            </Panel>

            <Panel>
              <Eyebrow>CSV</Eyebrow>
              <div className="stack-s" style={{ marginTop: 10 }}>
                <button type="button" className="btn btn-block" onClick={() => csvInput.current?.click()} data-testid="import-csv"><I.Upload />商品カタログCSVを取り込む…</button>
                <input ref={csvInput} type="file" accept=".csv,text/csv,text/plain" hidden data-testid="csv-input"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onCSVChosen(f); }} />
                <button type="button" className="btn btn-block" onClick={() => exportFile(() => CSVRepository.exportCatalog(lib.products), "MiniGT_catalog", "csv")}><I.Download />商品カタログCSVを書き出す</button>
                <button type="button" className="btn btn-block" onClick={() => exportFile(() => CSVRepository.exportUnits(lib), "MiniGT_purchases", "csv")}><I.Download />購入履歴CSVを書き出す</button>
                <button type="button" className="btn btn-block" onClick={() => exportFile(() => CSVRepository.exportSales(lib), "MiniGT_sales", "csv")}><I.Download />売却履歴CSVを書き出す</button>
              </div>
              <div className="tiny faint" style={{ marginTop: 8 }}>取り込みは既存商品を上書きしません。同じ商品番号の行はスキップし、JANが重複する行は仮登録にします。UTF-8・Shift_JIS に対応しています。書き出しは Excel で文字化けしないよう BOM 付き UTF-8 です。</div>
            </Panel>
          </div>

          <div className="stack">
            <Panel>
              <div className="row"><Eyebrow>世代バックアップ（この端末内）</Eyebrow><span className="spacer" />
                <button type="button" className="linkbtn" onClick={async () => { await SnapshotService.take("manual"); await refreshSnapshots(); toast.show("いまのデータを保存しました"); }}>今すぐ保存</button>
              </div>
              <div className="tiny faint" style={{ margin: "8px 0" }}>アプリの更新時・復元の前・CSV 取り込みの前に、その時点の全データを自動で保存しています（新しい順に {SNAPSHOT_KEEP} 世代）。端末のブラウザの中にあるので、ブラウザのデータを消すと一緒に消えます。外に残すには上の「バックアップ」を使ってください。</div>
              {snapshots.length === 0 ? <div className="small faint">まだありません。</div> : snapshots.map((s) => (
                <div key={s.name} className="kv">
                  <div className="stack-s" style={{ gap: 2 }}>
                    <span className="small">{Format.dateTime(s.createdAt)}</span>
                    <span className="tiny faint">{labelOf(s.label)} · {Format.bytes(s.size)}</span>
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    <button type="button" className="linkbtn" onClick={async () => {
                      const text = await SnapshotService.read(s.name);
                      if (text) await exportFile(() => text, `MiniGT_snapshot_${s.label}`, "json");
                    }}>書き出す</button>
                    <button type="button" className="linkbtn" style={{ marginLeft: 10 }} onClick={async () => {
                      const text = await SnapshotService.read(s.name);
                      if (text) setRestorePreview({ fileName: `世代バックアップ ${Format.dateTime(s.createdAt)}`, text, preview: await BackupService.preview(text) });
                    }}>復元…</button>
                  </div>
                </div>
              ))}
            </Panel>

            <Panel>
              <div className="row"><Eyebrow>データの整合性</Eyebrow><span className="spacer" />
                <button type="button" className="linkbtn" onClick={() => setIssues(checkIntegrity(lib))} data-testid="check-integrity">確認する</button>
              </div>
              {issues === null ? <div className="tiny faint" style={{ marginTop: 8 }}>商品番号の重複、紐付け先のない記録、二重に計上された売却などを調べます（自動では直しません）。</div>
                : issues.length === 0 ? <div className="small" style={{ marginTop: 8, color: "var(--positive)" }} data-testid="integrity-ok">問題は見つかりませんでした。</div>
                : <ul className="small" style={{ paddingLeft: 18, marginBottom: 0 }}>{issues.map((i, n) => <li key={n} style={{ color: i.level === "error" ? "var(--accent)" : i.level === "warning" ? "var(--warning)" : "var(--text2)" }}>{i.message}</li>)}</ul>}
            </Panel>

            <Panel>
              <Eyebrow>iPhone のホーム画面に追加</Eyebrow>
              <div className="small muted" style={{ marginTop: 8 }}>
                {standalone ? "ホーム画面から起動しています。" : "Safari でこのページを開き、共有ボタン →「ホーム画面に追加」を選ぶと、アプリのように全画面で使えます。ホーム画面に追加すると、Safari がデータを自動で消す対象からも外れます。"}
              </div>
              <div className="tiny faint" style={{ marginTop: 8 }}>{online ? "オンライン" : "オフライン"}：商品・所有・欲しい・バックアップなどはオフラインでも使えます。検索リンクと商品画像の読み込みは通信が必要です。</div>
            </Panel>

            <Panel>
              <Eyebrow>通知</Eyebrow>
              <div className="small muted" style={{ marginTop: 8 }}>新商品・値下がり・在庫復活の通知は未実装です（価格・新商品の取得ができてから対応します）。</div>
            </Panel>

            <Panel>
              <Eyebrow>このアプリ</Eyebrow>
              <div className="kv"><span className="k">バージョン</span><span className="mono">{__APP_VERSION__}（Web）</span></div>
              <div className="kv"><span className="k">データ形式</span><span className="mono">Schema {SCHEMA_VERSION}・バックアップ format 1</span></div>
            </Panel>
          </div>
        </div>
      </div>

      {restorePreview ? (
        <Sheet title="復元の内容を確認" onClose={() => setRestorePreview(null)}
          leading={<button type="button" className="btn" onClick={() => setRestorePreview(null)}>キャンセル</button>}
          trailing={<button type="button" className="btn btn-primary" onClick={doRestore} disabled={busy} data-testid="confirm-restore">復元する</button>}>
          <RestorePreviewView data={restorePreview} />
        </Sheet>
      ) : null}

      {csvPreview ? (
        <Sheet title="CSV の内容を確認" onClose={() => setCSVPreview(null)}
          leading={<button type="button" className="btn" onClick={() => setCSVPreview(null)}>キャンセル</button>}
          trailing={<button type="button" className="btn btn-primary" onClick={doImportCSV} disabled={busy || csvPreview.parsed.rows.length === 0} data-testid="confirm-csv">取り込む</button>}>
          <div className="stack-s">
            <div className="kv"><span className="k">ファイル</span><span className="small">{csvPreview.fileName}</span></div>
            <div className="kv"><span className="k">文字コード</span><span className="small">{csvPreview.encoding}</span></div>
            <div className="kv"><span className="k">取り込める行</span><span className="mono" data-testid="csv-rows">{csvPreview.parsed.rows.length}</span></div>
            <div className="kv"><span className="k">エラーの行</span><span className="mono">{csvPreview.parsed.errors.length}</span></div>
            <div className="kv"><span className="k">ファイル内の重複</span><span className="mono">{csvPreview.duplicates.length}</span></div>
            {csvPreview.parsed.errors.slice(0, 8).map((e) => <div key={`${e.line}-${e.message}`} className="tiny warning">{e.line}行目：{e.message}</div>)}
            {csvPreview.duplicates.length > 0 ? <div className="tiny warning">重複：{csvPreview.duplicates.slice(0, 8).join("、")}（2行目以降はスキップされます）</div> : null}
            <Banner>既存の商品は上書きしません。取り込みの直前のデータは世代バックアップに保存します。途中で保存に失敗した場合は、今回の取り込みをすべて取り消します。</Banner>
          </div>
        </Sheet>
      ) : null}

      {result ? (
        <Sheet title={result.title} onClose={() => setResult(null)} trailing={<button type="button" className="btn btn-primary" onClick={() => setResult(null)}>OK</button>}>
          <div className="small" style={{ whiteSpace: "pre-line" }} data-testid="result-body">{result.body}</div>
        </Sheet>
      ) : null}
    </>
  );
}

function labelOf(label: string): string {
  if (label === "before-restore") return "復元の前";
  if (label === "before-csv-import") return "CSV取り込みの前";
  if (label === "manual") return "手動で保存";
  if (label.startsWith("v")) return `アプリ更新（${label}）`;
  return label;
}

function RestorePreviewView({ data }: { data: { fileName: string; preview: RestorePreview } }) {
  const { file, plan, counts } = data.preview;
  const s = plan.summary;
  const row = (k: string, add: number, skip: number, total: number) => (
    <tr><td>{k}</td><td className="r mono">{total}</td><td className="r mono" style={{ color: "var(--positive)" }}>{add}</td><td className="r mono">{skip}</td></tr>
  );
  return (
    <div className="stack-s" data-testid="restore-preview">
      <div className="kv"><span className="k">ファイル</span><span className="small">{data.fileName}</span></div>
      <div className="kv"><span className="k">形式</span><span className="small">format {file.format}・Schema {file.schemaVersion}</span></div>
      <div className="kv"><span className="k">書き出した日時</span><span className="small">{Format.dateTime(file.exportedAt)}</span></div>
      <table className="table" style={{ marginTop: 6 }}>
        <thead><tr><th></th><th className="r">ファイル内</th><th className="r">追加</th><th className="r">既存のため飛ばす</th></tr></thead>
        <tbody>
          {row("商品", s.productsAdded, s.productsSkipped, counts.products)}
          {row("所有個体", s.unitsAdded, s.unitsSkipped, counts.units)}
          {row("売却", s.salesAdded, s.salesSkipped, counts.sales)}
          {row("欲しい❤️", s.wishesAdded, s.wishesSkipped, counts.wishes)}
        </tbody>
      </table>
      {s.orphans > 0 ? <div className="small warning">紐付け先の商品・個体が見つからず復元できないもの：{s.orphans} 件</div> : null}
      {s.conflicts > 0 ? <div className="small warning">二重計上になるため戻さない売却：{s.conflicts} 件</div> : null}
      <Banner>復元は追加のみです。いまあるデータは消さず、上書きもしません。復元の直前のデータは世代バックアップに保存します。途中で失敗した場合は、すべて取り消して元のままにします。</Banner>
    </div>
  );
}
