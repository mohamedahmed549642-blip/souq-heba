import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import {
  playOrderNotificationSound,
  showOrderPushNotification,
  requestPushPermission
} from '../utils/notifications';
import { useAuth } from './AuthContext';

import { productPath, productId } from '../utils/productRoute';

const ShopContext = createContext();

export function ShopProvider({ children }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([
    "الكل",
    "🔥 العروض والتخفيضات",
    "إلكترونيات وشواحن",
    "ساعات وسماعات ذكية",
    "عناية شخصية وحلاقة",
    "منتجات سيناء الطبيعية",
    "إكسسوارات وهدايا"
  ]);
  // Hero banner discount % (editable from admin settings; 45 is the fallback)
  const [heroDiscountPercent, setHeroDiscountPercent] = useState(45);
  // Offer popup (admin-toggled announcement shown to storefront visitors)
  const [offerPopup, setOfferPopup] = useState({ enabled: false, text: '', image: '' });
  // Bundle offer ("N items for a fixed price" on admin-selected products)
  const [bundleOffer, setBundleOffer] = useState({ enabled: false, productIds: [], price: 0, quantity: 3 });
  const [orders, setOrders] = useState([]);
  const [inventoryLogs, setInventoryLogs] = useState([]);
  const [stats, setStats] = useState(null);
  const [cart, setCart] = useState(() => {
    try {
      const saved = localStorage.getItem('souq_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters & UI state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('الكل');
  const [stockFilter, setStockFilter] = useState('all'); // 'all' | 'in' | 'low' | 'out'
  const [sortBy, setSortBy] = useState('featured'); // 'featured' | 'price-asc' | 'price-desc' | 'stock-asc' | 'stock-desc' | 'name'

  // Routing & URL-based views (/ vs /admin)
  const [currentPath, setCurrentPath] = useState(() => {
    return typeof window !== 'undefined' ? window.location.pathname : '/';
  });

  const navigate = (path) => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', path);
      setCurrentPath(path);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const isAdminRoute = currentPath.startsWith('/admin');

  const id = productId(currentPath);
  const selectedProductForModal = id && products.find(p => String(p.id) === id);
  const setSelectedProductForModal = (product) => {
    const { search, hash } = window.location;
    if (product) {
      history.pushState({ fromStore: true }, '', productPath(product.id) + search);
    } else if (history.state?.fromStore) {
      history.back();
      return;
    } else {
      history.replaceState(null, '', '/' + search + hash);
    }
    setCurrentPath(window.location.pathname);
  };

  // Sync PWA page title and apple-mobile-web-app-title dynamically
  useEffect(() => {
    if (selectedProductForModal) {
      document.title = selectedProductForModal.name + ' | Souq Heba';
    } else if (isAdminRoute) {
      document.title = 'إدارة سوق هبة | لوحة التحكم';
      const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
      if (appleTitle) appleTitle.setAttribute('content', 'إدارة هبة');
    } else {
      document.title = 'سوق هبة | Souq Heba - متجر الإلكترونيات والأجهزة الذكية';
      const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
      if (appleTitle) appleTitle.setAttribute('content', 'سوق هبة');
    }
  }, [isAdminRoute, selectedProductForModal]);

  // Modals & Panels
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isTrackingOpen, setIsTrackingOpen] = useState(false);

  // Admin authentication comes from the in-app account login (AuthContext):
  // the admin is whoever is signed in with the admin email account,
  // and the customer-service account also gets portal access (Orders tab only)
  const { isAdminUser, isCsUser } = useAuth();
  const isAdminAuthenticated = isAdminUser || isCsUser;
  const [currentAdminTab, setCurrentAdminTab] = useState('dashboard'); // 'dashboard' | 'inventory' | 'products' | 'orders'


  // Real-Time Mobile & Push Notifications State
  const [adminSettings, setAdminSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('souq_heba_admin_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          adminPhone: parsed.adminPhone && parsed.adminPhone !== '01000000000' ? parsed.adminPhone : '01099298496',
          telegramBotToken: parsed.telegramBotToken || '',
          telegramChatId: parsed.telegramChatId || '',
          notifyOnNewOrder: parsed.notifyOnNewOrder !== false,
          enableSoundAlerts: parsed.enableSoundAlerts !== false
        };
      }
    } catch (e) {
      console.warn("Could not read admin settings from localStorage:", e);
    }
    return {
      adminPhone: '01099298496',
      telegramBotToken: '',
      telegramChatId: '',
      notifyOnNewOrder: true,
      enableSoundAlerts: true
    };
  });
  const [realtimeOrderAlert, setRealtimeOrderAlert] = useState(null);
  const [pushPermission, setPushPermission] = useState(() => {
    return typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';
  });

  const knownOrderIdsRef = useRef(new Set());
  const initialLoadDoneRef = useRef(false);

  // Save cart changes to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('souq_cart', JSON.stringify(cart));
    } catch (e) {
      console.error("Cart save error:", e);
    }
  }, [cart]);

  // Fetch initial data from server
  const fetchProducts = async () => {
    try {
      const res = await fetch('/api/products');
      if (!res.ok) throw new Error('فشل جلب المنتجات');
      const data = await res.json();
      setProducts(data.products || []);
      console.log('Products loaded:', (data.products || []).length);
    } catch (err) {
      console.warn("API unavailable, fallback", err);
    } finally {
      // CRITICAL: always clear the storefront loading state,
      // otherwise the products grid stays on the spinner forever
      setLoading(false);
    }
  };

  const fetchOrders = async (isPolling = false) => {
    try {
      const res = await fetch('/api/orders');
      if (!res.ok) throw new Error('فشل جلب الطلبات');
      const data = await res.json();
      const fetchedOrders = data.orders || [];
      setOrders(fetchedOrders);

      // Real-time detection of new incoming orders (STRICTLY for authenticated Admin only)
      if (isAdminRoute && isAdminAuthenticated && initialLoadDoneRef.current && isPolling) {
        const newlyArrived = fetchedOrders.filter(o => !knownOrderIdsRef.current.has(o.id));
        if (newlyArrived.length > 0) {
          const newest = newlyArrived[0];
          setRealtimeOrderAlert(newest);
          showOrderPushNotification(newest);
          newlyArrived.forEach(o => knownOrderIdsRef.current.add(o.id));
        }
      } else {
        fetchedOrders.forEach(o => knownOrderIdsRef.current.add(o.id));
        initialLoadDoneRef.current = true;
      }
    } catch (err) {
      console.warn("API orders error", err);
    }
  };

  const fetchAdminSettings = async () => {
    try {
      const res = await fetch('/api/admin/settings');
      if (res.ok) {
        const data = await res.json();
        if (data.settings) {
          setAdminSettings(prev => {
            // Merge with local state to ensure Telegram Bot Token and Chat ID are NEVER lost
            const merged = {
              ...prev,
              ...data.settings,
              telegramBotToken: data.settings.telegramBotToken || prev.telegramBotToken || '',
              telegramChatId: data.settings.telegramChatId || prev.telegramChatId || ''
            };
            try {
              localStorage.setItem('souq_heba_admin_settings', JSON.stringify(merged));
            } catch (e) {}

            // If server lacked credentials but localStorage has them, auto-sync them to Firestore
            if ((!data.settings.telegramBotToken && merged.telegramBotToken) ||
                (!data.settings.telegramChatId && merged.telegramChatId)) {
              updateAdminSettings(merged).catch(() => {});
            }
            return merged;
          });
        }
      }
    } catch (err) {
      console.warn("Admin settings fetch error:", err);
    }
  };

  const updateAdminSettings = async (updates) => {
    try {
      // Save immediately to localStorage so configs are never lost even across sessions
      setAdminSettings(prev => {
        const merged = { ...prev, ...updates };
        try {
          localStorage.setItem('souq_heba_admin_settings', JSON.stringify(merged));
        } catch (e) {}
        return merged;
      });

      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (data.settings) {
        setAdminSettings(prev => {
          const merged = {
            ...prev,
            ...data.settings,
            telegramBotToken: data.settings.telegramBotToken || prev.telegramBotToken || '',
            telegramChatId: data.settings.telegramChatId || prev.telegramChatId || ''
          };
          try {
            localStorage.setItem('souq_heba_admin_settings', JSON.stringify(merged));
          } catch (e) {}
          return merged;
        });
      }
      return data;
    } catch (err) {
      throw err;
    }
  };

  const testAdminNotification = async (customConfig) => {
    try {
      const res = await fetch('/api/admin/test-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(customConfig || adminSettings)
      });
      return await res.json();
    } catch (err) {
      throw err;
    }
  };

  const enablePushNotifications = async () => {
    const res = await requestPushPermission();
    setPushPermission(res);
    if (res === 'granted') {
      playOrderNotificationSound();
    }
    return res;
  };

  const dismissRealtimeOrderAlert = () => {
    setRealtimeOrderAlert(null);
  };

  const fetchStats = async () => {
    try {
      const res = await fetch('/api/stats');
      if (!res.ok) throw new Error('فشل جلب الإحصائيات');
      const data = await res.json();
      setStats(data.stats || null);
    } catch (err) {
      console.warn("API stats error", err);
    }
  };

  const fetchInventoryLogs = async () => {
    try {
      const res = await fetch('/api/inventory/logs');
      if (!res.ok) throw new Error('فشل جلب سجل المخزون');
      const data = await res.json();
      setInventoryLogs(data.logs || []);
    } catch (err) {
      console.warn("API inventory logs error", err);
    }
  };

  const fetchCategories = async () => {
    try {
      const res = await fetch('/api/categories');
      if (!res.ok) throw new Error('فشل جلب الأقسام');
      const data = await res.json();
      if (data.success && Array.isArray(data.categories)) {
        const realCategories = data.categories.filter(c => c !== 'جميع الأقسام' && c !== 'الكل');
        setCategories(['الكل', '🔥 العروض والتخفيضات', ...realCategories]);
      }
    } catch (err) {
      console.warn('API categories error', err);
    }
  };

  // Fetch storefront-safe display settings (hero banner discount % + offer popup)
  const fetchStorefrontSettings = async () => {
    try {
      const res = await fetch('/api/settings');
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Number.isFinite(data.heroDiscountPercent)) {
        setHeroDiscountPercent(data.heroDiscountPercent);
      }
      if (data.success && typeof data.offerPopupEnabled === 'boolean') {
        setOfferPopup({
          enabled: data.offerPopupEnabled,
          text: data.offerPopupText || '',
          image: typeof data.offerPopupImage === 'string' ? data.offerPopupImage : ''
        });
      }
      if (data.success && typeof data.bundleOfferEnabled === 'boolean') {
        setBundleOffer({
          enabled: data.bundleOfferEnabled,
          productIds: Array.isArray(data.bundleProductIds) ? data.bundleProductIds : [],
          price: Number(data.bundlePrice) || 0,
          quantity: Number(data.bundleQuantity) || 3,
          showInPopup: data.bundleShowInPopup === true
        });
      }
    } catch (err) {
      console.warn('API settings error', err);
    }
  };

  const addCategory = async (name) => {
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      alert('يرجى إدخال اسم القسم / الفئة الجديدة.');
      return null;
    }
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'فشل إضافة القسم / الفئة الجديدة.');
      }
      console.log('Category created on server:', data.category);
      setCategories(prev => prev.includes(data.category) ? prev : [...prev, data.category]);
      return data.category;
    } catch (err) {
      console.error('Add category error:', err);
      alert(err.message);
      return null;
    }
  };

  const removeCategory = async (name) => {
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      alert('يرجى اختيار القسم / الفئة المراد حذفه.');
      return false;
    }
    try {
      const res = await fetch('/api/categories', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'فشل حذف القسم / الفئة.');
      }
      console.log('Category removed on server:', data.category);
      const realCategories = (data.categories || []).filter(c => c !== 'جميع الأقسام' && c !== 'الكل');
      setCategories(['الكل', '🔥 العروض والتخفيضات', ...realCategories]);
      return true;
    } catch (err) {
      console.error('Remove category error', err);
      alert(err.message);
      return false;
    }
  };

  const refreshAll = async () => {
    setLoading(true);
    await Promise.allSettled([
      fetchProducts(),
      fetchOrders(),
      fetchStats(),
      fetchInventoryLogs()
    ]);
    setLoading(false);
  };

  useEffect(() => {
    // Always fetch products and categories for all visitors
    fetchProducts();
    fetchCategories();
    fetchStorefrontSettings();

    // STRICT PRIVACY & ISOLATION: Only poll orders & stats if on Admin Route and Authenticated
    if (isAdminRoute && isAdminAuthenticated) {
      fetchOrders();
      fetchStats();
      fetchInventoryLogs();
      fetchAdminSettings();

      const pollInterval = setInterval(() => {
        fetchOrders(true);
        fetchStats();
      }, 4000);

      return () => clearInterval(pollInterval);
    }
  }, [isAdminRoute, isAdminAuthenticated]);

  // --- CART OPERATIONS ---
  const addToCart = (product, quantity = 1) => {
    if (product.stock <= 0) {
      alert(`عذراً، المنتج "${product.name}" نفد من المخزون حالياً.`);
      return false;
    }

    setCart(prevCart => {
      const existing = prevCart.find(item => item.id === product.id);
      if (existing) {
        const newQty = existing.quantity + quantity;
        if (newQty > product.stock) {
          alert(`لا يمكن إضافة المزيد. أقصى كمية متوفرة في المخزون للمنتج "${product.name}" هي ${product.stock} قطع.`);
          return prevCart.map(item =>
            item.id === product.id ? { ...item, quantity: product.stock } : item
          );
        }
        return prevCart.map(item =>
          item.id === product.id ? { ...item, quantity: newQty } : item
        );
      } else {
        const addedQty = Math.min(quantity, product.stock);
        return [...prevCart, { ...product, quantity: addedQty }];
      }
    });

    return true;
  };

  const updateCartQuantity = (productId, quantity) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;

    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }

    if (quantity > product.stock) {
      alert(`عذراً، متوفر فقط ${product.stock} قطع في المخزون.`);
      quantity = product.stock;
    }

    setCart(prev => prev.map(item =>
      item.id === productId ? { ...item, quantity } : item
    ));
  };

  const removeFromCart = (productId) => {
    setCart(prev => prev.filter(item => item.id !== productId));
  };

  const clearCart = () => {
    setCart([]);
  };

  // --- ORDER PLACEMENT (CHECKOUT) ---
  const placeOrder = async (orderPayload) => {
    try {
      const payloadWithSettings = {
        ...orderPayload,
        adminTelegramToken: adminSettings?.telegramBotToken || '',
        adminTelegramChatId: adminSettings?.telegramChatId || ''
      };

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadWithSettings)
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'فشل إتمام الطلب');
      }

      clearCart();
      if (isAdminRoute && isAdminAuthenticated) {
        await refreshAll();
      } else {
        await fetchProducts();
      }
      return data.order;
    } catch (err) {
      throw err;
    }
  };

  // --- ADMIN ACTIONS: PRODUCT MANAGEMENT ---
  const addProduct = async (productData) => {
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productData)
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'فشل إضافة المنتج');
      await refreshAll();
      return data.product;
    } catch (err) {
      throw err;
    }
  };

  const updateProduct = async (id, productData) => {
    try {
      const res = await fetch(`/api/products/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productData)
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'فشل تحديث المنتج');
      await refreshAll();
      return data.product;
    } catch (err) {
      throw err;
    }
  };

  const deleteProduct = async (id) => {
    try {
      const res = await fetch(`/api/products/${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'فشل حذف المنتج');
      // Remove it from local state immediately so the UI updates without waiting for the refetch
      setProducts(prev => prev.filter(p => p.id !== id));
      await refreshAll();
      return true;
    } catch (err) {
      throw err;
    }
  };

  // --- ADMIN ACTIONS: STOCK ADJUSTMENT & TRACKING ---
  const adjustStock = async (productId, change, reason = "توريد يدوي", note = "") => {
    try {
      const res = await fetch(`/api/products/${productId}/stock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ change, reason, note })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'فشل تحديث المخزون');
      await refreshAll();
      return data;
    } catch (err) {
      throw err;
    }
  };

  // --- ADMIN ACTIONS: ORDERS ---
  const updateOrderStatus = async (orderId, status, restock = false) => {
    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, restock })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'فشل تحديث حالة الطلب');
      await refreshAll();
      return data.order;
    } catch (err) {
      throw err;
    }
  };

  const resetDemoData = async () => {
    try {
      const res = await fetch('/api/admin/reset', { method: 'POST' });
      const data = await res.json();
      if (!data.success) throw new Error('فشلت إعادة تعيين البيانات');
      await refreshAll();
      return true;
    } catch (err) {
      throw err;
    }
  };

  // --- ADMIN AUTHENTICATION ---
  // Admin login/logout now go through the in-app account login (AuthContext).
  // The old shared-password flow was removed: whoever signs in with the admin
  // email account gets admin access, everyone else is a regular customer.

  const openAdminPortal = () => {
    navigate('/admin');
  };

  // Scroll smoothly to products section
  const scrollToProducts = () => {
    if (typeof window !== 'undefined') {
      const el = document.getElementById('products-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 480, behavior: 'smooth' });
      }
    }
  };

  // Show deals and scroll
  const showDeals = () => {
    setSelectedCategory('🔥 العروض والتخفيضات');
    setStockFilter('all');
    setTimeout(() => {
      scrollToProducts();
    }, 50);
  };

  // Select category and scroll to products
  const selectCategoryAndScroll = (categoryName) => {
    setSelectedCategory(categoryName);
    setTimeout(() => {
      scrollToProducts();
    }, 50);
  };

  // Derived filtered & sorted products
  const filteredProducts = products.filter(p => {
    // 1. Category / Deals filtering
    const isAll = !selectedCategory || selectedCategory === 'الكل' || selectedCategory === 'جميع الأقسام';
    if (!isAll) {
      if (selectedCategory === '🔥 العروض والتخفيضات' || selectedCategory === 'العروض' || selectedCategory === 'العروض والتخفيضات') {
        if (!p.salePrice || Number(p.salePrice) >= Number(p.price)) {
          return false;
        }
      } else {
        const prodCat = (p.category || '').toLowerCase().trim();
        const selCat = selectedCategory.toLowerCase().trim();
        const catMatch = prodCat === selCat;
        const partialMatch = selCat.includes(prodCat) || prodCat.includes(selCat);
        if (!catMatch && !partialMatch) {
          return false;
        }
      }
    }

    // 2. Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const match =
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.nameEn && p.nameEn.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.description && p.description.toLowerCase().includes(q));
      if (!match) return false;
    }

    // 3. Stock filter: 'all' | 'in' | 'low' | 'out'
    if (stockFilter === 'in' && Number(p.stock) <= 0) return false;
    if (stockFilter === 'low' && (Number(p.stock) <= 0 || Number(p.stock) > Number(p.lowStockThreshold || 5))) return false;
    if (stockFilter === 'out' && Number(p.stock) > 0) return false;

    return true;
  }).sort((a, b) => {
    const priceA = a.salePrice !== null ? a.salePrice : a.price;
    const priceB = b.salePrice !== null ? b.salePrice : b.price;

    if (sortBy === 'price-asc') return priceA - priceB;
    if (sortBy === 'price-desc') return priceB - priceA;
    if (sortBy === 'stock-asc') return a.stock - b.stock;
    if (sortBy === 'stock-desc') return b.stock - a.stock;
    if (sortBy === 'name') return a.name.localeCompare(b.name, 'ar');
    return 0;
  });

  const cartTotalItems = cart.reduce((acc, item) => acc + item.quantity, 0);
  const cartSubtotal = cart.reduce((acc, item) => {
    const price = item.salePrice !== null ? item.salePrice : item.price;
    return acc + price * item.quantity;
  }, 0);

  const lowStockCount = products.filter(p => p.stock > 0 && p.stock <= p.lowStockThreshold).length;
  const outOfStockCount = products.filter(p => p.stock === 0).length;

  return (
    <ShopContext.Provider
      value={{
        products,
        filteredProducts,
        categories,
        orders,
        inventoryLogs,
        stats,
        cart,
        cartTotalItems,
        cartSubtotal,
        lowStockCount,
        outOfStockCount,
        loading,
        error,
        searchQuery,
        setSearchQuery,
        selectedCategory,
        setSelectedCategory,
        scrollToProducts,
        showDeals,
        selectCategoryAndScroll,
        stockFilter,
        setStockFilter,
        sortBy,
        setSortBy,
        currentPath,
        navigate,
        isAdminRoute,
        isCartOpen,
        setIsCartOpen,
        isCheckoutOpen,
        setIsCheckoutOpen,
        isTrackingOpen,
        setIsTrackingOpen,
        isAdminAuthenticated,
        openAdminPortal,
        currentAdminTab,
        setCurrentAdminTab,
        selectedProductForModal,
        setSelectedProductForModal,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        placeOrder,
        addCategory,
        removeCategory,
        heroDiscountPercent,
        offerPopup,
        bundleOffer,
        fetchCategories,
        addProduct,
        updateProduct,
        deleteProduct,
        adjustStock,
        updateOrderStatus,
        resetDemoData,
        refreshAll,
        adminSettings,
        updateAdminSettings,
        testAdminNotification,
        realtimeOrderAlert,
        dismissRealtimeOrderAlert,
        pushPermission,
        enablePushNotifications
      }}
    >
      {children}
    </ShopContext.Provider>
  );
}

export function useShop() {
  const context = useContext(ShopContext);
  if (!context) {
    throw new Error('useShop must be used within a ShopProvider');
  }
  return context;
}
