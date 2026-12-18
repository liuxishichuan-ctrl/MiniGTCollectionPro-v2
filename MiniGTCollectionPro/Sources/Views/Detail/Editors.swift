import SwiftUI
import SwiftData
import MiniGTCore

/// 金額入力（空欄 = 不明。0円とは区別する）
struct YenField: View {
    let title: String
    @Binding var value: Int?
    @State private var text = ""

    var body: some View {
        HStack {
            Text(title)
            Spacer()
            TextField("未入力", text: $text)
                .keyboardType(.numberPad)
                .multilineTextAlignment(.trailing)
                .font(.number(15))
                .frame(maxWidth: 140)
                .onChange(of: text) { _, new in
                    let digits = ProductNumber.digits(new)
                    if digits != new { text = digits }
                    value = digits.isEmpty ? nil : Int(digits)
                }
            Text("円").foregroundStyle(.secondary)
        }
        .onAppear { text = value.map(String.init) ?? "" }
    }
}

/// 所有個体の登録（1回の保存で1個体。複数台なら台数分の個体を作る）
struct UnitEditorView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    let product: Product

    @State private var count = 1
    @State private var price: Int?
    @State private var shipping: Int?
    @State private var hasDate = true
    @State private var date = Date()
    @State private var store = ""
    @State private var condition: UnitCondition = .sealed
    @State private var location = ""
    @State private var memo = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(product.productNumber).font(.number(13)).foregroundStyle(.secondary)
                    Stepper("同じ条件で \(count) 台", value: $count, in: 1...20)
                } footer: { Text("1台ずつ個別の記録になります。あとから1台だけ売却できます。") }
                Section("購入") {
                    YenField(title: "購入価格（1台）", value: $price)
                    YenField(title: "送料（1台あたり）", value: $shipping)
                    Toggle("購入日を記録", isOn: $hasDate)
                    if hasDate { DatePicker("購入日", selection: $date, displayedComponents: .date) }
                    TextField("購入先", text: $store)
                }
                Section("状態・保管") {
                    Picker("状態", selection: $condition) { ForEach(UnitCondition.allCases) { Text($0.label).tag($0) } }
                    TextField("保管場所", text: $location)
                    TextField("メモ", text: $memo, axis: .vertical)
                }
            }
            .scrollContentBackground(.hidden).background(Theme.background)
            .navigationTitle("所有を記録").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("キャンセル") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        for _ in 0..<count {
                            CollectionRepository.addUnit(to: product, purchasePrice: price, purchaseShipping: shipping,
                                                         purchasedAt: hasDate ? date : nil, purchaseStore: store,
                                                         condition: condition, storageLocation: location, memo: memo,
                                                         in: context)
                        }
                        try? context.save()
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.large])
    }
}

struct SaleEditorView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    let unit: OwnedUnit

    @State private var price: Int?
    @State private var fee: Int?
    @State private var shipping: Int?
    @State private var date = Date()
    @State private var channel = ""
    @State private var memo = ""
    @State private var error: String?

    private var profit: Int? {
        price.flatMap { ProfitCalculator.profit(salePrice: $0, purchasePrice: unit.purchasePrice, fee: fee, shipping: shipping) }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("売却") {
                    YenField(title: "売却価格", value: $price)
                    YenField(title: "販売手数料", value: $fee)
                    YenField(title: "送料", value: $shipping)
                    DatePicker("売却日", selection: $date, displayedComponents: .date)
                    TextField("販売先（例: メルカリ）", text: $channel)
                    TextField("メモ", text: $memo, axis: .vertical)
                }
                Section {
                    HStack { Text("購入価格"); Spacer(); Text(Format.yen(unit.purchasePrice)).font(.number(15)) }
                    HStack {
                        Text("利益"); Spacer()
                        Text(profit.map { Format.yen($0) } ?? "未確定").font(.number(15, weight: .semibold))
                            .foregroundStyle((profit ?? 0) < 0 ? Theme.accent : Theme.textPrimary)
                    }
                } footer: { Text("利益 = 売却価格 − 購入価格 − 販売手数料 − 送料。不明な項目があると利益は確定しません。") }
                if let error { Section { Text(error).foregroundStyle(Theme.accent) } }
            }
            .scrollContentBackground(.hidden).background(Theme.background)
            .navigationTitle("個体を売却").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("キャンセル") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("記録") {
                        guard let price else { error = "売却価格を入力してください"; return }
                        do {
                            _ = try CollectionRepository.sell(unit, price: price, soldAt: date, channel: channel,
                                                              fee: fee, shipping: shipping, memo: memo, in: context)
                            try context.save()
                            dismiss()
                        } catch { self.error = "\(error)" }
                    }
                }
            }
        }
    }
}

