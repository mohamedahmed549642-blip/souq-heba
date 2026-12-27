import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { supabase, unwrap } from './supabase.js';
import { DEFAULT_PRODUCTS, CATEGORIES } from './data/defaultProducts.js';

// Supabase Postgres (EU region, same as the Vercel deployment) is the single
// source of truth. The old Firestore cache + 3s sync layer is gone: every
// method reads/writes Postgres directly through the service-role client.
// Inventory audit logs remain in-memory + store.json (ephemeral by design).

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'store.json');

// Ensure data directory exists (skipped silently on read-only/Workers runtimes)
try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
} catch (e) {
  console.warn('⚠️ Local data directory unavailable (read-only/Workers runtime):', e.message);
}

// Whitelist of columns actually present in Postgres — protects updates from
// unknown fields sent by clients (e.g. stockChangeReason) which would make
// PostgREST fail with "column not found".
const PRODUCT_COLUMNS = [
  'id', 'sku', 'name', 'nameEn', 'category', 'price', 'salePrice', 'costPrice',
  'stock', 'lowStockThreshold', 'rating', 'reviewsCount', 'description',
  'image', 'images', 'status', 'shippingType', 'createdAt', 'updatedAt'
];
const SETTINGS_COLUMNS = [
  'adminPhone', 'telegramBotToken', 'telegramChatId', 'notifyOnNewOrder',
  'enableSoundAlerts', 'heroDiscountPercent', 'offerPopupEnabled',
  'offerPopupText', 'offerPopupImage', 'bundleOfferEnabled',
  'bundleProductIds', 'bundlePrice', 'bundleQuantity', 'bundleShowInPopup'
];

function pickColumns(obj, columns) {
  const out = {};
  for (const key of columns) {
    if (obj && obj[key] !== undefined) out[key] = obj[key];
  }
  return out;
}

