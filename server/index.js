import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { db } from './db.js';
import { supabase, STORAGE_PUBLIC_PREFIX } from './supabase.js';

import { sendAdminOrderNotifications } from './notifications.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// Uploads directory (local-disk fallback only — primary storage is Supabase)
const UPLOADS_DIR = path.join(__dirname, 'uploads');
try {
  // On Cloudflare Workers there is no filesystem — skip silently
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
} catch (e) {
  console.warn('⚠️ Local uploads directory unavailable (read-only/Workers runtime):', e.message);
}

// NOTE: Admin authentication is now exclusively Supabase Auth (email/password)
// on the frontend. The old separate ADMIN_PASSWORD env-var login was removed.

app.use(cors());
// Support generous payload limit for device picture uploads
app.use(express.json({ limit: '30mb' }));
app.use(express.urlencoded({ extended: true, limit: '30mb' }));

// Serve uploaded device images statically (local-disk fallback)
app.use('/uploads', express.static(UPLOADS_DIR));

// --- FILE UPLOAD FROM DEVICE ROUTE ---
// Uploads to Supabase Storage (persistent, survives serverless restarts).
// Falls back to the local disk (dev only — Vercel's filesystem is read-only).
app.post('/api/upload', async (req, res) => {
  try {
    const { image, filename } = req.body;
    if (!image) {
      return res.status(400).json({ success: false, error: 'لم يتم إرسال أي صورة' });
    }

    // Match data URI e.g. "data:image/jpeg;base64,..."
    const matches = image.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      // If it's already a URL or path, return as is
      if (image.startsWith('http://') || image.startsWith('https://') || image.startsWith('/uploads/')) {
        return res.json({ success: true, url: image });
      }
      return res.status(400).json({ success: false, error: 'بيانات الصورة المشفرة غير صالحة' });
    }

    const mimeType = matches[1];
    const base64Data = matches[2];
    const buffer = Buffer.from(base64Data, 'base64');

    let ext = mimeType.split('/')[1] || 'jpg';
    if (ext === 'jpeg') ext = 'jpg';
    if (ext.includes('svg')) ext = 'svg';
    if (ext.includes('webp')) ext = 'webp';

    const cleanBaseName = (filename || 'item').replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '').slice(0, 30);
    const uniqueFileName = `photo_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}.${ext}`;

    // 1. Primary: Supabase Storage (persistent across serverless instances)
    const { error: uploadError } = await supabase.storage
      .from('product-images')
      .upload(uniqueFileName, buffer, { contentType: mimeType, upsert: false });

    if (!uploadError) {
      const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(uniqueFileName);
      console.log(`✅ [upload] Supabase Storage: ${uniqueFileName} (${buffer.length} bytes)`);
      return res.json({
        success: true,
        url: urlData.publicUrl,
        filename: uniqueFileName,
        message: 'تم رفع الصورة وحفظها بنجاح'
      });
    }
    console.warn('⚠️ [upload] Supabase Storage failed, trying local disk:', uploadError.message);

    // 2. Fallback: local disk (dev only — not persistent on Vercel)
    const filePath = path.join(UPLOADS_DIR, uniqueFileName);
    fs.writeFileSync(filePath, buffer);

    const publicUrl = `/uploads/${uniqueFileName}`;
    res.json({
      success: true,
      url: publicUrl,
      filename: uniqueFileName,
      message: 'تم رفع الصورة وحفظها بنجاح (محلياً)'
    });
  } catch (err) {
    console.error("Upload error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// --- PRODUCT ROUTES ---

// GET /api/products
app.get('/api/products', async (req, res) => {
  try {
    let products = await db.getProducts();
    const { category, search, stockStatus } = req.query;

    if (category && category !== 'جميع الأقسام' && category !== 'All Categories') {
      products = products.filter(p => p.category.toLowerCase() === category.toLowerCase());
    }

    if (search) {
      const q = search.toLowerCase().trim();
      products = products.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.nameEn && p.nameEn.toLowerCase().includes(q)) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q))
      );
    }

    if (stockStatus) {
      if (stockStatus === 'out') {
        products = products.filter(p => p.stock === 0);
      } else if (stockStatus === 'low') {
        products = products.filter(p => p.stock > 0 && p.stock <= p.lowStockThreshold);
      } else if (stockStatus === 'in') {
        products = products.filter(p => p.stock > p.lowStockThreshold);
      }
    }

    res.json({ success: true, count: products.length, products });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/categories (dynamic: seeded defaults + admin-created categories)
app.get('/api/categories', async (req, res) => {
  try {
    const categories = await db.getCategories();
    res.json({ success: true, categories: ['جميع الأقسام', ...categories] });
  } catch (err) {
    console.error("GET /api/categories error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/categories (Admin creates a new section / category)
app.post('/api/categories', async (req, res) => {
  try {
    const { name } = req.body || {};
    console.log("POST /api/categories: creating category:", name);
    const category = await db.addCategory(name);
    const categories = await db.getCategories();
    res.status(201).json({ success: true, category, categories: ['جميع الأقسام', ...categories] });
  } catch (err) {
    console.error("POST /api/categories error:", err.message);
    const isValidationError = err.message.includes('يرجى إدخال') || err.message.includes('موجود بالفعل');
    res.status(isValidationError ? 400 : 500).json({ success: false, error: err.message });
  }
});

// DELETE /api/categories (Admin removes an empty section / category)
app.delete('/api/categories', async (req, res) => {
  try {
    const { name } = req.body || {};
    console.log("DELETE /api/categories: removing category:", name);
    const category = await db.removeCategory(name);
    const categories = await db.getCategories();
    res.json({ success: true, category, categories: ['جميع الأقسام', ...categories] });
  } catch (err) {
    console.error("DELETE /api/categories error:", err.message);
    const isValidationError = err.message.includes('يرجى') ||
      err.message.includes('غير موجودة') ||
      err.message.includes('لا يمكن حذف');
    res.status(isValidationError ? 400 : 500).json({ success: false, error: err.message });
  }
});

// GET /api/products/:id
app.get('/api/products/:id', async (req, res) => {
  try {
    const product = await db.getProductById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, error: 'المنتج غير موجود' });
    }
    res.json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/products (Admin creates product)
app.post('/api/products', async (req, res) => {
  try {
    const { name, price } = req.body;
    if (!name || price === undefined) {
      return res.status(400).json({ success: false, error: 'اسم المنتج وسعر البيع حقول مطلوبة.' });
    }
    const newProduct = await db.addProduct(req.body);
    res.status(201).json({ success: true, product: newProduct });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// PUT /api/products/:id (Admin edits product)
app.put('/api/products/:id', async (req, res) => {
  try {
    const updated = await db.updateProduct(req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'المنتج غير موجود' });
    }
    res.json({ success: true, product: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// DELETE /api/products/:id (Admin deletes product)
app.delete('/api/products/:id', async (req, res) => {
  try {
    const success = await db.deleteProduct(req.params.id);
    if (!success) {
      return res.status(404).json({ success: false, error: 'المنتج غير موجود' });
    }
    res.json({ success: true, message: 'تم حذف المنتج بنجاح' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PATCH /api/products/:id/stock (Stock adjustment)
app.patch('/api/products/:id/stock', async (req, res) => {
  try {
    const { change, reason, note } = req.body;
    if (change === undefined) {
      return res.status(400).json({ success: false, error: 'كمية تعديل المخزون مطلوبة' });
    }
    const result = await db.adjustStock(req.params.id, change, reason, note);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// --- INVENTORY AUDIT LOGS ---
app.get('/api/inventory/logs', (req, res) => {
  const limit = parseInt(req.query.limit, 10) || 100;
  const logs = db.getInventoryLogs(limit);
  res.json({ success: true, count: logs.length, logs });
});

// --- ORDERS ROUTES ---

// GET /api/orders
app.get('/api/orders', async (req, res) => {
  try {
    const orders = await db.getOrders();
    res.json({ success: true, count: orders.length, orders });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/orders/:id
app.get('/api/orders/:id', async (req, res) => {
  try {
    const order = await db.getOrderById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, error: 'لم يتم العثور على طلب بهذا الرقم أو كود التتبع.' });
    }
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/orders (Customer checkout with Real-Time Admin Notifications)
app.post('/api/orders', async (req, res) => {
  try {
    const order = await db.createOrder(req.body);

    // CRITICAL: Await Telegram dispatch BEFORE sending response so Vercel doesn't freeze the process!
    try {
      const serverSettings = await db.getSettings();
      const effectiveSettings = {
        ...serverSettings,
        telegramBotToken: serverSettings.telegramBotToken || req.body.adminTelegramToken || process.env.TELEGRAM_BOT_TOKEN,
        telegramChatId: serverSettings.telegramChatId || req.body.adminTelegramChatId || process.env.TELEGRAM_CHAT_ID
      };

      if (effectiveSettings.telegramBotToken && effectiveSettings.telegramChatId) {
        await sendAdminOrderNotifications(order, effectiveSettings);
        // If server had empty settings, persist the active credentials to Firestore
        if (!serverSettings.telegramBotToken || !serverSettings.telegramChatId) {
          await db.updateSettings({
            telegramBotToken: effectiveSettings.telegramBotToken,
            telegramChatId: effectiveSettings.telegramChatId
          });
        }
      }
    } catch (notifErr) {
      console.warn("Mobile notification dispatch warning:", notifErr);
    }

    res.status(201).json({ success: true, order });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// --- ADMIN SETTINGS & REAL-TIME MOBILE NOTIFICATION CONFIG ---
// GET /api/settings (public, storefront-safe: only non-sensitive display settings)
app.get('/api/settings', async (req, res) => {
  try {
    const settings = await db.getSettings();
    const raw = settings.heroDiscountPercent;
    const heroDiscountPercent = Math.min(99, Math.max(0, Math.round(Number(raw ?? 45) || 0)));
    const offerPopupEnabled = settings.offerPopupEnabled === true;
    const offerPopupText = String(settings.offerPopupText || '').trim().slice(0, 300) ||
      "خصومات قوية على مجموعة مختارة من المنتجات لفترة محدودة — اطلب الآن قبل نفاد الكمية!";
    // Popup image: only data-URL images or Supabase Storage URLs pass through
    // (never external/script URLs). Data-URLs are capped at ~1 MB; storage
    // URLs are preferred (the image lives in Supabase Storage, not the DB).
    const rawPopupImage = String(settings.offerPopupImage || '');
    const isDataUrl = rawPopupImage.startsWith('data:image/') && rawPopupImage.length <= 1000000;
    const isStorageUrl = Boolean(STORAGE_PUBLIC_PREFIX) && rawPopupImage.startsWith(STORAGE_PUBLIC_PREFIX);
    const offerPopupImage = (isDataUrl || isStorageUrl) ? rawPopupImage : '';
    const bundleOfferEnabled = settings.bundleOfferEnabled === true;
    const bundleProductIds = Array.isArray(settings.bundleProductIds)
      ? settings.bundleProductIds.filter(id => typeof id === 'string').slice(0, 200)
      : [];
    const bundlePrice = Math.max(0, Number(settings.bundlePrice) || 0);
    const bundleQuantity = Math.min(10, Math.max(2, Math.round(Number(settings.bundleQuantity) || 3)));
    const bundleShowInPopup = settings.bundleShowInPopup === true;
    res.json({
      success: true,
      heroDiscountPercent,
      offerPopupEnabled,
      offerPopupText,
      offerPopupImage,
      bundleOfferEnabled,
      bundleProductIds,
      bundlePrice,
      bundleQuantity,
      bundleShowInPopup
    });
  } catch (err) {
    console.error("GET /api/settings error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/admin/settings
app.get('/api/admin/settings', async (req, res) => {
  try {
    const settings = await db.getSettings();
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/admin/settings
app.post('/api/admin/settings', async (req, res) => {
  try {
    const settings = await db.updateSettings(req.body);
    res.json({ success: true, settings, message: 'تم حفظ إعدادات إشعارات الإدارة بنجاح' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/admin/test-notification
app.post('/api/admin/test-notification', async (req, res) => {
  try {
    const settings = await db.getSettings();
    const effectiveSettings = {
      ...settings,
      ...(req.body || {})
    };

    const testOrder = {
      id: "ORD-TEST-" + Math.floor(1000 + Math.random() * 9000),
      trackingNumber: "SH-2026-TEST",
      customer: {
        name: "تجربة إشعار الإدارة",
        phone: effectiveSettings.adminPhone || "01000000000",
        address: "القاهرة، جمهورية مصر العربية"
      },
      items: [
        { name: "عطر عود الماجد الملكي الفاخر (اختبار)", quantity: 1, price: 1250 }
      ],
      total: 1250,
      shipping: 0,
      paymentMethod: "الدفع عند الاستلام نقداً (كاش)",
      notes: "هذا إشعار تجريبي لاختبار وصول التنبيهات اللحظية لهاتف المشرف."
    };

    const results = await sendAdminOrderNotifications(testOrder, effectiveSettings);

    // If test notification was delivered to Telegram, persist these verified settings to Firestore
    if (results.telegram?.ok) {
      await db.updateSettings({
        telegramBotToken: effectiveSettings.telegramBotToken,
        telegramChatId: effectiveSettings.telegramChatId
      });
    }

    res.json({
      success: true,
      results,
      message: results.telegram?.ok
        ? "تم إرسال إشعار تجريبي إلى هاتفك عبر تيليجرام بنجاح! 🚀"
        : (results.errors?.[0] || "تم فحص إعدادات الإشعارات.")
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PATCH /api/orders/:id/status (Admin updates order status)
app.patch('/api/orders/:id/status', async (req, res) => {
  try {
    const { status, restock } = req.body;
    if (!status) {
      return res.status(400).json({ success: false, error: 'الحالة مطلوبة' });
    }
    const order = await db.updateOrderStatus(req.params.id, status, !!restock);
    if (!order) {
      return res.status(404).json({ success: false, error: 'الطلب غير موجود' });
    }
    res.json({ success: true, order });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// --- STATS & OVERVIEW ---
app.get('/api/stats', async (req, res) => {
  try {
    const stats = await db.getStats();
    res.json({ success: true, stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/admin/reset (Reset demo database)
app.post('/api/admin/reset', (req, res) => {
  const data = db.reset();
  res.json({ success: true, message: 'تمت إعادة تعيين قاعدة البيانات بنجاح', data });
});

// Serve frontend build if dist folder exists
const distPath = path.join(__dirname, '../dist');
app.use(express.static(distPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
    return next();
  }
  res.sendFile(path.join(distPath, 'index.html'), err => {
    if (err) next();
  });
});

// On Cloudflare Workers (nodejs_compat) listen() is intercepted by workerd —
// the port acts only as a routing key for httpServerHandler (see worker.js).
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`🛍️ Souq Heba Server is running on http://localhost:${PORT}`);
  });
}

export default app;
