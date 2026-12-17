import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getDoc, listDocs, setDoc, deleteDoc } from './firestore-rest.js';
import { DEFAULT_PRODUCTS, CATEGORIES } from './data/defaultProducts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'store.json');

// Firestore (souq-heba-eu, EU region) is accessed via ./firestore-rest.js —
// plain HTTPS REST calls. The firebase-js-sdk's gRPC transport intermittently
// fails its TLS handshake on Vercel and silently breaks sync ("client is
// offline"); REST has no channel state and is fully reliable in serverless.

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function getInitialData() {
  return {
    products: [...DEFAULT_PRODUCTS],
    orders: [],
    inventoryLogs: [],
    settings: {
      adminPhone: "01000000000",
      telegramBotToken: "",
      telegramChatId: "",
      notifyOnNewOrder: true,
      enableSoundAlerts: true
    },
    categories: CATEGORIES.filter(c => c !== 'جميع الأقسام')
  };
}

class StoreDatabase {
  constructor() {
    this.data = this.read();
    this.lastSync = 0;
    this.syncFromFirestore();
  }

  async syncFromFirestore() {
    try {
      // 1. Sync Orders from Cloud Firestore
      // (always overwrite — Firestore is the source of truth, including when empty,
      //  otherwise deletions made on another lambda instance would never clear)
      this.data.orders = await listDocs('orders', 'createdAt desc');

      // 2. Sync Products from Cloud Firestore
      this.data.products = await listDocs('products');

      // 3. Sync Settings from Cloud Firestore
      const settings = await getDoc('settings', 'admin');
      if (settings) {
        this.data.settings = { ...this.data.settings, ...settings };
      }

      // 4. Sync Categories from Cloud Firestore
      const categories = await getDoc('categories', 'list');
      if (categories && Array.isArray(categories.items)) {
        this.data.categories = categories.items;
        // The list doc exists in Firestore — an intentionally empty list
        // must NOT fall back to the seeded defaults (admin deleted them all)
        this.categoriesFromCloud = true;
      }

      this.lastSync = Date.now();
      this.write(this.data);
    } catch (e) {
      console.warn("Firestore sync warning:", e.message);
    }
  }

  async ensureSync() {
    if (Date.now() - this.lastSync > 3000) {
      await this.syncFromFirestore();
    }
  }

