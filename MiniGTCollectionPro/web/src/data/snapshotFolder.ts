// IndexedDB を「フォルダ」として使う保存先。バックアップの世代管理（FileSnapshot）が使う。
// iPhone 版ではアプリのフォルダにデータベースのコピーを置いていた。Web 版ではこのテーブルに置く。
import type { SnapshotFolder } from "../core";
import type { MiniGTDatabase } from "./db";

const key = (folder: string, name: string) => `${folder}\n${name}`;

export class IndexedDBSnapshotFolder implements SnapshotFolder {
  constructor(private readonly db: MiniGTDatabase, readonly folder: string) {}

  async entries() {
    const rows = await this.db.snapshots.where("folder").equals(this.folder).toArray();
    return rows.map((r) => ({ name: r.name, isFile: r.isFile }));
  }

  async createDirectory(name: string) {
    const id = key(this.folder, name);
    const existing = await this.db.snapshots.get(id);
    if (existing) {
      if (existing.isFile) throw new Error(`同じ名前のファイルがあります：${name}`);
      return;
    }
    await this.db.snapshots.put({ id, folder: this.folder, name, isFile: false, files: {}, createdAt: new Date() });
  }

  async removeDirectory(name: string) {
    const id = key(this.folder, name);
    const existing = await this.db.snapshots.get(id);
    if (existing && !existing.isFile) await this.db.snapshots.delete(id);
  }

  async writeFile(directory: string, fileName: string, data: Uint8Array) {
    const id = key(this.folder, directory);
    await this.db.transaction("rw", this.db.snapshots, async () => {
      const dir = await this.db.snapshots.get(id);
      if (!dir || dir.isFile) throw new Error(`保存先 ${directory} がありません`);
      dir.files = { ...dir.files, [fileName]: data.slice() };
      await this.db.snapshots.put(dir);
    });
  }

  async readFile(directory: string, fileName: string) {
    const dir = await this.db.snapshots.get(key(this.folder, directory));
    const f = dir?.files[fileName];
    return f ? new Uint8Array(f) : null;
  }

  /** スナップショットではない普通の項目を置く（テストで「ほかの物に触らない」ことを確かめる用） */
  async putLooseFile(name: string, data: Uint8Array) {
    await this.db.snapshots.put({ id: key(this.folder, name), folder: this.folder, name, isFile: true, files: { [name]: data.slice() }, createdAt: new Date() });
  }
}
