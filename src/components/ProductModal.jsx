import React, { useState } from 'react';
import { X, ShoppingBag, ShieldCheck, Truck, RefreshCw, AlertTriangle, CheckCircle, Trash2, Plus, Minus, Check, ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { formatCurrency } from '../utils/format';

export default function ProductModal() {
  const {
    selectedProductForModal,
    setSelectedProductForModal,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    cart
  } = useShop();

  // Keep the storefront at its current offset until this route unmounts.
  React.useLayoutEffect(() => {
    const root = document.documentElement;
    const { overflow, scrollbarGutter } = root.style;
    if (window.innerWidth > root.clientWidth) root.style.scrollbarGutter = 'stable';
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = overflow;
      root.style.scrollbarGutter = scrollbarGutter;
    };
  }, []);

  const [quantity, setQuantity] = useState(1);
  // Multi-photo gallery: currently shown photo + full-size viewer state
  const [activeImage, setActiveImage] = useState('');
  const [lightboxIndex, setLightboxIndex] = useState(-1);

  if (!selectedProductForModal) return null;
  const product = selectedProductForModal;

  // All photos of the product (backward compatible: single image products)
  const gallery = (Array.isArray(product.images) && product.images.length
    ? product.images
    : [product.image]
  ).filter(Boolean);
  const activeIndex = gallery.indexOf(activeImage) !== -1 ? gallery.indexOf(activeImage) : 0;
  const displayImage = gallery[activeIndex] || product.image;

  const isOutOfStock = product.stock <= 0;
  const isLowStock = product.stock > 0 && product.stock <= product.lowStockThreshold;

  const currentCartItem = cart.find(i => i.id === product.id);
  const inCartQty = currentCartItem ? currentCartItem.quantity : 0;
  const remainingCanAdd = Math.max(0, product.stock - inCartQty);
  const isMaxInCart = inCartQty >= product.stock;

  const currentPrice = product.salePrice !== null ? product.salePrice : product.price;

  const handleIncrement = () => {
    if (quantity < remainingCanAdd) {
      setQuantity(q => q + 1);
    }
  };

  const handleDecrement = () => {
    if (quantity > 1) {
      setQuantity(q => q - 1);
    }
  };

  const handleAddToCart = () => {
    if (quantity > remainingCanAdd) {
      alert(`لا يمكن إضافة ${quantity} قطع. المتوفر الإضافي لك في السلة هو ${remainingCanAdd} قطع فقط.`);
      return;
    }
    addToCart(product, quantity);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
      dir="rtl"
      onClick={() => setSelectedProductForModal(null)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden [@media(max-height:520px)]:overflow-y-auto overscroll-y-contain border border-slate-100 flex flex-col md:flex-row max-h-[92vh] supports-[height:1dvh]:max-h-[92dvh]"
      >
        {/* زر الإغلاق */}
        <button
          onClick={() => setSelectedProductForModal(null)}
          className="absolute top-3 left-3 sm:top-4 sm:left-4 z-20 w-10 h-10 sm:w-9 sm:h-9 rounded-full bg-white/90 hover:bg-white text-slate-600 hover:text-slate-900 shadow-md flex items-center justify-center transition cursor-pointer active:scale-90"
        >
          <X className="w-4 h-4 sm:w-5 sm:h-5" />
        </button>

        {/* قسم صور المنتج — معرض متعدد الصور */}
        <div className="md:w-1/2 bg-slate-50 relative flex flex-col items-center justify-center p-4 sm:p-6 border-b md:border-b-0 md:border-l border-slate-100 shrink-0">
          <div className="relative w-full flex items-center justify-center">
            <img
              src={displayImage}
              alt={product.name}
              onClick={() => setLightboxIndex(activeIndex)}
              title="اضغط لفتح الصورة بالحجم الكامل"
              className={`w-full max-h-[220px] sm:max-h-[350px] object-contain rounded-2xl shadow-md cursor-zoom-in ${
                isOutOfStock ? 'grayscale' : ''
              }`}
            />
            {product.salePrice && (
              <span className="absolute top-4 right-4 sm:top-6 sm:right-6 bg-rose-500 text-white text-[10px] sm:text-xs font-black px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl shadow">
                عرض خاص
              </span>
            )}

            {inCartQty > 0 && (
              <span className="absolute bottom-4 right-4 bg-gradient-to-r from-orange-500 to-amber-500 text-white text-[10px] sm:text-xs font-black px-2.5 py-1 rounded-lg shadow-md flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                <span>مضاف في سلتك ({inCartQty})</span>
              </span>
            )}
          </div>

          {/* صور المنتج الإضافية — اضغط للتبديل بينها */}
          {gallery.length > 1 && (
            <div className="flex gap-1.5 mt-3 overflow-x-auto max-w-full pb-1" dir="rtl">
              {gallery.map((img, index) => (
                <button
                  key={`${index}-${img}`}
                  type="button"
                  onClick={() => setActiveImage(img)}
                  title={`الصورة ${index + 1}`}
                  className={`shrink-0 w-11 h-11 rounded-lg overflow-hidden border-2 transition cursor-pointer ${
                    index === activeIndex
                      ? 'border-orange-500 ring-2 ring-orange-300'
                      : 'border-white opacity-70 hover:opacity-100'
                  }`}
                >
                  <img src={img} alt={`صورة المنتج ${index + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* تفاصيل المنتج */}
        <div className="md:w-1/2 p-4 sm:p-8 flex flex-col overflow-y-auto overscroll-y-contain text-right min-h-0 flex-1 md:flex-none [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:overflow-visible">
          {/* القسم */}
          <div className="flex items-center text-xs text-slate-500 mb-2">
            <span className="bg-orange-50 text-orange-900 border border-orange-200/80 font-bold px-2.5 py-1 rounded-lg">
              {product.category}
            </span>
          </div>

          {/* اسم المنتج */}
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 mb-1">
            {product.name}
          </h2>
          {product.nameEn && (
            <p className="text-xs font-semibold text-slate-400 font-mono mb-3">
              {product.nameEn}
            </p>
          )}


          {/* السعر والمخزون */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-50 rounded-2xl mb-4 border border-slate-100">
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl sm:text-3xl font-black text-slate-900">
                  {formatCurrency(currentPrice)}
                </span>
                {product.salePrice && (
                  <span className="text-sm text-slate-400 line-through">
                    {formatCurrency(product.price)}
                  </span>
                )}
              </div>
            </div>

            {/* شارة التوفر */}
            <div className="text-xs">
              {isOutOfStock ? (
                <span className="text-rose-600 font-bold flex items-center gap-1.5">
                  <X className="w-4 h-4" /> نفد من المخزون حالياً
                </span>
              ) : isLowStock ? (
                <span className="text-amber-600 font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> مخزون محدود: متبقي {product.stock} قطع فقط في المستودع!
                </span>
              ) : (
                <span className="text-emerald-600 font-bold flex items-center gap-1.5">
                  <CheckCircle className="w-4 h-4" /> متوفر في المخزون ({product.stock} قطع جاهزة للشحن)
                </span>
              )}
              {product.shippingType === 'free' && (
                <span className="text-emerald-600 font-bold flex items-center gap-1.5 mt-1">
                  <Truck className="w-4 h-4" /> توصيل مجاني لهذا المنتج 🎉
                </span>
              )}
            </div>
          </div>

          {/* قسم تأكيد الاختيار والحذف المباشر إذا كان المنتج مضافاً في السلة */}
          {inCartQty > 0 && (
            <div className="bg-orange-50/90 border border-orange-200/90 rounded-2xl p-3.5 mb-4 shadow-xs animate-in fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center font-black shrink-0 shadow-sm">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-xs sm:text-sm text-slate-900">
                      هذا المنتج موجود في سلتك ({inCartQty} قطع)
                    </h4>
                    <p className="text-[11px] text-orange-700 font-semibold">
                      إجمالي سعره بالسلة: {formatCurrency(currentPrice * inCartQty)}
                    </p>
                  </div>
                </div>

                {/* زر حذف ما تم اختياره مباشرة من صفحة المنتج */}
                <button
                  type="button"
                  onClick={() => removeFromCart(product.id)}
                  className="px-3 py-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 text-rose-600 text-xs font-bold flex items-center gap-1.5 transition shadow-xs cursor-pointer active:scale-95 shrink-0"
                  title="حذف هذا المنتج بالكامل من السلة"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف من السلة</span>
                </button>
              </div>

              {/* أزرار تعديل الكمية السريعة لما تم طلبه */}
              <div className="mt-3 pt-2.5 border-t border-orange-200/60 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700">تعديل الكمية في سلتك:</span>
                <div className="flex items-center gap-2 bg-white px-2 py-1 rounded-xl border border-orange-200 shadow-xs">
                  <button
                    onClick={() => {
                      if (inCartQty <= 1) {
                        removeFromCart(product.id);
                      } else {
                        updateCartQuantity(product.id, inCartQty - 1);
                      }
                    }}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 transition active:scale-90 cursor-pointer"
                    title={inCartQty <= 1 ? "حذف من السلة" : "إنقاص قطعة"}
                  >
                    {inCartQty <= 1 ? <Trash2 className="w-3.5 h-3.5 text-rose-500" /> : <Minus className="w-3.5 h-3.5" />}
                  </button>

                  <span className="w-7 text-center font-black text-sm text-orange-600">
                    {inCartQty}
                  </span>

                  <button
                    onClick={() => updateCartQuantity(product.id, inCartQty + 1)}
                    disabled={isMaxInCart}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition active:scale-90 cursor-pointer"
                    title={isMaxInCart ? "وصلت لأقصى مخزون" : "زيادة قطعة"}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* الوصف */}
          <div className="text-xs sm:text-sm text-slate-600 leading-relaxed mb-6">
            <p>{product.description}</p>
          </div>

          {/* أزرار إضافة كميات جديدة */}
          <div className="mt-auto">
            {!isOutOfStock && remainingCanAdd > 0 ? (
              <div className="flex items-center gap-3">
                {/* عداد الكمية المراد إضافتها */}
                <div className="flex items-center border border-slate-200 rounded-xl p-1 bg-slate-50">
                  <button
                    onClick={handleDecrement}
                    disabled={quantity <= 1}
                    className="w-8 h-8 rounded-lg bg-white shadow-sm flex items-center justify-center font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition"
                  >
                    -
                  </button>
                  <span className="w-10 text-center font-bold text-sm text-slate-800">
                    {quantity}
                  </span>
                  <button
                    onClick={handleIncrement}
                    disabled={quantity >= remainingCanAdd}
                    className="w-8 h-8 rounded-lg bg-white shadow-sm flex items-center justify-center font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition"
                  >
                    +
                  </button>
                </div>

                <button
                  onClick={handleAddToCart}
                  className="flex-1 py-3 px-4 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-black rounded-xl shadow-lg shadow-orange-500/25 flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer text-xs sm:text-sm"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>
                    {inCartQty > 0 ? `إضافة ${quantity} أخرى للسلة` : `إضافة ${quantity} للسلة`} • {formatCurrency(currentPrice * quantity)}
                  </span>
                </button>
              </div>
            ) : isOutOfStock ? (
              <div className="w-full py-3 bg-slate-100 text-slate-500 font-bold rounded-xl text-center text-sm border border-slate-200">
                هذا المنتج غير متوفر في المخزون حالياً
              </div>
            ) : (
              <div className="w-full py-2.5 bg-amber-50 text-amber-800 font-bold rounded-xl text-center text-xs sm:text-sm border border-amber-200">
                لقد حجزت كل الكمية المتوفرة في المخزون ({product.stock} قطع) في سلتك
              </div>
            )}

            {/* شارات الضمان */}
            <div className="grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-slate-100 text-[11px] text-slate-500 text-center">
              <div className="flex flex-col items-center gap-1">
                <Truck className="w-4 h-4 text-emerald-600" />
                <span>شحن وتوصيل فوري</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>أصالة مضمونة 100%</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <RefreshCw className="w-4 h-4 text-emerald-600" />
                <span>استرجاع سهل 14 يوماً</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* عارض الصورة بالحجم الكامل */}
      {lightboxIndex >= 0 && gallery.length > 0 && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/95 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => { e.stopPropagation(); setLightboxIndex(-1); }}
        >
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setLightboxIndex(-1); }}
            title="إغلاق"
            className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {/* صورة المنتج السابقة */}
          {gallery.length > 1 && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setLightboxIndex((lightboxIndex - 1 + gallery.length) % gallery.length); }}
              title="الصورة السابقة"
              className="absolute right-3 sm:right-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition cursor-pointer"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}

          <img
            src={gallery[lightboxIndex]}
            alt={`${product.name} — الصورة ${lightboxIndex + 1}`}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] supports-[height:1dvh]:max-h-[85dvh] object-contain rounded-2xl shadow-2xl"
          />

          {/* صورة المنتج التالية */}
          {gallery.length > 1 && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setLightboxIndex((lightboxIndex + 1) % gallery.length); }}
              title="الصورة التالية"
              className="absolute left-3 sm:left-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          {/* عداد الصور */}
          {gallery.length > 1 && (
            <span className="absolute bottom-5 bg-white/15 text-white text-xs font-black px-3 py-1 rounded-full">
              {lightboxIndex + 1} / {gallery.length}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
