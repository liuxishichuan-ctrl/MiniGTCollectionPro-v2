import SwiftUI
import SwiftData
import MiniGTCore

/// 商品の手動登録・修正。確認できない情報は空欄のままにする（推測で埋めない）。
struct ProductEditorView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    let product: Product?

    @State private var draft = ProductDraft()
    @State private var janText = ""
    @State private var hasReleaseDate = false
    @State private var releaseDate = Date()
    @State private var errorMessage: String?
    @State private var warningMessage: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("識別") {
                    TextField("商品番号（例: MGT01335-R）", text: $draft.productNumber)
                        .textInputAutocapitalization(.characters).autocorrectionDisabled()
                        .font(.number(15))
                    TextField("JANコード（任意・13桁）", text: $janText)
                        .keyboardType(.numberPad).font(.number(15))
                    Text("-L / -R など末尾が違う番号は別商品として登録されます。")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("商品") {
                    TextField("商品名", text: $draft.name)
                    TextField("メーカー（例: Nissan）", text: $draft.manufacturer)
                    TextField("車種", text: $draft.carModel)
                    TextField("カラー", text: $draft.color)
                    TextField("シリーズ", text: $draft.series)
                    Toggle("LBWK", isOn: $draft.isLBWK)
                    Picker("ハンドル", selection: $draft.steering) {
                        ForEach(SteeringSide.allCases) { Text($0.label).tag($0) }
                    }
                    TextField("限定情報", text: optional($draft.limitedInfo))
                    TextField("コラボ情報", text: optional($draft.collabInfo))
                }
                Section("発売・登録状態") {
                    Picker("ステータス", selection: $draft.status) {
                        ForEach(ProductStatus.allCases) { Text($0.label).tag($0) }
                    }
                    Toggle("発売日を入力", isOn: $hasReleaseDate)
                    if hasReleaseDate { DatePicker("発売日", selection: $releaseDate, displayedComponents: .date) }
                    Toggle("1/64であることを確認済み", isOn: $draft.scaleConfirmed)
                    Picker("登録状態", selection: $draft.catalogState) {
                        ForEach(CatalogState.allCases) { Text($0.label).tag($0) }
                    }
                }
                Section {
                    TextField("画像URL", text: optional($draft.imageURL)).keyboardType(.URL).textInputAutocapitalization(.never)
                    TextField("画像の出典名（例: MINI GT公式）", text: optional($draft.imageSourceName))
                    TextField("画像の出典URL", text: optional($draft.imageSourceURL)).keyboardType(.URL).textInputAutocapitalization(.never)
                } header: { Text("画像") } footer: { Text("画像を使う場合は出典を記録してください。各サイトの利用規約を守って利用してください。") }
                Section("商品情報の出典") {
                    TextField("出典名", text: $draft.sourceName)
                    TextField("出典URL", text: optional($draft.sourceURL)).keyboardType(.URL).textInputAutocapitalization(.never)
                    TextField("公式ページURL", text: optional($draft.officialURL)).keyboardType(.URL).textInputAutocapitalization(.never)
                }
                if let errorMessage {
                    Section { Text(errorMessage).foregroundStyle(Theme.accent) }
                }
                if let warningMessage {
                    Section { Text(warningMessage).foregroundStyle(Theme.warning) }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle(product == nil ? "商品を追加" : "商品を編集")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("キャンセル") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(warningMessage == nil ? "保存" : "閉じる") { warningMessage == nil ? save() : dismiss() }
                }
            }
            .onAppear(perform: load)
        }
    }

    private func optional(_ binding: Binding<String?>) -> Binding<String> {
        Binding(get: { binding.wrappedValue ?? "" }, set: { binding.wrappedValue = $0.isEmpty ? nil : $0 })
    }

    private func load() {
        guard let product else { return }
        draft = product.draft
        janText = product.jan ?? ""
        if let d = product.releaseDate { hasReleaseDate = true; releaseDate = d }
    }

    private func save() {
        draft.jan = janText
        draft.releaseDate = hasReleaseDate ? releaseDate : nil
        do {
            let warnings: [CatalogRepository.Warning]
            if let product {
                warnings = try CatalogRepository.update(product, with: draft, in: context)
            } else {
                warnings = try CatalogRepository.insert(draft, in: context).1
            }
            try context.save()
            if warnings.isEmpty {
                dismiss()
            } else {
                errorMessage = nil
                warningMessage = "保存しました。" + warnings.map(\.description).joined(separator: "\n")
            }
        } catch {
            errorMessage = "\(error)"
        }
    }
}