function getDefaultSettings() {
  return {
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

function getDefaultCategories() {
  return CATEGORIES.filter(c => c !== 'جميع الأقسام');
}

class StoreDatabase {
  constructor() {
    // Only inventory audit logs are persisted locally (ephemeral, capped)
    this.inventoryLogs = this.readLogs();
  }

  // --- LOCAL PERSISTENCE (inventory logs only) ---

  readLogs() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
        if (Array.isArray(raw.inventoryLogs)) return raw.inventoryLogs;
      }
    } catch (e) {
      console.error("Error reading local logs, starting empty:", e.message);
    }
    return [];
  }

  writeLogs() {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify({ inventoryLogs: this.inventoryLogs }, null, 2), 'utf-8');
    } catch (e) {
      // In read-only serverless filesystems (e.g. Vercel), catch write errors gracefully
    }
  }

  // --- PRODUCTS ---

  async getProducts() {
    const rows = await unwrap(
      await supabase.from('products').select('*').order('createdAt', { ascending: false }),
      'getProducts'
    );
    return rows || [];
  }

  async getProductById(id) {
    const row = await unwrap(
      await supabase.from('products').select('*').eq('id', id).maybeSingle(),
      'getProductById'
    );
    return row;
  }

  async addProduct(product) {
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

    const row = await unwrap(
      await supabase.from('products').insert(pickColumns(newProduct, PRODUCT_COLUMNS)).select().single(),
      'addProduct'
    );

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

    return row || newProduct;
  }

  async updateProduct(id, updates) {
    const current = await this.getProductById(id);
    if (!current) return null;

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

    const row = await unwrap(
      await supabase.from('products').update(pickColumns(updated, PRODUCT_COLUMNS)).eq('id', id).select().single(),
      'updateProduct'
    );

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

    return row || updated;
  }

  async deleteProduct(id) {
    const removed = await this.getProductById(id);
    if (!removed) return false;
    await unwrap(
      await supabase.from('products').delete().eq('id', id),
      'deleteProduct'
    );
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
    return true;
  }

  // --- STOCK TRACKING & ADJUSTMENT ---
  async adjustStock(productId, change, reason = "تعديل يدوي", note = "") {
    const product = await this.getProductById(productId);
    if (!product) {
      throw new Error("المنتج غير موجود");
    }

    const previousStock = product.stock;
    const newStock = Math.max(0, previousStock + parseInt(change, 10));

    const updated = {
      ...product,
      stock: newStock,
      updatedAt: new Date().toISOString()
    };
    await unwrap(
      await supabase.from('products').update(pickColumns(updated, PRODUCT_COLUMNS)).eq('id', productId),
      'adjustStock'
    );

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

    return { product: { ...updated }, log };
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
    this.inventoryLogs.unshift(log);
    if (this.inventoryLogs.length > 500) {
      this.inventoryLogs = this.inventoryLogs.slice(0, 500);
    }
    this.writeLogs();
    return log;
  }

  getInventoryLogs(limit = 100) {
    return (this.inventoryLogs || []).slice(0, limit);
  }

  // --- ORDERS & CHECKOUT WITH AUTOMATIC STOCK DECREMENT ---

  // Shipping fees (source of truth — mirrors src/data/egyptGovernorates.js):
  // 90 EGP for most of Egypt, 120 EGP for Upper Egypt / Red Sea / Sinai zones.
  // Substring keys so variants like "البحر الأحمر (الغردقة)" still match.
  static SHIPPING_STANDARD = 90;
  static SHIPPING_REMOTE = 120;
  static REMOTE_GOVERNORATE_KEYS = ['فيوم', 'بني سويف', 'منيا', 'أسيوط', 'سوهاج', 'قنا', 'أقصر', 'أسوان', 'بحر أحمر', 'سيناء'];

  async createOrder(orderData) {
    const { customer, items, paymentMethod, notes } = orderData;
    // Discounts are computed server-side only (bundle offer) — a client's
    // discount value is never trusted, mirroring the tamper-proof shipping fee.
    const discount = 0;

    if (!items || !items.length) {
      throw new Error("لا يمكن إتمام طلب فارغ بدون منتجات");
    }

    // Fetch all referenced products in one query
    const itemIds = [...new Set(items.map(item => item.id))];
    const products = await unwrap(
      await supabase.from('products').select('*').in('id', itemIds),
      'createOrder:fetchProducts'
    );
    const productMap = new Map((products || []).map(p => [p.id, p]));

    // Stock verification
    for (const item of items) {
      const product = productMap.get(item.id);
      if (!product) {
        throw new Error(`المنتج "${item.name}" لم يعد متوفراً في المتجر.`);
      }
      if (product.stock < item.quantity) {
        throw new Error(`المخزون غير كافٍ للمنتج "${product.name}". المتوفر حالياً: ${product.stock} فقط.`);
      }
    }

    let subtotal = 0;
    const processedItems = items.map(item => {
      const product = productMap.get(item.id);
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
      const p = productMap.get(line.id);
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
    const settings = await this.getSettings();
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

    // Insert the order first, then decrement stock & record audit logs
    await unwrap(
      await supabase.from('orders').insert(order).select().single(),
      'createOrder:insertOrder'
    );
    for (const item of processedItems) {
      const product = productMap.get(item.id);
      if (product) {
        const prevStock = product.stock;
        const newStock = prevStock - item.quantity;
        await unwrap(
          await supabase.from('products').update({ stock: newStock, updatedAt: new Date().toISOString() }).eq('id', product.id),
          `createOrder:decrementStock(${product.id})`
        );
        this.addInventoryLog({
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          type: "بيع",
          change: -item.quantity,
          previousStock: prevStock,
          newStock,
          reason: `طلب شراء جديد #${orderId} (${customer.name})`
        });
      }
    }

    return order;
  }

  async getOrders() {
    const rows = await unwrap(
      await supabase.from('orders').select('*').order('createdAt', { ascending: false }),
      'getOrders'
    );
    return rows || [];
  }

  async getOrderById(id) {
    // Guard the or-filter against crafted ids (PostgREST filter syntax)
    if (!/^[A-Za-z0-9_-]+$/.test(String(id || ''))) return null;
    const row = await unwrap(
      await supabase.from('orders').select('*').or(`id.eq.${id},trackingNumber.eq.${id}`).maybeSingle(),
      'getOrderById'
    );
    return row;
  }

  async updateOrderStatus(orderId, status, restock = false) {
    const order = await unwrap(
      await supabase.from('orders').select('*').eq('id', orderId).maybeSingle(),
      'updateOrderStatus:fetch'
    );
    if (!order) return null;

    const oldStatus = order.status;
    order.status = status;
    order.updatedAt = new Date().toISOString();

    // Restock if cancelled
    if (status.includes("ملغي") && !oldStatus.includes("ملغي") && restock) {
      for (const item of order.items || []) {
        const product = await this.getProductById(item.id);
        if (product) {
          const prevStock = product.stock;
          const newStock = prevStock + item.quantity;
          await unwrap(
            await supabase.from('products').update({ stock: newStock, updatedAt: new Date().toISOString() }).eq('id', product.id),
            `updateOrderStatus:restock(${product.id})`
          );
          this.addInventoryLog({
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            type: "توريد",
            change: item.quantity,
            previousStock: prevStock,
            newStock,
            reason: `إلغاء الطلب وإعادة القطع للمخزون #${order.id}`
          });
        }
      }
    }

    const row = await unwrap(
      await supabase.from('orders').update({ status: order.status, updatedAt: order.updatedAt }).eq('id', orderId).select().single(),
      'updateOrderStatus:save'
    );
    return row || order;
  }

  async getStats() {
    const [products, orders] = await Promise.all([
      this.getProducts(),
      this.getOrders()
    ]);
    const logs = this.inventoryLogs || [];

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
    // Clears the local inventory audit trail only — Postgres data stays intact
    // (previously this reset the local cache which Firestore re-synced anyway).
    this.inventoryLogs = [];
    this.writeLogs();
    return {
      products: [...DEFAULT_PRODUCTS],
      orders: [],
      inventoryLogs: [],
      settings: getDefaultSettings(),
      categories: getDefaultCategories()
    };
  }

  async getSettings() {
    const row = await unwrap(
      await supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
      'getSettings'
    );
    if (!row) {
      // Materialize the singleton with defaults so updates can target it
      try {
        await supabase.from('settings').insert({ id: 1 }).upsert({ id: 1 }, { onConflict: 'id', ignoreDuplicates: true });
      } catch (e) {
        console.warn('Could not seed settings row:', e.message);
      }
      return getDefaultSettings();
    }
    return { ...getDefaultSettings(), ...row };
  }

  async updateSettings(updates) {
    const current = await this.getSettings();
    const merged = { ...current, ...updates };
    const payload = pickColumns(merged, SETTINGS_COLUMNS);
    const row = await unwrap(
      await supabase.from('settings').upsert({ id: 1, ...payload }).select().single(),
      'updateSettings'
    );
    return { ...merged, ...(row || {}) };
  }

  // --- CATEGORIES (dynamic sections / أقسام) ---
  async getCategories() {
    const row = await unwrap(
      await supabase.from('categories').select('*').eq('id', 1).maybeSingle(),
      'getCategories'
    );
    // The row exists — an intentionally empty list must NOT fall back to the
    // seeded defaults (admin deleted them all)
    if (row && Array.isArray(row.items)) return row.items;
    return getDefaultCategories();
  }

  async addCategory(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      throw new Error('يرجى إدخال اسم القسم / الفئة الجديدة.');
    }
    const current = await this.getCategories();
    const exists = current.some(c => c.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      throw new Error(`القسم / الفئة "${trimmed}" موجود بالفعل.`);
    }
    const items = [...current, trimmed];
    await unwrap(
      await supabase.from('categories').upsert({ id: 1, items }),
      'addCategory'
    );
    console.log("Category created:", trimmed);
    return trimmed;
  }

  async removeCategory(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed || trimmed === 'جميع الأقسام' || trimmed === 'الكل') {
      throw new Error('يرجى اختيار قسم / فئة صالح للحذف.');
    }
    const current = await this.getCategories();
    const target = current.find(c => c.toLowerCase() === trimmed.toLowerCase());
    if (!target) {
      throw new Error(`القسم / الفئة "${trimmed}" غير موجودة.`);
    }
    // Safety: a category that still has products cannot be removed —
    // otherwise those products would become unreachable via the storefront filters
    const products = await this.getProducts();
    const productCount = products.filter(
      p => p && String(p.category || '').toLowerCase() === target.toLowerCase()
    ).length;
    if (productCount > 0) {
      throw new Error(`لا يمكن حذف القسم "${target}" لأنه يحتوي على ${productCount} منتج. انقل المنتجات إلى قسم آخر أو احذفها أولاً.`);
    }
    const items = current.filter(c => c !== target);
    await unwrap(
      await supabase.from('categories').upsert({ id: 1, items }),
      'removeCategory'
    );
    console.log("Category removed:", target);
    return target;
  }
}

export const db = new StoreDatabase();