  read() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        return JSON.parse(raw);
      }
    } catch (e) {
      console.error("Error reading database, resetting to initial defaults:", e);
    }
    const initial = getInitialData();
    this.write(initial);
    return initial;
  }

  write(data) {
    this.data = data;
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
    } catch (e) {
      // In read-only serverless filesystems (e.g. Vercel), catch write errors gracefully
    }
  }

  // --- PRODUCTS ---
  async getProducts() {
    await this.ensureSync();
    return this.data.products;
  }

  async getProductById(id) {
    await this.ensureSync();
    return this.data.products.find(p => p.id === id);
  }

  async addProduct(product) {
    await this.ensureSync();
    const id = "prod-" + Date.now();
    // Multi-image gallery: images[] holds all photos, image is the main (first) one
    const images = Array.isArray(product.images) && product.images.length
      ? product.images.filter(Boolean)
      : (product.image ? [product.image] : []);
    const newProduct = {
      id,
      sku: product.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
      name: product.name,
      nameEn: product.nameEn || "",
      category: product.category || "عام",
      price: parseFloat(product.price) || 0,
      salePrice: product.salePrice ? parseFloat(product.salePrice) : null,
      costPrice: product.costPrice ? parseFloat(product.costPrice) : parseFloat(product.price) * 0.5,
      stock: parseInt(product.stock, 10) || 0,
      lowStockThreshold: parseInt(product.lowStockThreshold, 10) || 5,
      rating: 5.0,
      reviewsCount: 1,
      description: product.description || "",
      image: images[0] || product.image || "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80",
      images,
      status: product.status || "active",
      shippingType: product.shippingType === 'free' ? 'free' : 'paid',
      createdAt: new Date().toISOString()
    };

    this.data.products.unshift(newProduct);

    // Log initial stock creation
    if (newProduct.stock > 0) {
      this.addInventoryLog({
        productId: newProduct.id,
        productName: newProduct.name,
        sku: newProduct.sku,
        type: "توريد",
        change: newProduct.stock,
        previousStock: 0,
        newStock: newProduct.stock,
        reason: "توريد ابتدائي مع إضافة المنتج الجديد"
      });
    }

    this.write(this.data);
    try {
      await setDoc('products', newProduct.id, newProduct);
    } catch (e) {
      console.warn("Firestore addProduct error:", e.message);
    }
    return newProduct;
  }

  async updateProduct(id, updates) {
    await this.ensureSync();
    const index = this.data.products.findIndex(p => p.id === id);
    if (index === -1) return null;

    const current = this.data.products[index];
    const prevStock = current.stock;
    const newStock = updates.stock !== undefined ? parseInt(updates.stock, 10) : prevStock;

    const updated = {
      ...current,
      ...updates,
      price: updates.price !== undefined ? parseFloat(updates.price) : current.price,
      salePrice: updates.salePrice !== undefined ? (updates.salePrice ? parseFloat(updates.salePrice) : null) : current.salePrice,
      costPrice: updates.costPrice !== undefined ? parseFloat(updates.costPrice) : current.costPrice,
      stock: newStock,
      lowStockThreshold: updates.lowStockThreshold !== undefined ? parseInt(updates.lowStockThreshold, 10) : current.lowStockThreshold,
      shippingType: updates.shippingType !== undefined
        ? (updates.shippingType === 'free' ? 'free' : 'paid')
        : (current.shippingType || 'paid'),
      updatedAt: new Date().toISOString()
    };

    // Multi-image gallery support: normalize images array and keep main image in sync
    if (updates.images !== undefined) {
      const images = Array.isArray(updates.images) ? updates.images.filter(Boolean) : [];
      updated.images = images;
      if (images.length > 0) {
        updated.image = images[0];
      }
    }

    this.data.products[index] = updated;

    // If stock changed directly via product edit form, log it
    if (newStock !== prevStock) {
      const diff = newStock - prevStock;
      this.addInventoryLog({
        productId: id,
        productName: updated.name,
        sku: updated.sku,
        type: diff > 0 ? "توريد" : "تعديل",
        change: diff,
        previousStock: prevStock,
        newStock: newStock,
        reason: updates.stockChangeReason || "تعديل يدوي للمخزون من لوحة الإدارة"
      });
    }

    this.write(this.data);
    try {
      await setDoc('products', updated.id, updated);
    } catch (e) {
      console.warn("Firestore updateProduct error:", e.message);
    }
    return updated;
  }

  async deleteProduct(id) {
    await this.ensureSync();
    const index = this.data.products.findIndex(p => p.id === id);
    if (index === -1) return false;
    const removed = this.data.products.splice(index, 1)[0];
    this.addInventoryLog({
      productId: id,
      productName: removed.name,
      sku: removed.sku,
      type: "حذف",
      change: -removed.stock,
      previousStock: removed.stock,
      newStock: 0,
      reason: "حذف المنتج من الكتالوج بواسطة الإدارة"
    });
    this.write(this.data);
    try {
      await deleteDoc('products', id);
    } catch (e) {
      console.warn("Firestore deleteProduct error:", e.message);
    }
    return true;
  }

  // --- STOCK TRACKING & ADJUSTMENT ---
  async adjustStock(productId, change, reason = "تعديل يدوي", note = "") {
    await this.ensureSync();
    const product = this.data.products.find(p => p.id === productId);
    if (!product) {
      throw new Error("المنتج غير موجود");
    }

    const previousStock = product.stock;
    const newStock = Math.max(0, previousStock + parseInt(change, 10));

    product.stock = newStock;
    product.updatedAt = new Date().toISOString();

    const log = this.addInventoryLog({
      productId,
      productName: product.name,
      sku: product.sku,
      type: change > 0 ? "توريد" : "تعديل",
      change: parseInt(change, 10),
      previousStock,
      newStock,
      reason: note ? `${reason}: ${note}` : reason
    });

    this.write(this.data);
    try {
      await setDoc('products', product.id, product);
    } catch (e) {
      console.warn("Firestore adjustStock error:", e.message);
    }
    return { product, log };
  }

  addInventoryLog({ productId, productName, sku, type, change, previousStock, newStock, reason }) {
    const log = {
      id: "log-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      productId,
      productName,
      sku,
      type,
      change,
      previousStock,
      newStock,
      reason,
      timestamp: new Date().toISOString()
    };
    if (!this.data.inventoryLogs) {
      this.data.inventoryLogs = [];
    }
    this.data.inventoryLogs.unshift(log);
    if (this.data.inventoryLogs.length > 500) {
      this.data.inventoryLogs = this.data.inventoryLogs.slice(0, 500);
    }
    return log;
  }

  getInventoryLogs(limit = 100) {
    return (this.data.inventoryLogs || []).slice(0, limit);
  }

  // --- ORDERS & CHECKOUT WITH AUTOMATIC STOCK DECREMENT ---

  // Shipping fees (source of truth — mirrors src/data/egyptGovernorates.js):
  // 90 EGP for most of Egypt, 120 EGP for Upper Egypt / Red Sea / Sinai zones.
  // Substring keys so variants like "البحر الأحمر (الغردقة)" still match.
  static SHIPPING_STANDARD = 90;
  static SHIPPING_REMOTE = 120;
  static REMOTE_GOVERNORATE_KEYS = ['فيوم', 'بني سويف', 'منيا', 'أسيوط', 'سوهاج', 'قنا', 'أقصر', 'أسوان', 'بحر أحمر', 'سيناء'];

  async createOrder(orderData) {
    await this.ensureSync();
    const { customer, items, paymentMethod, notes } = orderData;
    // Discounts are computed server-side only (bundle offer) — a client's
    // discount value is never trusted, mirroring the tamper-proof shipping fee.
    const discount = 0;

    if (!items || !items.length) {
      throw new Error("لا يمكن إتمام طلب فارغ بدون منتجات");
    }

    // Stock verification
    for (const item of items) {
      const product = this.data.products.find(p => p.id === item.id);
      if (!product) {
        throw new Error(`المنتج "${item.name}" لم يعد متوفراً في المتجر.`);
      }
      if (product.stock < item.quantity) {
        throw new Error(`المخزون غير كافٍ للمنتج "${product.name}". المتوفر حالياً: ${product.stock} فقط.`);
      }
    }

    let subtotal = 0;
    const processedItems = items.map(item => {
      const product = this.data.products.find(p => p.id === item.id);
      const effectivePrice = product.salePrice !== null ? product.salePrice : product.price;
      const lineTotal = effectivePrice * item.quantity;
      subtotal += lineTotal;
      return {
        id: product.id,
        sku: product.sku,
        name: product.name,
        price: effectivePrice,
        quantity: item.quantity,
        image: product.image,
        lineTotal
      };
    });

    // --- Shipping fee (server-side source of truth) ---
    // The client's shipping value is ignored: the fee is always recomputed here
    // from the chosen governorate and the products' delivery settings.
    // 90 EGP for most of Egypt, 120 EGP for Upper Egypt / Red Sea / Sinai.
    // Orders containing ONLY free-delivery products ship for free.
    const governorate = orderData.governorate || customer.governorate || customer.city || "";
    const allFreeShipping = processedItems.every(line => {
      const p = this.data.products.find(pr => pr.id === line.id);
      return p && p.shippingType === 'free';
    });
    const shipping = allFreeShipping
      ? 0
      : (StoreDatabase.REMOTE_GOVERNORATE_KEYS.some(key => governorate.includes(key))
          ? StoreDatabase.SHIPPING_REMOTE
          : StoreDatabase.SHIPPING_STANDARD);

    // --- Bundle offer discount (server-side source of truth) ---
    // "N items for a fixed price" on admin-selected participating products
    // (mirrors src/utils/bundleOffer.js). Bundles form from the most
    // expensive qualifying units; a bundle only applies when it is cheaper
    // than the units' normal sum (guards against misconfigured prices).
    const settings = this.data.settings || {};
    let bundleDiscount = 0;
    const bundleQty = Math.max(2, Math.round(Number(settings.bundleQuantity) || 3));
    const bundlePrice = Number(settings.bundlePrice) || 0;
    const bundleIds = Array.isArray(settings.bundleProductIds) ? settings.bundleProductIds : [];
    if (settings.bundleOfferEnabled === true && bundlePrice > 0 && bundleIds.length > 0) {
      // "N DIFFERENT products for a fixed price" (mirrors
      // src/utils/bundleOffer.js). Each bundle takes one unit each from
      // bundleQty distinct participating products — multiple units of the
      // same product never pair together. Greedy by largest remaining
      // count (ties → higher unit price) maximizes bundle count and
      // savings; a bundle only applies when cheaper than the units' sum.
      const poolMap = new Map();
      for (const line of processedItems) {
        if (!bundleIds.includes(line.id) || line.quantity <= 0) continue;
        const entry = poolMap.get(line.id) || { count: 0, unitPrice: line.price };
        entry.count += line.quantity;
        poolMap.set(line.id, entry);
      }
      const pool = [...poolMap.values()];
      for (;;) {
        const avail = pool.filter(p => p.count > 0)
          .sort((a, b) => b.count - a.count || b.unitPrice - a.unitPrice);
        if (avail.length < bundleQty) break;
        const setSum = avail.slice(0, bundleQty).reduce((s, p) => s + p.unitPrice, 0);
        for (let i = 0; i < bundleQty; i++) avail[i].count--;
        if (bundlePrice < setSum) bundleDiscount += setSum - bundlePrice;
      }
    }

    const total = Math.max(0, subtotal - discount - bundleDiscount + shipping);
    const orderId = "ORD-" + Math.floor(1000 + Math.random() * 9000);
    const trackingNumber = "SH-2026-" + Math.floor(1000 + Math.random() * 9000);

    // Decrement stock & record audit logs
    for (const item of processedItems) {
      const product = this.data.products.find(p => p.id === item.id);
      if (product) {
        const prevStock = product.stock;
        product.stock -= item.quantity;

        this.addInventoryLog({
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          type: "بيع",
          change: -item.quantity,
          previousStock: prevStock,
          newStock: product.stock,
          reason: `طلب شراء جديد #${orderId} (${customer.name})`
        });
      }
    }

    const order = {
      id: orderId,
      trackingNumber,
      customer,
      governorate,
      items: processedItems,
      subtotal,
      discount,
      bundleDiscount,
      shipping,
      total,
      paymentMethod: paymentMethod || "الدفع عند الاستلام",
      status: "قيد الانتظار",
      notes: notes || "",
      createdAt: new Date().toISOString()
    };

    if (!this.data.orders) {
      this.data.orders = [];
    }
    this.data.orders.unshift(order);
    this.write(this.data);

    // Sync to Cloud Firestore and AWAIT completion so Vercel doesn't freeze the process
    try {
      await setDoc('orders', order.id, order);
      for (const item of processedItems) {
        const prod = this.data.products.find(p => p.id === item.id);
        if (prod) {
          await setDoc('products', prod.id, prod);
        }
      }
    } catch (err) {
      console.warn("Firestore order write warning:", err.message);
    }

    return order;
  }

  async getOrders() {
    await this.ensureSync();
    return this.data.orders || [];
  }

  async getOrderById(id) {
    await this.ensureSync();
    return (this.data.orders || []).find(o => o.id === id || o.trackingNumber === id);
  }

  async updateOrderStatus(orderId, status, restock = false) {
    await this.ensureSync();
    const order = (this.data.orders || []).find(o => o.id === orderId);
    if (!order) return null;

    const oldStatus = order.status;
    order.status = status;
    order.updatedAt = new Date().toISOString();

    // Restock if cancelled
    if (status.includes("ملغي") && !oldStatus.includes("ملغي") && restock) {
      for (const item of order.items) {
        const product = this.data.products.find(p => p.id === item.id);
        if (product) {
          const prevStock = product.stock;
          product.stock += item.quantity;
          this.addInventoryLog({
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            type: "توريد",
            change: item.quantity,
            previousStock: prevStock,
            newStock: product.stock,
            reason: `إلغاء الطلب وإعادة القطع للمخزون #${order.id}`
          });
          try {
            await setDoc('products', product.id, product);
          } catch (e) {}
        }
      }
    }

    this.write(this.data);
    try {
      await setDoc('orders', order.id, order);
    } catch (e) {
      console.warn("Firestore updateOrderStatus error:", e.message);
    }
    return order;
  }

  async getStats() {
    await this.ensureSync();
    const products = this.data.products || [];
    const orders = this.data.orders || [];
    const logs = this.data.inventoryLogs || [];

    const totalProducts = products.length;
    const lowStockProducts = products.filter(p => p.stock > 0 && p.stock <= p.lowStockThreshold);
    const outOfStockProducts = products.filter(p => p.stock === 0);
    const inStockProducts = products.filter(p => p.stock > p.lowStockThreshold);

    const totalInventoryUnits = products.reduce((acc, p) => acc + (p.stock || 0), 0);
    const totalInventoryAssetValue = products.reduce((acc, p) => acc + ((p.stock || 0) * (p.costPrice || p.price * 0.5)), 0);
    const totalRetailPotentialValue = products.reduce((acc, p) => acc + ((p.stock || 0) * (p.salePrice || p.price)), 0);

    const completedOrders = orders.filter(o => !o.status?.includes("ملغي"));
    const totalRevenue = completedOrders.reduce((acc, o) => acc + (Number(o.total) || 0), 0);
    const pendingOrders = orders.filter(o => o.status === "قيد الانتظار" || o.status === "قيد التجهيز").length;

    return {
      totalRevenue,
      totalOrders: orders.length,
      pendingOrders,
      totalProducts,
      totalInventoryUnits,
      totalInventoryAssetValue,
      totalRetailPotentialValue,
      lowStockCount: lowStockProducts.length,
      outOfStockCount: outOfStockProducts.length,
      inStockCount: inStockProducts.length,
      lowStockItems: lowStockProducts,
      outOfStockItems: outOfStockProducts,
      recentLogs: logs.slice(0, 10)
    };
  }

  reset() {
    const initial = getInitialData();
    this.write(initial);
    return initial;
  }

  async getSettings() {
    await this.ensureSync();
    if (!this.data.settings) {
      this.data.settings = {
        adminPhone: "01000000000",
        telegramBotToken: "",
        telegramChatId: "",
        notifyOnNewOrder: true,
        enableSoundAlerts: true,
        heroDiscountPercent: 45,
        offerPopupEnabled: false,
        offerPopupText: "خصومات قوية على مجموعة مختارة من المنتجات لفترة محدودة — اطلب الآن قبل نفاد الكمية!",
        offerPopupImage: "",
        bundleOfferEnabled: false,
        bundleProductIds: [],
        bundlePrice: 0,
        bundleQuantity: 3,
        bundleShowInPopup: false
      };
    }
    return this.data.settings;
  }

  async updateSettings(updates) {
    await this.ensureSync();
    const current = this.data.settings || {};
    this.data.settings = { ...current, ...updates };
    this.write(this.data);
    try {
      await setDoc('settings', 'admin', this.data.settings);
    } catch (err) {
      console.warn("Could not save settings to Firestore:", err.message);
    }
    return this.data.settings;
  }

  // --- CATEGORIES (dynamic sections / أقسام) ---
  async getCategories() {
    await this.ensureSync();
    if (!Array.isArray(this.data.categories) || (!this.categoriesFromCloud && this.data.categories.length === 0)) {
      this.data.categories = CATEGORIES.filter(c => c !== 'جميع الأقسام');
    }
    return this.data.categories;
  }

  async addCategory(name) {
    await this.ensureSync();
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      throw new Error('يرجى إدخال اسم القسم / الفئة الجديدة.');
    }
    if (!Array.isArray(this.data.categories) || (!this.categoriesFromCloud && this.data.categories.length === 0)) {
      this.data.categories = CATEGORIES.filter(c => c !== 'جميع الأقسام');
    }
    const exists = this.data.categories.some(c => c.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      throw new Error(`القسم / الفئة "${trimmed}" موجود بالفعل.`);
    }
    this.data.categories.push(trimmed);
    this.write(this.data);
    try {
      await setDoc('categories', 'list', { items: this.data.categories });
    } catch (err) {
      console.warn("Could not save categories to Firestore:", err.message);
    }
    console.log("Category created:", trimmed);
    return trimmed;
  }

  async removeCategory(name) {
    await this.ensureSync();
    const trimmed = String(name || '').trim();
    if (!trimmed || trimmed === 'جميع الأقسام' || trimmed === 'الكل') {
      throw new Error('يرجى اختيار قسم / فئة صالح للحذف.');
    }
    if (!Array.isArray(this.data.categories)) {
      this.data.categories = [];
    }
    const target = this.data.categories.find(c => c.toLowerCase() === trimmed.toLowerCase());
    if (!target) {
      throw new Error(`القسم / الفئة "${trimmed}" غير موجودة.`);
    }
    // Safety: a category that still has products cannot be removed —
    // otherwise those products would become unreachable via the storefront filters
    const productCount = this.data.products.filter(
      p => p && String(p.category || '').toLowerCase() === target.toLowerCase()
    ).length;
    if (productCount > 0) {
      throw new Error(`لا يمكن حذف القسم "${target}" لأنه يحتوي على ${productCount} منتج. انقل المنتجات إلى قسم آخر أو احذفها أولاً.`);
    }
    this.data.categories = this.data.categories.filter(c => c !== target);
    this.write(this.data);
    try {
      await setDoc('categories', 'list', { items: this.data.categories });
    } catch (err) {
      console.warn("Could not save categories to Firestore:", err.message);
    }
    console.log("Category removed:", target);
    return target;
  }
}

export const db = new StoreDatabase();