struct WishEditorView: View {
    @Environment(\.dismiss) private var dismiss
    let product: Product
    @State private var target: Int?
    @State private var priority = 2
    @State private var memo = ""

    var body: some View {
        NavigationStack {
            Form {
                YenField(title: "希望購入価格", value: $target)
                Picker("優先度", selection: $priority) {
                    Text("高").tag(1); Text("中").tag(2); Text("低").tag(3)
                }
                .pickerStyle(.segmented)
                TextField("メモ", text: $memo, axis: .vertical)
                Text("希望価格以下になったときの通知はPhase 4〜5で実装します。").font(.footnote).foregroundStyle(.secondary)
            }
            .scrollContentBackground(.hidden).background(Theme.background)
            .navigationTitle("欲しい❤️").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        product.wish?.targetPrice = target
                        product.wish?.priority = priority
                        product.wish?.memo = memo
                        dismiss()
                    }
                }
            }
            .onAppear {
                target = product.wish?.targetPrice
                priority = product.wish?.priority ?? 2
                memo = product.wish?.memo ?? ""
            }
        }
        .presentationDetents([.medium, .large])
    }
}

/// 重複商品の統合：選んだ商品の所有・欲しい・売却をこの商品に移し、選んだ商品を消す
struct MergePickerView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    let target: Product
    @Query(sort: \Product.normalizedNumber) private var products: [Product]
    @State private var query = ""
    @State private var pending: Product?
    @State private var error: String?

    private var candidates: [Product] {
        let others = products.filter { $0.productID != target.productID }
        // 同じ JAN の商品を先頭に
        let sameJAN = others.filter { $0.jan != nil && $0.jan == target.jan }
        let rest = others.filter { !($0.jan != nil && $0.jan == target.jan) }
        let list = sameJAN + rest
        guard !query.isEmpty else { return list }
        let ids = Set(ProductSearch.search(query, in: list.map(\.searchable)).map { $0.item.id })
        return list.filter { ids.contains($0.productID) }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("選んだ商品の所有個体・売却履歴・欲しい❤️を「\(target.productNumber)」に移し、選んだ商品を削除します。商品情報は「\(target.productNumber)」のものが残ります。")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                ForEach(candidates) { p in
                    Button { pending = p } label: { ProductRow(product: p) }.buttonStyle(.plain)
                }
                if let error { Text(error).foregroundStyle(Theme.accent) }
            }
            .searchable(text: $query)
            .navigationTitle("統合する商品を選ぶ").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("閉じる") { dismiss() } } }
            .confirmationDialog("統合しますか？", isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } }),
                                titleVisibility: .visible) {
                Button("\(pending?.productNumber ?? "") を統合", role: .destructive) {
                    guard let p = pending else { return }
                    do { try CatalogRepository.merge(p, into: target, in: context); try context.save(); dismiss() }
                    catch { self.error = "\(error)" }
                }
            } message: { Text("この操作で個人データは失われませんが、選んだ商品の商品情報は削除されます。") }
        }
    }
}
