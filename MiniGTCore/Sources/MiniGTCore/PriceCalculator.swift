import Foundation

public struct RankedOffer: Equatable {
    public var offer: OfferInput
    public var priceJPY: Decimal
    /// 送料未確認なら nil
    public var totalJPY: Decimal?
}

public struct PriceRankingResult: Equatable {
    /// ① 商品価格の安い順（注文可能・照合確定・新しい価格のみ）
    public var byItemPrice: [RankedOffer] = []
    /// ② 送料込み総額の安い順（送料が分かっているものだけ）
    public var byTotal: [RankedOffer] = []
    /// 送料未確認（総額ランキングには入れない）
    public var shippingUnknown: [RankedOffer] = []
    public var excluded: [(offer: OfferInput, reason: Exclusion)] = []

    /// 送料込みで一番安い店舗。送料の分かる店舗がなければ nil（送料未確認の店舗を最安にしない）
    public var cheapestTotal: RankedOffer? { byTotal.first }
    /// 商品価格だけで一番安い店舗
    public var cheapestItemPrice: RankedOffer? { byItemPrice.first }

    public static func == (a: PriceRankingResult, b: PriceRankingResult) -> Bool {
        a.byItemPrice == b.byItemPrice && a.byTotal == b.byTotal && a.shippingUnknown == b.shippingUnknown
            && a.excluded.map { $0.reason } == b.excluded.map { $0.reason }
    }
}

public enum PriceRanking {
    public enum Region { case domestic, overseas, all }

    public static func rank(_ offers: [OfferInput], now: Date = Date(),
                            maxAge: TimeInterval = OfferValidator.defaultMaxAge,
                            maxFxAge: TimeInterval = OfferValidator.defaultMaxFxAge,
                            region: Region = .all, condition: ItemCondition? = .new) -> PriceRankingResult {
        var r = PriceRankingResult()
        for o in offers {
            switch region {
            case .domestic where !o.isDomestic: continue
            case .overseas where o.isDomestic: continue
            default: break
            }
            if let condition, o.condition != condition { continue }
            switch OfferValidator.validate(o, now: now, maxAge: maxAge, maxFxAge: maxFxAge) {
            case .failure(let e):
                r.excluded.append((offer: o, reason: e.reason))
            case .success(let rate):
                let ranked = RankedOffer(offer: o, priceJPY: o.price * rate, totalJPY: OfferValidator.totalJPY(o, rate: rate))
                r.byItemPrice.append(ranked)
                if ranked.totalJPY != nil { r.byTotal.append(ranked) } else { r.shippingUnknown.append(ranked) }
            }
        }
        // 同額なら店舗名順にして、結果が毎回同じになるようにする
        r.byItemPrice.sort { $0.priceJPY != $1.priceJPY ? $0.priceJPY < $1.priceJPY : $0.offer.storeName < $1.offer.storeName }
        r.byTotal.sort { a, b in
            let ta = a.totalJPY ?? 0, tb = b.totalJPY ?? 0
            return ta != tb ? ta < tb : a.offer.storeName < b.offer.storeName
        }
        r.shippingUnknown.sort { $0.priceJPY != $1.priceJPY ? $0.priceJPY < $1.priceJPY : $0.offer.storeName < $1.offer.storeName }
        return r
    }
}
