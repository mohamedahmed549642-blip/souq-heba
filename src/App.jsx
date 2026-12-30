import React from 'react';
import { AuthProvider } from './context/AuthContext';
import { ShopProvider, useShop } from './context/ShopContext';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import Storefront from './components/Storefront';
import AdminPortal from './components/admin/AdminPortal';
import ProductModal from './components/ProductModal';
import CartDrawer from './components/CartDrawer';
import CheckoutModal from './components/CheckoutModal';
import LoginModal from './components/LoginModal';
import RealtimeOrderToast from './components/RealtimeOrderToast';
import FloatingWhatsApp from './components/FloatingWhatsApp';
import LoadingScreen from './components/LoadingScreen';
import OfferPopup from './components/OfferPopup';

function ShopContent() {
  const [offerDismissed, setOfferDismissed] = React.useState(false);
  const { isAdminRoute, currentPath, selectedProductForModal, loading, setSelectedProductForModal } = useShop();

  // Admin Route (/admin) — gated by the in-app admin account login
  if (isAdminRoute) {
    return (
      <div className="min-h-screen bg-slate-950 font-sans text-slate-100 selection:bg-emerald-500 selection:text-white" dir="rtl">
        <AdminPortal />
        <RealtimeOrderToast />
        <LoginModal />
      </div>
    );
  }

  // 100% Dedicated Clean Customer Storefront (/)
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 font-sans text-slate-900 selection:bg-emerald-500 selection:text-white" dir="rtl">
      {/* Smart loading splash — covers the page until products render (first visit) */}
      <LoadingScreen />

      {/* Admin-toggled offer announcement popup (once per page load) */}
      {!offerDismissed && !currentPath.startsWith('/product/') && (
        <OfferPopup onDismiss={() => setOfferDismissed(true)} />
      )}

      <Navbar />

      <main className="flex-1 pb-6">
        <Storefront />
      </main>

      <Footer />

      {/* Floating Instant WhatsApp Concierge */}
      <FloatingWhatsApp />

      {/* Global Customer Modals */}
      {selectedProductForModal && <ProductModal key={selectedProductForModal.id} />}
      {!loading && currentPath.startsWith('/product/') && !selectedProductForModal && (
        <div role="alert" className="fixed inset-x-0 bottom-0 z-[200] bg-white p-5 shadow-xl text-center">
          تعذر عرض المنتج
          <button className="mx-4 text-orange-700 font-bold" onClick={() => setSelectedProductForModal(null)}>العودة للمتجر</button>
        </div>
      )}
      <CartDrawer />
      <CheckoutModal />
      <LoginModal />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ShopProvider>
        <ShopContent />
      </ShopProvider>
    </AuthProvider>
  );
}
