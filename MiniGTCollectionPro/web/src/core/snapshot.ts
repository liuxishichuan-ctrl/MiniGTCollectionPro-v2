// MiniGTCore/Sources/MiniGTCore/Platform/FileSnapshot.swift の移植。
// iPhone 版はデータベースファイルを「フォルダ」にコピーして世代管理していた。ブラウザには OS のフォルダがないため、
// 同じ考え方（名前の付け方・コピーの仕方・新しい順に残す・ほかの物には触らない）を「保存先」の抽象に置き換えた。
// Web 版の保存先は IndexedDB（src/data/snapshotFolder.ts）、テストではメモリ上の保存先を使う。

/** フォルダに相当する保存先。名前はフォルダ名・ファイル名と同じく任意の文字列（日本語・空白・長い名前も可） */
export interface SnapshotFolder {
  /** 直下の項目。isFile が true のものはファイル（スナップショットではない） */
  entries(): Promise<{ name: string; isFile: boolean }[]>;
  createDirectory(name: string): Promise<void>;
  removeDirectory(name: string): Promise<void>;
  writeFile(directory: string, fileName: string, data: Uint8Array): Promise<void>;
  readFile(directory: string, fileName: string): Promise<Uint8Array | null>;
}

/** コピー元（iPhone 版の .store / -wal / -shm に相当） */
export interface SnapshotSource {
  baseName: string;
  read(fileName: string): Promise<Uint8Array | null>;
}

const pad = (n: number, w: number) => String(n).padStart(w, "0");

export const FileSnapshot = {
  /** 「yyyyMMdd'T'HHmmss_ラベル」の名前。UTC で付けるので、名前の順 = 作成順 */
  folderName(now: Date, label: string): string {
    const stamp = `${pad(now.getUTCFullYear(), 4)}${pad(now.getUTCMonth() + 1, 2)}${pad(now.getUTCDate(), 2)}`
      + `T${pad(now.getUTCHours(), 2)}${pad(now.getUTCMinutes(), 2)}${pad(now.getUTCSeconds(), 2)}`;
    return `${stamp}_${label}`;
  },

  /** コピー元の本体と -wal / -shm を新しい保存先にコピーする。途中で失敗したらその保存先を消して失敗を返す */
  async take(source: SnapshotSource, into: SnapshotFolder, label: string, now: Date): Promise<string> {
    const name = FileSnapshot.folderName(now, label);
    await into.createDirectory(name);
    try {
      for (const suffix of ["", "-wal", "-shm"]) {
        const data = await source.read(source.baseName + suffix);
        if (data !== null) await into.writeFile(name, source.baseName + suffix, data);
      }
    } catch (e) {
      await into.removeDirectory(name).catch(() => undefined);
      throw e;
    }
    return name;
  },

  /** FileSnapshot が付けた名前（yyyyMMdd'T'HHmmss_ラベル）か */
  isSnapshotFolderName(name: string): boolean {
    const c = Array.from(name);
    if (c.length < 17 || c[8] !== "T" || c[15] !== "_") return false;
    const digitIndexes = [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14];
    return digitIndexes.every((i) => c[i] >= "0" && c[i] <= "9");
  },

  /** スナップショットを名前の新しい順に keep 件（最低1件）残し、それより古いものを消す。消した名前を返す */
  async rotate(folder: SnapshotFolder, keep: number): Promise<string[]> {
    const names = (await folder.entries())
      .filter((e) => FileSnapshot.isSnapshotFolderName(e.name) && !e.isFile)
      .map((e) => e.name)
      .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    const removed: string[] = [];
    for (const name of names.slice(Math.max(keep, 1))) {
      await folder.removeDirectory(name);
      removed.push(name);
    }
    return removed;
  },
};

/** メモリ上の保存先（テストと、IndexedDB が使えないときの一時的な保存先） */
export class MemoryFolder implements SnapshotFolder {
  private dirs = new Map<string, Map<string, Uint8Array>>();
  private files = new Map<string, Uint8Array>();

  async entries() {
    return [
      ...[...this.dirs.keys()].map((name) => ({ name, isFile: false })),
      ...[...this.files.keys()].map((name) => ({ name, isFile: true })),
    ];
  }
  async createDirectory(name: string) {
    if (!this.dirs.has(name)) this.dirs.set(name, new Map());
  }
  async removeDirectory(name: string) {
    this.dirs.delete(name);
  }
  async writeFile(directory: string, fileName: string, data: Uint8Array) {
    const d = this.dirs.get(directory);
    if (!d) throw new Error(`保存先 ${directory} がありません`);
    d.set(fileName, data.slice());
  }
  async readFile(directory: string, fileName: string) {
    return this.dirs.get(directory)?.get(fileName)?.slice() ?? null;
  }
  /** フォルダの中に、スナップショットではない普通のファイルを置く（テスト用） */
  putLooseFile(name: string, data: Uint8Array) {
    this.files.set(name, data.slice());
  }
}
