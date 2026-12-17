import React, { useEffect, useState } from 'react';
import { X, Zap, ArrowLeft, Gift } from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { formatCurrency } from '../utils/format';

const SESSION_KEY = 'souq_heba_offer_popup_shown';

// Admin-toggled offer announcement popup for the storefront.
// Shows once per browsing session, only after the page is ready
// (never on top of the loading splash).
export default function OfferPopup() {
  const { offerPopup, bundleOffer, showDeals, loading, products } = useShop();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!offerPopup.enabled || !offerPopup.text) return;
    if (loading || products.length === 0) return;

    // Once per browsing session
    let alreadyShown = false;
    try { alreadyShown = sessionStorage.getItem(SESSION_KEY) === '1'; } catch {}
    if (alreadyShown) return;

    const t = setTimeout(() => {
      setVisible(true);
      try { sessionStorage.setItem(SESSION_KEY, '1'); } catch {}
    }, 900);
    return () => clearTimeout(t);
  }, [offerPopup.enabled, offerPopup.text, loading, products.length]);

  if (!visible) return null;

  const close = () => setVisible(false);
  const goDeals = () => {
    close();
    showDeals();
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[75] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={close}
    >
      <div
        className="relative overflow-hidden bg-[#071622] text-white w-full max-w-sm rounded-3xl shadow-2xl border border-white/10 p-6 sm:p-7 animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* خلفية ضوئية خافتة */}
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 w-56 h-28 bg-orange-500/25 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute inset-0 bg-[radial-gradient(#ffffff06_1px,transparent_1px)] [background-size:16px_16px] pointer-events-none" />

        <button
          type="button"
          onClick={close}
          title="إغلاق"
          className="absolute top-3 left-3 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 flex items-center justify-center transition cursor-pointer z-10"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="relative flex flex-col items-center text-center">
          {offerPopup.image ? (
            <img
              src={offerPopup.image}
              alt="عرض خاص من سوق هبة"
              className="w-full max-h-44 sm:max-h-52 object-contain rounded-2xl border border-white/10 bg-white/5"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center">
              <Zap className="w-7 h-7 text-orange-400" />
            </div>
          )}
          <span className="mt-3 text-[11px] font-bold text-orange-400 tracking-wider select-none">
            • عرض خاص لفترة محدودة •
          </span>
          <h2 className="mt-1 text-lg sm:text-xl font-black text-white leading-relaxed">
            {offerPopup.text}
          </h2>

          {/* شريط عرض «N قطع بسعر ثابت» داخل النافذة */}
          {bundleOffer.enabled && bundleOffer.showInPopup && bundleOffer.price > 0 && bundleOffer.productIds.length > 0 && (
            <div className="mt-3 w-full rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
                <Gift className="w-5 h-5 text-emerald-300" />
              </div>
              <div className="text-right leading-snug">
                <span className="block text-[13px] font-black text-emerald-200">
                  أي {bundleOffer.quantity === 2 ? 'قطعتين' : `${bundleOffer.quantity} قطع`} بـ {formatCurrency(bundleOffer.price)}
                </span>
                <span className="block text-[11px] text-emerald-300/80 mt-0.5">
                  على منتجات مختارة — يُطبق تلقائياً في السلة
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={goDeals}
            className="mt-5 w-full py-3.5 bg-[#ff5c26] hover:bg-[#ff7040] active:scale-95 text-white font-black text-sm rounded-xl shadow-lg shadow-orange-500/25 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>شاهد العروض الآن</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={close}
            className="mt-2.5 py-2 text-xs font-bold text-slate-400 hover:text-slate-200 transition cursor-pointer"
          >
            تخطي والاستمرار في التسوق
          </button>
        </div>
      </div>
    </div>
  );
}