import React, { useState, useEffect } from 'react';
import {
  Bell,
  Smartphone,
  Volume2,
  Send,
  CheckCircle,
  AlertCircle,
  ExternalLink,
  MessageCircle,
  Radio,
  Sparkles,
  HelpCircle,
  Tag,
  Gift,
  ImagePlus
} from 'lucide-react';
import { useShop } from '../../context/ShopContext';
import { playOrderNotificationSound, vibrateMobileDevice } from '../../utils/notifications';
import { formatCurrency } from '../../utils/format';
import { compressImage } from '../../utils/compressImage';

export default function AdminNotificationSettings() {
  const {
    adminSettings,
    updateAdminSettings,
    testAdminNotification,
    pushPermission,
    enablePushNotifications,
    products
  } = useShop();

  const [formData, setFormData] = useState(() => {
    try {
      const saved = localStorage.getItem('souq_heba_admin_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          telegramBotToken: parsed.telegramBotToken || '',
          telegramChatId: parsed.telegramChatId || '',
          adminPhone: parsed.adminPhone || '01000000000',
          notifyOnNewOrder: parsed.notifyOnNewOrder !== false,
          enableSoundAlerts: parsed.enableSoundAlerts !== false
        };
      }
    } catch {}
    return {
      telegramBotToken: adminSettings.telegramBotToken || '',
      telegramChatId: adminSettings.telegramChatId || '',
      adminPhone: adminSettings.adminPhone || '01000000000',
      notifyOnNewOrder: adminSettings.notifyOnNewOrder !== false,
      enableSoundAlerts: adminSettings.enableSoundAlerts !== false
    };
  });

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [showTelegramHelp, setShowTelegramHelp] = useState(false);

  // Storefront display settings (hero discount % + offer popup; null = not yet loaded)
  const [heroDiscount, setHeroDiscount] = useState(() => {
    try {
      const saved = localStorage.getItem('souq_heba_admin_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.heroDiscountPercent !== undefined) {
          return Math.min(99, Math.max(0, Math.round(Number(parsed.heroDiscountPercent) || 0)));
        }
      }
    } catch {}
    return null;
  });
  const [offerPopupEnabled, setOfferPopupEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('souq_heba_admin_settings');
      if (saved) return JSON.parse(saved).offerPopupEnabled === true;
    } catch {}
    return false;
  });
  const [offerPopupText, setOfferPopupText] = useState(() => {
    try {
      const saved = localStorage.getItem('souq_heba_admin_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.offerPopupText) return parsed.offerPopupText;
      }
    } catch {}
    return '';
  });
  // Optional image shown inside the offer popup (base64, compressed client-side)
  const [offerPopupImage, setOfferPopupImage] = useState('');
  const [popupImageLoaded, setPopupImageLoaded] = useState(false);
  const handlePopupImageSelect = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('يرجى اختيار ملف صورة صالح (JPG أو PNG أو WEBP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        // Shrink the photo first, then persist it via the server
        // (Supabase Storage) so the DB stores a short URL, not a base64 blob
        const compressed = await compressImage(ev.target.result);
        try {
          const res = await fetch('/api/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image: compressed, filename: 'popup' })
          });
          const data = await res.json();
          if (data.success && data.url) {
            setOfferPopupImage(data.url);
            return;
          }
        } catch (uploadErr) {
          console.warn('Popup image server upload failed, using data URL fallback:', uploadErr);
        }
        setOfferPopupImage(compressed);
      } catch {
        alert('تعذر معالجة الصورة — جرّب صورة أخرى.');
      }
    };
    reader.readAsDataURL(file);
  };
  const [storefrontSaved, setStorefrontSaved] = useState(false);

  // Bundle offer ("N items for a fixed price" on admin-selected products)
  const [bundleEnabled, setBundleEnabled] = useState(false);
  const [bundlePrice, setBundlePrice] = useState('');
  const [bundleProductIds, setBundleProductIds] = useState([]);
  const [bundleQuantity, setBundleQuantity] = useState(3);
  const [bundleShowInPopup, setBundleShowInPopup] = useState(false);
  const toggleBundleProduct = (id) => {
    setBundleProductIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  // Load storefront settings from server once they arrive
  useEffect(() => {
    if (!adminSettings) return;
    if (heroDiscount === null && adminSettings.heroDiscountPercent !== undefined) {
      setHeroDiscount(Math.min(99, Math.max(0, Math.round(Number(adminSettings.heroDiscountPercent) || 0))));
    }
    if (adminSettings.offerPopupEnabled !== undefined) {
      setOfferPopupEnabled(adminSettings.offerPopupEnabled === true);
    }
    if (adminSettings.offerPopupText) {
      setOfferPopupText(prev => prev || adminSettings.offerPopupText);
    }
    // Load the popup image once from the server (never overwrite local edits)
    if (!popupImageLoaded && adminSettings.offerPopupImage !== undefined) {
      setOfferPopupImage(adminSettings.offerPopupImage || '');
      setPopupImageLoaded(true);
    }
    if (adminSettings.bundleOfferEnabled !== undefined) {
      setBundleEnabled(adminSettings.bundleOfferEnabled === true);
      setBundlePrice(adminSettings.bundlePrice ? String(adminSettings.bundlePrice) : '');
      setBundleProductIds(Array.isArray(adminSettings.bundleProductIds) ? adminSettings.bundleProductIds : []);
      if (adminSettings.bundleQuantity !== undefined) {
        setBundleQuantity(Math.min(10, Math.max(2, Math.round(Number(adminSettings.bundleQuantity) || 3))));
      }
      if (adminSettings.bundleShowInPopup !== undefined) {
        setBundleShowInPopup(adminSettings.bundleShowInPopup === true);
      }
    }
  }, [adminSettings, heroDiscount]);

  const handleSaveStorefrontSettings = async () => {
    const val = Math.min(99, Math.max(0, Math.round(Number(heroDiscount) || 0)));
    setHeroDiscount(val);
    const text = String(offerPopupText || '').trim().slice(0, 300);
    setOfferPopupText(text);
    const price = Math.max(0, Number(bundlePrice) || 0);
    const qty = Math.min(10, Math.max(2, Math.round(Number(bundleQuantity) || 3)));
    setBundleQuantity(qty);
    if (bundleEnabled && (price <= 0 || bundleProductIds.length === 0)) {
      alert('لتفعيل عرض «قطع بسعر ثابت» يجب كتابة سعر العرض واختيار منتج واحد على الأقل من القائمة.');
      return;
    }
    try {
      await updateAdminSettings({
        heroDiscountPercent: val,
        offerPopupEnabled: offerPopupEnabled === true,
        offerPopupText: text,
        offerPopupImage: offerPopupImage.startsWith('data:image/') ||
          /^https?:\/\//.test(offerPopupImage) || offerPopupImage.startsWith('/uploads/')
          ? offerPopupImage
          : '',
        bundleOfferEnabled: bundleEnabled === true,
        bundlePrice: price,
        bundleProductIds: bundleProductIds,
        bundleQuantity: qty,
        bundleShowInPopup: bundleShowInPopup === true
      });
      setStorefrontSaved(true);
      setTimeout(() => setStorefrontSaved(false), 4000);
    } catch (err) {
      alert(err.message || 'فشل حفظ إعدادات الواجهة');
    }
  };

  // Sync formData when server adminSettings finishes loading or updates
  useEffect(() => {
    if (adminSettings && (adminSettings.telegramBotToken || adminSettings.telegramChatId)) {
      setFormData(prev => ({
        ...prev,
        telegramBotToken: prev.telegramBotToken || adminSettings.telegramBotToken || '',
        telegramChatId: prev.telegramChatId || adminSettings.telegramChatId || '',
        adminPhone: prev.adminPhone && prev.adminPhone !== '01000000000' ? prev.adminPhone : (adminSettings.adminPhone || '01000000000'),
        notifyOnNewOrder: adminSettings.notifyOnNewOrder !== undefined ? adminSettings.notifyOnNewOrder : prev.notifyOnNewOrder,
        enableSoundAlerts: adminSettings.enableSoundAlerts !== undefined ? adminSettings.enableSoundAlerts : prev.enableSoundAlerts
      }));
    }
  }, [adminSettings]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    const val = type === 'checkbox' ? checked : value;
    setFormData(prev => {
      const updated = {
        ...prev,
        [name]: val
      };
      try {
        localStorage.setItem('souq_heba_admin_settings', JSON.stringify(updated));
      } catch (err) {}
      return updated;
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);
    setTestResult(null);
    try {
      localStorage.setItem('souq_heba_admin_settings', JSON.stringify(formData));
      await updateAdminSettings(formData);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err) {
      alert(err.message || 'فشل حفظ الإعدادات');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestChime = () => {
    playOrderNotificationSound();
    vibrateMobileDevice();
  };

  const handleTestTelegram = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      localStorage.setItem('souq_heba_admin_settings', JSON.stringify(formData));
      const res = await testAdminNotification(formData);
      setTestResult({
        success: res.results?.telegram?.ok,
        message: res.message || 'تم اختبار الإشعار'
      });
    } catch (err) {
      setTestResult({
        success: false,
        message: err.message || 'فشل إرسال الإشعار التجريبي'
      });
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="space-y-6 text-right" dir="rtl">
      {/* رأس الصفحة */}
      <div className="bg-gradient-to-r from-emerald-800 to-teal-900 text-white p-6 rounded-3xl shadow-lg relative overflow-hidden">
        <div className="relative z-10">
          <div className="flex items-center gap-2.5 mb-2">
            <span className="bg-emerald-500/30 text-emerald-200 text-xs font-bold px-3 py-1 rounded-full flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 animate-pulse text-amber-300" />
              <span>تنبيهات فورية لحظية (Real-Time)</span>
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black mb-1">
            إشعارات طلبات العملاء الفورية على هاتفك المحمول 📱
          </h2>
          <p className="text-xs sm:text-sm text-emerald-100 max-w-2xl leading-relaxed">
            عند قيام أي عميل بإتمام طلب شراء في أي محافظة بمصر، سيصلك تنبيه فوري واهتزاز وصوت رنين على هاتفك يوضح بيانات العميل، العنوان، ورقم الجوال، والمبلغ المطلوب تحصيله كاش.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* القسم 1: إشعارات المتصفح وصوت الرنين للجوال والكمبيوتر */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
              <Bell className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-base">
                ١. صوت رنين الجرس وإشعارات الشاشة (Push Notifications)
              </h3>
              <p className="text-xs text-slate-500">
                يعمل مباشرة على هاتفك أو كمبيوترك عند فتح صفحة الإدارة
              </p>
            </div>
          </div>

          <div className="space-y-4">
            {/* حالة إذن الإشعارات */}
            <div className="p-4 rounded-2xl border bg-slate-50 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-slate-700 block">حالة إشعارات شاشة الجوال:</span>
                <span className={`text-xs font-black inline-flex items-center gap-1 mt-0.5 ${
                  pushPermission === 'granted' ? 'text-emerald-700' : 'text-amber-700'
                }`}>
                  {pushPermission === 'granted' ? (
                    <>
                      <CheckCircle className="w-3.5 h-3.5" />
                      <span>مفعلة وتعمل بنجاح على هذا الجهاز</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>غير مفعلة بعد (اضغط لتفعيل الإذن)</span>
                    </>
                  )}
                </span>
              </div>

              {pushPermission !== 'granted' && (
                <button
                  type="button"
                  onClick={enablePushNotifications}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
                >
                  تفعيل الإشعارات الآن
                </button>
              )}
            </div>

            {/* زر اختبار الصوت والاهتزاز */}
            <div className="flex items-center justify-between p-4 rounded-2xl border border-slate-100 bg-white">
              <div>
                <h4 className="text-xs font-bold text-slate-800">صوت رنين الطلب والاهتزاز</h4>
                <p className="text-[11px] text-slate-400">نغمة مميزة تحاكي ماكينة الكاشير عند ورود أي طلب</p>
              </div>
              <button
                type="button"
                onClick={handleTestChime}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 text-emerald-600" />
                <span>تجربة الصوت 🔔</span>
              </button>
            </div>
          </div>
        </div>

        {/* القسم 2: إشعارات تطبيق تيليجرام على الموبايل (مجاني وفوري 100%) */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-sm space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center font-bold">
                <Send className="w-5 h-5 text-sky-600" />
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-base">
                  ٢. إشعارات تطبيق تيليجرام المباشرة (Telegram Push)
                </h3>
                <p className="text-xs text-slate-500">
                  تصلك رسالة فورية مع صوت واهتزاز على تطبيق تيليجرام بهاتفك
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowTelegramHelp(!showTelegramHelp)}
              className="text-xs text-sky-600 hover:text-sky-800 font-bold flex items-center gap-1 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>كيف أربطه في دقيقة؟</span>
            </button>
          </div>

          {/* دليل إعداد تيليجرام السريع */}
          {showTelegramHelp && (
            <div className="p-4 bg-sky-50 border border-sky-200 rounded-2xl text-xs text-slate-700 space-y-2 leading-relaxed">
              <strong className="block text-sky-900 font-black">خطوات تجهيز البوت المجاني في دقيقة:</strong>
              <ol className="list-decimal list-inside space-y-1 text-slate-600">
                <li>افتح تطبيق تيليجرام وابحث عن <strong>@BotFather</strong>.</li>
                <li>أرسل له أمر <code>/newbot</code>، واختر اسماً للبوت (مثلاً: <em>سوق هبة بوت</em>).</li>
                <li>سيعطيك رمز البوت <strong>(API Token)</strong>، انسخه وضعه في حقل "رمز بوت تيليجرام".</li>
                <li>ابحث في تيليجرام عن <strong>@userinfobot</strong> واضغط Start ليعطيك رقم الـ <strong>Id</strong> الخاص بك (Chat ID).</li>
                <li>افتح البوت الذي أنشأته واضغط <strong>Start</strong> لكي يستطيع مراسلتك.</li>
              </ol>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                رمز بوت تيليجرام (Telegram Bot Token)
              </label>
              <input
                type="text"
                name="telegramBotToken"
                placeholder="مثال: 7123456789:AAHk..."
                value={formData.telegramBotToken}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-left focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                معرف المحادثة الخاص بك (Your Chat ID)
              </label>
              <input
                type="text"
                name="telegramChatId"
                placeholder="مثال: 123456789"
                value={formData.telegramChatId}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-left focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                رقم هاتف المشرف للتواصل السريع (مصر)
              </label>
              <input
                type="text"
                name="adminPhone"
                placeholder="مثال: 01012345678"
                value={formData.adminPhone}
                onChange={handleChange}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-left focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
              />
            </div>

            {testResult && (
              <div className={`p-3 rounded-xl text-xs font-bold ${
                testResult.success
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}>
                {testResult.message}
              </div>
            )}

            {saveSuccess && (
              <div className="p-3 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                ✅ تم حفظ إعدادات الإشعارات بنجاح!
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer text-center"
              >
                {isSaving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
              </button>

              <button
                type="button"
                onClick={handleTestTelegram}
                disabled={isTesting || !formData.telegramBotToken || !formData.telegramChatId}
                className="py-3 px-4 bg-sky-500 hover:bg-sky-600 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isTesting ? 'جاري الإرسال...' : 'إرسال إشعار تجريبي لهاتفي 🚀'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* القسم 3: إعدادات واجهة المتجر (البانر + نافذة العروض المنبثقة) */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-sm space-y-5 lg:col-span-2">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="w-10 h-10 rounded-2xl bg-orange-100 text-orange-700 flex items-center justify-center font-bold">
              <Tag className="w-5 h-5 text-orange-600" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-base">
                ٣. إعدادات واجهة المتجر
              </h3>
              <p className="text-xs text-slate-500">
                نسبة خصم البانر الرئيسي ونافذة تنبيه العروض المنبثقة للعملاء
              </p>
            </div>
          </div>

          {/* نسبة الخصم في البانر */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              نسبة الخصم في البانر (%) — من 0 إلى 99
            </label>
            <input
              type="number"
              min="0"
              max="99"
              inputMode="numeric"
              value={heroDiscount === null ? 45 : heroDiscount}
              onChange={(e) => setHeroDiscount(
                e.target.value === '' ? '' : Math.min(99, Math.max(0, Number(e.target.value)))
              )}
              className="w-full sm:max-w-xs px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-600"
            />
          </div>

          {/* نافذة العرض المنبثقة */}
          <div className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-100 bg-slate-50">
            <div>
              <span className="text-xs font-bold text-slate-800 block">
                نافذة تنبيه العروض المنبثقة للعملاء
              </span>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                عند التفعيل يظهر للزوار تنبيه منبثق بالعروض مع كل تحميل للصفحة
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOfferPopupEnabled(!offerPopupEnabled)}
              title={offerPopupEnabled ? 'مفعلة — اضغط للإيقاف' : 'متوقفة — اضغط للتفعيل'}
              className={`relative w-14 h-8 rounded-full transition cursor-pointer shrink-0 ${
                offerPopupEnabled ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            >
              <span className={`absolute top-1 w-6 h-6 bg-white rounded-full shadow transition-all ${
                offerPopupEnabled ? 'right-1' : 'right-7'
              }`} />
            </button>
          </div>

          {/* نص الرسالة المنبثقة */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              نص رسالة النافذة المنبثقة
            </label>
            <textarea
              rows="2"
              value={offerPopupText}
              onChange={(e) => setOfferPopupText(e.target.value)}
              placeholder="اتركه فارغاً لاستخدام النص الافتراضي: خصومات قوية على مجموعة مختارة من المنتجات لفترة محدودة!"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-600 resize-none"
            />
          </div>

          {/* صورة النافذة المنبثقة (اختياري) */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              صورة داخل النافذة المنبثقة (اختياري)
            </label>
            {offerPopupImage ? (
              <div className="flex items-center gap-3 p-3 rounded-2xl border border-slate-200 bg-slate-50">
                <img
                  src={offerPopupImage}
                  alt="معاينة صورة النافذة المنبثقة"
                  className="w-20 h-20 object-contain rounded-xl border border-slate-200 bg-white"
                />
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] text-slate-500">
                    ستظهر الصورة أعلى رسالة العرض داخل النافذة
                  </span>
                  <button
                    type="button"
                    onClick={() => setOfferPopupImage('')}
                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-lg transition cursor-pointer w-fit"
                  >
                    إزالة الصورة
                  </button>
                </div>
              </div>
            ) : (
              <label className="flex items-center gap-2 px-4 py-3 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 hover:border-emerald-500 hover:bg-emerald-50/50 text-xs font-bold text-slate-600 transition cursor-pointer w-fit">
                <ImagePlus className="w-4 h-4 text-emerald-600" />
                <span>اختيار صورة للنافذة المنبثقة</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePopupImageSelect}
                  className="hidden"
                />
              </label>
            )}
            <span className="text-[11px] text-slate-500 block mt-1">
              تُضغط الصورة تلقائياً قبل الحفظ. اتركها فارغة لعرض أيقونة العرض الافتراضية.
            </span>
          </div>

          {/* عرض «N قطع بسعر ثابت» */}
          <div className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-100 bg-slate-50">
            <div>
              <span className="text-xs font-bold text-slate-800 block flex items-center gap-1.5">
                <Gift className="w-4 h-4 text-emerald-600" />
                عرض «{bundleQuantity} {bundleQuantity === 2 ? 'قطعتين' : 'قطع'} بسعر ثابت»
              </span>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                العميل يشتري {bundleQuantity} {bundleQuantity === 2 ? 'قطعتين' : 'قطع'} من منتجات مختلفة من المختارة أدناه بسعر العرض — يطبق تلقائياً في السلة
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBundleEnabled(!bundleEnabled)}
              title={bundleEnabled ? 'مفعل — اضغط للإيقاف' : 'متوقف — اضغط للتفعيل'}
              className={`relative w-14 h-8 rounded-full transition cursor-pointer shrink-0 ${
                bundleEnabled ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            >
              <span className={`absolute top-1 w-6 h-6 bg-white rounded-full shadow transition-all ${
                bundleEnabled ? 'right-1' : 'right-7'
              }`} />
            </button>
          </div>

          {bundleEnabled && (
            <div className="space-y-4 p-4 rounded-2xl border border-emerald-200 bg-emerald-50/50">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عدد القطع في العرض (من 2 إلى 10) *
                </label>
                <input
                  type="number"
                  min="2"
                  max="10"
                  inputMode="numeric"
                  value={bundleQuantity}
                  onChange={(e) => setBundleQuantity(
                    e.target.value === '' ? '' : Math.min(10, Math.max(2, Number(e.target.value)))
                  )}
                  className="w-full sm:max-w-xs px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  سعر العرض للـ {bundleQuantity} {bundleQuantity === 2 ? 'قطعتين' : 'قطع'} (ج.م) *
                </label>
                <input
                  type="number"
                  min="1"
                  inputMode="numeric"
                  value={bundlePrice}
                  onChange={(e) => setBundlePrice(e.target.value)}
                  placeholder="مثال: 900"
                  className="w-full sm:max-w-xs px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
                <span className="text-[11px] text-slate-500 block mt-1">
                  مثال: إذا كانت القطعة 400 ج.م وعدد القطع 3، اجعل سعر العرض 900 ج.م — العميل يوفر 300 ج.م.
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-100 bg-slate-50">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">
                    إظهار العرض داخل النافذة المنبثقة
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    يظهر شريط العرض داخل نافذة العروض المنبثقة للعملاء مع رسالتك
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setBundleShowInPopup(!bundleShowInPopup)}
                  title={bundleShowInPopup ? 'مفعل — اضغط للإيقاف' : 'متوقف — اضغط للتفعيل'}
                  className={`relative w-14 h-8 rounded-full transition cursor-pointer shrink-0 ${
                    bundleShowInPopup ? 'bg-emerald-600' : 'bg-slate-300'
                  }`}
                >
                  <span className={`absolute top-1 w-6 h-6 bg-white rounded-full shadow transition-all ${
                    bundleShowInPopup ? 'right-1' : 'right-7'
                  }`} />
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  المنتجات المشاركة في العرض * (تم اختيار {bundleProductIds.length} منتج)
                </label>
                <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
                  {products.map(p => (
                    <label
                      key={p.id}
                      className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={bundleProductIds.includes(p.id)}
                        onChange={() => toggleBundleProduct(p.id)}
                        className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                      />
                      <span className="text-xs font-bold text-slate-800 truncate flex-1">
                        {p.name}
                      </span>
                      <span className="text-[11px] text-slate-500 font-mono shrink-0">
                        {formatCurrency(p.salePrice !== null ? p.salePrice : p.price)}
                      </span>
                    </label>
                  ))}
                </div>
                <span className="text-[11px] text-slate-500 block mt-1">
                  يجب أن تكون {bundleQuantity} {bundleQuantity === 2 ? 'قطعتين' : 'قطع'} من منتجات مختلفة — منتج واحد من كل منتج من هذه القائمة.
                </span>
              </div>
            </div>
          )}

          {storefrontSaved && (
            <div className="p-3 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
              ✅ تم حفظ إعدادات الواجهة — ستظهر للعملاء فوراً!
            </div>
          )}

          <button
            type="button"
            onClick={handleSaveStorefrontSettings}
            disabled={heroDiscount === '' || heroDiscount === null}
            className="py-3 px-5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer"
          >
            حفظ إعدادات الواجهة
          </button>
        </div>
      </div>
    </div>
  );
}
