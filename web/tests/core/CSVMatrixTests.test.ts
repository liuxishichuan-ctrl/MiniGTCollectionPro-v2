// MiniGTCore/Tests/MiniGTCoreTests/CSVMatrixTests.swift の移植
import { describe, expect, it } from "vitest";
import { CatalogCSV, describeDecodeFailure, makeProductRef, newUUID, type ProductRef, RegistrationError, RegistrationRules, TextDecoding } from "../../src/core";

const enc = new TextEncoder();
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

describe("CSVMatrixTests", () => {
  const rows = [
    "product_number,name,manufacturer,jan",
    "MGT00001,日産 スカイライン GT-R（R34）,日産,4901234567894",
    'MGT00002,"ポルシェ 911, ""ナナサン""",ポルシェ,',
  ];

  function expectTwoProducts(text: string) {
    const r = CatalogCSV.parse(text);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.draft.productNumber)).toEqual(["MGT00001", "MGT00002"]);
    expect(r.rows.map((x) => x.draft.name)).toEqual(["日産 スカイライン GT-R（R34）", 'ポルシェ 911, "ナナサン"']);
    expect(r.rows[0]?.draft.jan).toBe("4901234567894");
    expect(r.rows[r.rows.length - 1]?.draft.jan).toBeNull();
  }

  it("testUTF8FileWithLF", () => {
    const d = TextDecoding.decodeDetailed(enc.encode(rows.join("\n") + "\n"));
    if (!d.ok) throw new Error("読めませんでした");
    expect(d.value.encoding).toBe("utf8");
    expect(d.value.hadBOM).toBe(false);
    expectTwoProducts(d.value.text);
  });

  it("testUTF8FileWithBOMAndCRLF", () => {
    const d = TextDecoding.decodeDetailed(concat(new Uint8Array([0xef, 0xbb, 0xbf]), enc.encode(rows.join("\r\n") + "\r\n")));
    if (!d.ok) throw new Error("読めませんでした");
    expect(d.value.encoding).toBe("utf8");
    expect(d.value.hadBOM).toBe(true);
    expectTwoProducts(d.value.text);
  });

  it("testShiftJISFileWithCRLF", (ctx) => {
    const b = new Uint8Array([
      0x70, 0x72, 0x6F, 0x64, 0x75, 0x63, 0x74, 0x5F, 0x6E, 0x75, 0x6D, 0x62, 0x65, 0x72, 0x2C, 0x6E, 0x61, 0x6D,
      0x65, 0x2C, 0x6D, 0x61, 0x6E, 0x75, 0x66, 0x61, 0x63, 0x74, 0x75, 0x72, 0x65, 0x72, 0x2C, 0x6A, 0x61, 0x6E,
      0x0D, 0x0A, 0x4D, 0x47, 0x54, 0x30, 0x30, 0x30, 0x30, 0x31, 0x2C, 0x93, 0xFA, 0x8E, 0x59, 0x20, 0x83, 0x58,
      0x83, 0x4A, 0x83, 0x43, 0x83, 0x89, 0x83, 0x43, 0x83, 0x93, 0x20, 0x47, 0x54, 0x2D, 0x52, 0x81, 0x69, 0x52,
      0x33, 0x34, 0x81, 0x6A, 0x2C, 0x93, 0xFA, 0x8E, 0x59, 0x2C, 0x34, 0x39, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35,
      0x36, 0x37, 0x38, 0x39, 0x34, 0x0D, 0x0A, 0x4D, 0x47, 0x54, 0x30, 0x30, 0x30, 0x30, 0x32, 0x2C, 0x22, 0x83,
      0x7C, 0x83, 0x8B, 0x83, 0x56, 0x83, 0x46, 0x20, 0x39, 0x31, 0x31, 0x2C, 0x20, 0x22, 0x22, 0x83, 0x69, 0x83,
      0x69, 0x83, 0x54, 0x83, 0x93, 0x22, 0x22, 0x22, 0x2C, 0x83, 0x7C, 0x83, 0x8B, 0x83, 0x56, 0x83, 0x46, 0x2C,
      0x0D, 0x0A,
    ]);
    const d = TextDecoding.decodeDetailed(b);
    if (!d.ok) return ctx.skip(`この環境では Shift_JIS の CSV を読めません：${describeDecodeFailure(d.error)}`);
    expect(d.value.encoding).toBe("shiftJIS");
    expectTwoProducts(d.value.text);
  });

  it("testLFAndCRLFAndCRProduceSameDrafts", () => {
    const lf = CatalogCSV.parse(rows.join("\n"));
    const crlf = CatalogCSV.parse(rows.join("\r\n") + "\r\n");
    const cr = CatalogCSV.parse(rows.join("\r") + "\r");
    expect(lf.rows).toEqual(crlf.rows);
    expect(lf.rows).toEqual(cr.rows);
    expect(lf.rows.length).toBe(2);
  });

  it("testEnglishNamesAndSymbols", () => {
    const csv = 'product_number,name,manufacturer,color\nMGT00650-L,"Lamborghini Huracán EVO, Verde Mantis",Lamborghini,Green\nMGT00651,"Mercedes-AMG G 63 ""Night"" Edition",Mercedes-Benz,Black\n';
    const r = CatalogCSV.parse(csv);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.draft.name)).toEqual(["Lamborghini Huracán EVO, Verde Mantis", 'Mercedes-AMG G 63 "Night" Edition']);
    expect(r.rows.map((x) => x.draft.color)).toEqual(["Green", "Black"]);
  });

  it("testCommasQuotesAndNewlinesInsideQuotedFields", () => {
    const r = CatalogCSV.parse('product_number,name,limited_info\nMGT00001,"A, B and ""C""","1行目\n2行目"\n');
    expect(r.errors).toEqual([]);
    expect(r.rows[0]?.draft.name).toBe('A, B and "C"');
    expect(r.rows[0]?.draft.limitedInfo).toBe("1行目\n2行目");
  });

  it("testBlankFields", () => {
    const r = CatalogCSV.parse("product_number,name,manufacturer,jan,release_date,lbwk\nMGT00001,名前,,,,\n,名前なし番号,,,,\nMGT00003,,,,,\n");
    expect(r.rows.length).toBe(1);
    const d = r.rows[0].draft;
    expect(d.jan).toBeNull();
    expect(d.releaseDate).toBeNull();
    expect(d.manufacturer).toBe("");
    expect(d.isLBWK).toBe(false);
    expect(d.catalogState).toBe("provisional");
    expect(r.errors.map((e) => e.line)).toEqual([3, 4]);
    expect(r.errors[0].message).toContain("商品番号が空");
    expect(r.errors[1].message).toContain("商品名が空");
  });

  it("testInvalidJANCodesAreReportedPerLine", () => {
    const csv = [
      "product_number,name,jan",
      "MGT00001,A,4901234567894",
      "MGT00002,B,4901234567890",
      "MGT00003,C,490123456",
      "MGT00004,D,49O1234567894",
      "MGT00005,E,４９０１２３４５６７８９４",
      "MGT00006,F,4901-2345-6789-4",
    ].join("\n");
    const r = CatalogCSV.parse(csv);
    expect(r.rows.map((x) => x.draft.productNumber)).toEqual(["MGT00001", "MGT00005", "MGT00006"]);
    expect(r.rows.map((x) => x.draft.jan ?? "")).toEqual(["4901234567894", "4901234567894", "4901234567894"]);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5]);
    expect(r.errors[0].message).toContain("チェックディジット");
    expect(r.errors[1].message).toContain("13桁または8桁");
    expect(r.errors[2].message).toContain("数字以外");
  });

  it("testDuplicateProductNumbersAreDetectedAndSecondIsRejected", () => {
    const r = CatalogCSV.parse("product_number,name\nMGT00001,A\nmgt-00001,B\nMGT00001-R,C\nMGT 00001,D\n");
    expect(CatalogCSV.duplicateRows(r)).toEqual(["mgt-00001", "MGT 00001"]);
    const registered: ProductRef[] = [];
    const rejected: string[] = [];
    for (const row of r.rows) {
      try {
        const decision = RegistrationRules.evaluateInsert(row.draft, registered);
        registered.push(makeProductRef(newUUID(), decision.draft.productNumber, decision.draft.jan));
      } catch (e) {
        if (e instanceof RegistrationError && e.kind === "duplicateNumber") rejected.push(e.number!);
        else throw e;
      }
    }
    expect(registered.map((x) => x.productNumber)).toEqual(["MGT00001", "MGT00001-R"]);
    expect(rejected).toEqual(["mgt-00001", "MGT 00001"]);
  });

  it("testUTF16FilesAreRejectedWithReason", () => {
    const text = "product_number,name\n";
    const body: number[] = [];
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      body.push(c & 0xff, c >> 8);
    }
    const data = new Uint8Array([0xff, 0xfe, ...body]);
    const r = TextDecoding.decodeDetailed(data);
    if (r.ok) throw new Error("UTF-16 を読めたことにしてはいけない");
    expect(r.error).toEqual({ kind: "unsupportedUnicodeVariant", name: "UTF-16" });
    expect(describeDecodeFailure(r.error)).toContain("UTF-8 で保存し直して");
    expect(TextDecoding.decode(data)).toBeNull();
  });
});
