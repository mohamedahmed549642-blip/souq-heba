import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useShop } from '../context/ShopContext';

// Smart full-screen loading splash for the storefront.
// Shows only while there is nothing to display yet (first visit / hard refresh);
// background refreshes with products already on screen keep the inline grid spinner.
// Takes over seamlessly from the pure-CSS splash in index.html once React mounts.
export default function LoadingScreen() {
  const { loading, products, refreshAll } = useShop();
  const visible = loading && products.length === 0;

  const [mounted, setMounted] = useState(visible);
  const [hiding, setHiding] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  // Mount the overlay as soon as it becomes visible
  useEffect(() => {
    if (visible) {
      setMounted(true);
      setHiding(false);
    }
  }, [visible]);

  // Fade out once loading completes, then unmount
  useEffect(() => {
    if (!visible && mounted && !hiding) {
      setHiding(true);
      const t = setTimeout(() => setMounted(false), 450);
      return () => clearTimeout(t);
    }
  }, [visible, mounted, hiding]);

  // Smart messaging based on how long the visitor has been waiting
  useEffect(() => {
    if (!visible) return;
    setElapsed(0);
    const start = Date.now();
    const iv = setInterval(() => {
      setElapsed(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(iv);
  }, [visible]);

  if (!mounted) return null;

  const message = elapsed < 4
    ? 'جاري تحميل المتجر...'
    : elapsed < 10
      ? 'ثوانٍ ويكون كل شيء جاهز...'
      : 'ما زلنا نحمل منتجاتك، شكراً لصبرك...';

  return (
    <div
      dir="rtl"
      className={`fixed inset-0 z-[80] flex flex-col items-center justify-center bg-slate-50 transition-opacity duration-300 ${
        hiding ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <img
        src="/logo.png"
        alt="سوق هبة"
        className="w-20 h-20 sm:w-24 sm:h-24 rounded-3xl shadow-lg shadow-emerald-600/25 animate-[splashPulse_1.6s_ease-in-out_infinite]"
      />
      <h1 className="mt-4 text-2xl sm:text-3xl font-black text-slate-900">
        سوق <span className="text-emerald-600">هبة</span>
      </h1>
      <p className="mt-1 text-xs sm:text-sm font-bold text-slate-500">
        متجر الإلكترونيات والأجهزة الذكية
      </p>
      <RefreshCw className="mt-6 w-7 h-7 text-emerald-600 animate-spin" />
      <p className="mt-3 text-sm font-bold text-slate-600">{message}</p>
      {elapsed >= 20 && (
        <button
          onClick={() => refreshAll()}
          className="mt-4 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl shadow-md transition cursor-pointer"
        >
          إعادة المحاولة
        </button>
      )}
    </div>
  );
}