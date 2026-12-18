// 全データを読み出して画面に配る。IndexedDB が変わると自動で読み直す（iPhone 版の @Query に相当）
import { useLiveQuery } from "dexie-react-hooks";
import { createContext, type ReactNode, useContext } from "react";
import { getDB } from "../data/db";
import { Library } from "../data/model";
import { loadLibrary, Settings } from "../data/repository";

interface LibraryState {
  lib: Library;
  catalogMarkedComplete: boolean;
  searchHistory: string[];
}

const Ctx = createContext<LibraryState | null>(null);

export function LibraryProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const state = useLiveQuery(async () => {
    const [lib, catalogMarkedComplete, history] = await Promise.all([
      loadLibrary(),
      Settings.get("catalogMarkedComplete", false),
      getDB().searchHistory.orderBy("searchedAt").reverse().limit(8).toArray(),
    ]);
    return { lib, catalogMarkedComplete, searchHistory: history.map((h) => h.query) };
  }, []);
  if (!state) return <>{fallback}</>;
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export function useLibrary(): LibraryState {
  const v = useContext(Ctx);
  if (!v) throw new Error("LibraryProvider の外で使われました");
  return v;
}

export function emptyLibrary() {
  return new Library({ products: [], units: [], sales: [], wishes: [] });
}
