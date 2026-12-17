import React, { useState, useRef } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Check,
  Search,
  Package,
  UploadCloud,
  FileImage,
  RefreshCw,
  FolderOpen,
  Link,
  Sparkles,
  Images,
  Star,
  ZoomIn
} from 'lucide-react';
import { useShop } from '../../context/ShopContext';
import { PRESET_IMAGES } from '../../data/presetImages';
import { formatCurrency } from '../../utils/format';
import { uploadImageToFirebase } from '../../firebase';
import { compressImage, compressGallery } from '../../utils/compressImage';

export default function AdminProducts({ isAddModalOpen, setIsAddModalOpen }) {
  const { products, categories, addCategory, removeCategory, addProduct, updateProduct, deleteProduct } = useShop();

  const [editingProduct, setEditingProduct] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Manage categories modal (view / remove categories)
  const [isManageCategoriesOpen, setIsManageCategoriesOpen] = useState(false);
  const [removingCategoryName, setRemovingCategoryName] = useState(null);

  // New category creation state (inside product form)
  const [isNewCategoryMode, setIsNewCategoryMode] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Image source mode: 'device' (default!) | 'presets' | 'url'
  const [imageSourceMode, setImageSourceMode] = useState('device');
  const [selectedPresetTab, setSelectedPresetTab] = useState(PRESET_IMAGES[0].category);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  // Full-size preview (lightbox) of a chosen photo inside the form
  const [lightboxImage, setLightboxImage] = useState(null);
  // URL input (image link mode) — added to the gallery on click
  const [imageUrlInput, setImageUrlInput] = useState('');

  const fileInputRef = useRef(null);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    nameEn: '',
    category: 'عطور وعود',
    sku: '',
    price: '',
    salePrice: '',
    costPrice: '',
    stock: '15',
    lowStockThreshold: '5',
    description: '',
    image: '',
    images: [],
    status: 'active',
    shippingType: 'paid'
  });

  const openAddModal = () => {
    setEditingProduct(null);
    setImageSourceMode('device');
    setLightboxImage(null);
    // Default to the first real category (a previously-defaulted one may have been removed)
    const selectableCategories = categories.filter(c => c !== 'الكل' && !c.includes('العروض'));
    setFormData({
      name: '',
      nameEn: '',
      category: selectableCategories[0] || '',
      sku: `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
      price: '',
      salePrice: '',
      costPrice: '',
      stock: '15',
      lowStockThreshold: '5',
      description: '',
      image: '',
      images: [],
      status: 'active',
      shippingType: 'paid'
    });
    setIsAddModalOpen(true);
  };

  const openEditModal = (product) => {
    setEditingProduct(product);
    const existingImages = Array.isArray(product.images) && product.images.length
      ? [...product.images]
      : (product.image ? [product.image] : []);
    setImageSourceMode(existingImages[0] && existingImages[0].startsWith('/uploads') ? 'device' : 'presets');
    setLightboxImage(null);
    setFormData({
      name: product.name,
      nameEn: product.nameEn || '',
      category: product.category,
      sku: product.sku,
      price: product.price.toString(),
      salePrice: product.salePrice ? product.salePrice.toString() : '',
      costPrice: product.costPrice ? product.costPrice.toString() : '',
      stock: product.stock.toString(),
      lowStockThreshold: product.lowStockThreshold.toString(),
      description: product.description || '',
      image: existingImages[0] || product.image || '',
      images: existingImages,
      status: product.status || 'active',
      shippingType: product.shippingType || 'paid'
    });
    setIsAddModalOpen(true);
  };

  const closeModal = () => {
    setIsAddModalOpen(false);
    setEditingProduct(null);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  // Create a new section / category from the product form
  const handleAddNewCategory = async () => {
    const created = await addCategory(newCategoryName);
    if (created) {
      setFormData(prev => ({ ...prev, category: created }));
      setIsNewCategoryMode(false);
      setNewCategoryName('');
    }
  };

  // Remove a section / category from the manage-categories modal
  const handleRemoveCategory = async (cat) => {
    if (!window.confirm(`هل تريد حذف القسم "${cat}" نهائياً؟`)) return;
    setRemovingCategoryName(cat);
    const ok = await removeCategory(cat);
    setRemovingCategoryName(null);
    if (ok) {
      // If the open product form was pointing at the removed category, fall back
      setFormData(prev => prev.category === cat
        ? { ...prev, category: categories.filter(c => c !== 'الكل' && !c.includes('العروض') && c !== cat)[0] || '' }
        : prev);
    }
  };

  // Process one or more files uploaded from device (multi-photo support)
  const processFiles = (files) => {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;

    const invalidType = list.filter(f => !f.type.startsWith('image/'));
    const tooBig = list.filter(f => f.size > 20 * 1024 * 1024);
    const valid = list.filter(f => f.type.startsWith('image/') && f.size <= 20 * 1024 * 1024);

    if (invalidType.length) {
      alert('يرجى اختيار ملفات صور صالحة (JPG, PNG, WEBP, GIF) فقط.');
    }
    if (tooBig.length) {
      alert('حجم بعض الصور كبير جداً. يرجى اختيار صور أقل من 20 ميجابايت لكل صورة.');
    }
    if (!valid.length) return;

    setIsUploadingImage(true);

    const uploadOne = (file) => new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64Data = event.target.result;
        try {
          // Shrink the photo first: Firestore documents are capped at 1 MiB
          // and base64 photos are stored directly inside the product document
          const compressedData = await compressImage(base64Data);
          let uploadedUrl = null;

          // 1. Try uploading to Firebase Storage first
          try {
            uploadedUrl = await uploadImageToFirebase(compressedData, file.name);
          } catch (firebaseErr) {
            console.warn('Firebase Storage attempt skipped:', firebaseErr);
          }

          // 2. Fall back to local server upload API if Firebase Storage not active
          if (!uploadedUrl) {
            const res = await fetch('/api/upload', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                image: compressedData,
                filename: file.name
              })
            });
            const data = await res.json();
            if (data.success) {
              uploadedUrl = data.url;
            }
          }

          resolve(uploadedUrl || compressedData);
        } catch (err) {
          console.warn('Upload API failed, using client data URL fallback:', err);
          resolve(base64Data);
        }
      };

      reader.onerror = () => {
        console.warn('Failed to read file from device:', file.name);
        resolve(null);
      };

      reader.readAsDataURL(file);
    });

    (async () => {
      const results = await Promise.all(valid.map(uploadOne));
      const urls = results.filter(Boolean);
      if (urls.length) {
        setFormData(prev => {
          const images = [...prev.images, ...urls];
          return { ...prev, images, image: images[0] };
        });
      } else {
        alert('حدث خطأ أثناء قراءة الصور من جهازك.');
      }
      setIsUploadingImage(false);
    })();
  };

  const handleFileInputChange = (e) => {
    processFiles(e.target.files);
    // Reset so picking the same file again still fires onChange
    e.target.value = '';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDraggingOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDraggingOver(false);
    processFiles(e.dataTransfer.files);
  };

  // Remove one photo from the gallery
  const removeImage = (index) => {
    setFormData(prev => {
      const images = prev.images.filter((_, i) => i !== index);
      return { ...prev, images, image: images[0] || '' };
    });
  };

  // Promote a photo to be the main image (first in gallery)
  const makeMainImage = (index) => {
    setFormData(prev => {
      const images = [...prev.images];
      const [picked] = images.splice(index, 1);
      return { ...prev, images: [picked, ...images], image: picked };
    });
  };

  // Toggle a preset gallery image in/out of the product gallery
  const togglePresetImage = (url) => {
    setFormData(prev => {
      const images = prev.images.includes(url)
        ? prev.images.filter(u => u !== url)
        : [...prev.images, url];
      return { ...prev, images, image: images[0] || '' };
    });
  };

  // Add an image URL to the gallery
  const handleAddImageUrl = () => {
    const url = imageUrlInput.trim();
    if (!url) {
      alert('يرجى لصق رابط الصورة أولاً.');
      return;
    }
    if (!/^https?:\/\//.test(url)) {
      alert('يرجى إدخال رابط صالح يبدأ بـ http:// أو https://');
      return;
    }
    setFormData(prev => {
      const images = prev.images.includes(url) ? prev.images : [...prev.images, url];
      return { ...prev, images, image: images[0] };
    });
    setImageUrlInput('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.price) {
      alert('يرجى كتابة اسم المنتج وسعر البيع.');
      return;
    }

    if (!formData.images.length) {
      alert('يرجى اختيار أو رفع صورة واحدة على الأقل للمنتج.');
      return;
    }

    setIsSubmitting(true);
    try {
      // Shrink any large base64 photos before saving — Firestore documents
      // are capped at 1 MiB and photos are stored inside the product doc.
      // Old uncompressed photos get compressed here too (small ones pass through).
      const images = await compressGallery(formData.images);
      // images = full gallery, image = main photo (first) for backward compatibility
      const payload = {
        ...formData,
        image: images[0],
        images
      };
      if (editingProduct) {
        await updateProduct(editingProduct.id, payload);
      } else {
        await addProduct(payload);
      }
      closeModal();
    } catch (err) {
      alert(err.message || 'خطأ أثناء حفظ المنتج');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id, name) => {
    if (confirm(`هل أنت متأكد من حذف المنتج "${name}" من المتجر؟ سيتم تصفير المخزون المتبقي له.`)) {
      try {
        await deleteProduct(id);
      } catch (err) {
        alert(err.message || 'حدث خطأ أثناء حذف المنتج');
      }
    }
  };

  const filteredProducts = products.filter(p => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      p.name.toLowerCase().includes(q) ||
      (p.nameEn && p.nameEn.toLowerCase().includes(q)) ||
      p.sku.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5 text-right" dir="rtl">
      {/* الرأس العلوي */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
            <Package className="w-5 h-5 text-emerald-600" />
            <span>إدارة كتالوج المنتجات (إضافة وتعديل المنتجات)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            طرح منتجات جديدة، رفع الصور مباشرة من جهازك، وضبط الأسعار والمخزون.
          </p>
        </div>

        <button
          onClick={openAddModal}
          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-md flex items-center justify-center gap-1.5 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة / طرح منتج جديد</span>
        </button>
      </div>

      {/* شريط البحث */}
      <div className="flex items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="ابحث بالعنوان، الكود SKU، أو القسم..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pr-9 pl-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
          />
        </div>
        <button
          onClick={() => setIsManageCategoriesOpen(true)}
          className="px-3 py-2 bg-white border border-slate-200 hover:border-emerald-500 text-slate-700 text-xs font-bold rounded-xl shadow-sm flex items-center gap-1.5 transition cursor-pointer shrink-0"
        >
          <FolderOpen className="w-4 h-4" />
          <span>إدارة الأقسام</span>
        </button>
        <span className="text-xs text-slate-500 font-bold">
          عرض {filteredProducts.length} من أصل {products.length} منتج
        </span>
      </div>

      {/* شبكة بطاقات المنتجات */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredProducts.map(product => {
          const price = product.salePrice !== null ? product.salePrice : product.price;
          const isOutOfStock = product.stock <= 0;
          const isLowStock = product.stock > 0 && product.stock <= product.lowStockThreshold;

          return (
            <div
              key={product.id}
              className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm hover:border-slate-300 transition flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start gap-3 mb-3">
                  <div className="relative shrink-0">
                    <img
                      src={product.image}
                      alt={product.name}
                      className="w-16 h-16 rounded-xl object-cover bg-slate-100 border border-slate-100"
                    />
                    {(product.images?.length || 0) > 1 && (
                      <span className="absolute -top-1.5 -left-1.5 bg-emerald-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full shadow flex items-center gap-0.5">
                        <Images className="w-2.5 h-2.5" />
                        {product.images.length}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-0.5">
                      <span className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded">
                        {product.category}
                      </span>
                      <span className="font-mono">{product.sku}</span>
                    </div>
                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate" title={product.name}>
                      {product.name}
                    </h4>
                    {product.nameEn && (
                      <p className="text-xs text-slate-500 font-mono truncate">
                        {product.nameEn}
                      </p>
                    )}
                  </div>
                </div>

                {/* الأسعار والمخزون */}
                <div className="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-xl text-xs mb-3">
                  <div>
                    <span className="text-slate-500 text-[11px] block font-bold">سعر البيع</span>
                    <strong className="text-slate-900 font-black">{formatCurrency(price)}</strong>
                    {product.salePrice && (
                      <span className="text-[11px] text-slate-500 line-through mr-1">{formatCurrency(product.price)}</span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-500 text-[11px] block font-bold">رصيد المخزون</span>
                    <span className={`font-black font-mono ${
                      isOutOfStock ? 'text-rose-600' : isLowStock ? 'text-amber-600' : 'text-slate-800'
                    }`}>
                      {product.stock} قطعة
                    </span>
                    <span className="text-[11px] text-slate-500 mr-1">(الحد {product.lowStockThreshold})</span>
                  </div>
                </div>
              </div>

              {/* أزرار التعديل والحذف */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  onClick={() => openEditModal(product)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>تعديل</span>
                </button>
                <button
                  onClick={() => handleDelete(product.id, product.name)}
                  className="px-2.5 py-1.5 rounded-lg text-rose-500 hover:bg-rose-50 hover:text-rose-700 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                  title="حذف المنتج نهائياً"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* نافذة إضافة / تعديل منتج مع دعم الرفع من الجهاز */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-100 max-h-[92vh] flex flex-col text-right">
            {/* الرأس */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-base">
                    {editingProduct ? 'تعديل بيانات المنتج' : 'إضافة / طرح منتج جديد في المتجر'}
                  </h3>
                  <p className="text-sm text-slate-600">
                    {editingProduct ? `تحديث كود ${editingProduct.sku}` : 'أدخل بيانات المنتج، ارفع صورته من جهازك، وحدد المخزون'}
                  </p>
                </div>
              </div>
              <button
                onClick={closeModal}
                className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200 flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* محتوى النموذج */}
            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
              {/* الأسماء */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    اسم المنتج (بالعربية) *
                  </label>
                  <input
                    type="text"
                    name="name"
                    required
                    placeholder="مثال: دهن عود هندي فاخر معتق"
                    value={formData.name}
                    onChange={handleChange}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    الاسم بالإنجليزية (اختياري)
                  </label>
                  <input
                    type="text"
                    name="nameEn"
                    placeholder="e.g. Royal Aged Indian Oud"
                    value={formData.nameEn}
                    onChange={handleChange}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-left focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              {/* القسم وكود SKU */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    القسم / الفئة *
                  </label>
                  {isNewCategoryMode ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        autoFocus
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddNewCategory();
                          }
                        }}
                        placeholder="اكتب اسم القسم / الفئة الجديدة..."
                        className="w-full px-3 py-2 bg-slate-50 border border-emerald-300 rounded-xl text-sm font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleAddNewCategory}
                          className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition-colors cursor-pointer"
                        >
                          إضافة القسم
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsNewCategoryMode(false);
                            setNewCategoryName('');
                          }}
                          className="px-3 py-2 rounded-xl border border-slate-300 text-slate-600 text-sm font-bold hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  ) : (
                    <select
                      name="category"
                      value={formData.category}
                      onChange={(e) => {
                        if (e.target.value === '__ADD_NEW__') {
                          setIsNewCategoryMode(true);
                          setNewCategoryName('');
                          return;
                        }
                        handleChange(e);
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                    >
                      {(() => {
                        const selectableCategories = categories.filter(
                          cat => cat !== 'الكل' && !cat.includes('العروض')
                        );
                        const formCategories = selectableCategories.includes(formData.category)
                          ? selectableCategories
                          : [formData.category, ...selectableCategories];
                        return formCategories.map(cat => (
                          <option key={cat} value={cat}>{cat}</option>
                        ));
                      })()}
                      <option value="__ADD_NEW__">➕ إضافة قسم / فئة جديدة...</option>
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    كود المنتج SKU
                  </label>
                  <input
                    type="text"
                    name="sku"
                    placeholder="مثال: OUD-202"
                    value={formData.sku}
                    onChange={handleChange}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono uppercase text-left focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              {/* قسم صور المنتج: رفع من الجهاز (الخيار الأساسي) — يدعم أكثر من صورة */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="block text-sm font-black text-slate-900">
                    صور المنتج *
                    <span className="block text-[11px] font-bold text-slate-500 mt-0.5">
                      يمكنك إضافة أكثر من صورة — الأولى هي الصورة الرئيسية، واضغط على أي صورة لفتحها بالحجم الكامل
                    </span>
                  </label>

                  {/* أزرار التبديل بين المصادر */}
                  <div className="flex bg-slate-200/80 p-0.5 rounded-lg text-xs font-bold shrink-0">
                    <button
                      type="button"
                      onClick={() => setImageSourceMode('device')}
                      className={`px-3 py-1 rounded-md transition flex items-center gap-1 cursor-pointer ${
                        imageSourceMode === 'device'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>رفع من جهازي</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageSourceMode('presets')}
                      className={`px-3 py-1 rounded-md transition flex items-center gap-1 cursor-pointer ${
                        imageSourceMode === 'presets'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>معرض جاهز</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageSourceMode('url')}
                      className={`px-3 py-1 rounded-md transition flex items-center gap-1 cursor-pointer ${
                        imageSourceMode === 'url'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Link className="w-3.5 h-3.5" />
                      <span>رابط URL</span>
                    </button>
                  </div>
                </div>

                {/* معرض الصور المختارة — يظهر في كل الأوضاع */}
                {formData.images.length > 0 && (
                  <div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {formData.images.map((img, index) => (
                        <div
                          key={`${index}-${img}`}
                          className={`relative group rounded-xl overflow-hidden border-2 bg-white shadow-sm ${
                            index === 0 ? 'border-emerald-500' : 'border-slate-200'
                          }`}
                        >
                          <img
                            src={img}
                            alt={`صورة المنتج ${index + 1}`}
                            onClick={() => setLightboxImage(img)}
                            title="اضغط لفتح الصورة بالحجم الكامل"
                            className="w-full aspect-square object-cover cursor-zoom-in"
                          />
                          {index === 0 && (
                            <span className="absolute top-1 right-1 bg-emerald-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded-md shadow">
                              الرئيسية
                            </span>
                          )}
                          <div className="absolute bottom-1 left-1 flex gap-1">
                            {index !== 0 && (
                              <button
                                type="button"
                                onClick={() => makeMainImage(index)}
                                title="تعيين كصورة رئيسية"
                                className="w-6 h-6 rounded-md bg-white/90 hover:bg-white text-slate-700 flex items-center justify-center shadow transition cursor-pointer"
                              >
                                <Star className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeImage(index)}
                              title="حذف هذه الصورة"
                              className="w-6 h-6 rounded-md bg-white/90 hover:bg-rose-50 text-rose-600 flex items-center justify-center shadow transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}

                      {/* إضافة صور أخرى من الجهاز */}
                      {imageSourceMode === 'device' && (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          title="إضافة صور أخرى"
                          className="aspect-square rounded-xl border-2 border-dashed border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/60 bg-white/70 flex flex-col items-center justify-center gap-1 text-slate-500 hover:text-emerald-700 transition cursor-pointer"
                        >
                          {isUploadingImage ? (
                            <RefreshCw className="w-5 h-5 animate-spin text-emerald-600" />
                          ) : (
                            <Plus className="w-5 h-5" />
                          )}
                          <span className="text-[10px] font-bold">
                            {isUploadingImage ? 'جاري الرفع...' : 'إضافة صورة'}
                          </span>
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1">
                      <ZoomIn className="w-3 h-3" />
                      <span>
                        {formData.images.length} {formData.images.length === 1 ? 'صورة مختارة' : 'صور مختارة'} — اضغط على أي صورة لفتحها بالحجم الكامل
                      </span>
                    </p>
                  </div>
                )}

                {/* الخيار 1: رفع من الجهاز مباشرة (Device Upload) */}
                {imageSourceMode === 'device' && (
                  <div>
                    {/* حقل ملفات مخفي — يدعم اختيار عدة صور دفعة واحدة */}
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileInputChange}
                      accept="image/*"
                      multiple
                      className="hidden"
                    />

                    {formData.images.length === 0 && (
                      /* منطقة السحب والإفلات أو النقر للاختيار من الكمبيوتر/الهاتف */
                      <div
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        onClick={() => fileInputRef.current?.click()}
                        className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all ${
                          isDraggingOver
                            ? 'border-emerald-600 bg-emerald-50/70 scale-102'
                            : 'border-slate-300 hover:border-emerald-500 hover:bg-white bg-white/70'
                        }`}
                      >
                        <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-2 shadow-sm">
                          {isUploadingImage ? (
                            <RefreshCw className="w-6 h-6 animate-spin text-emerald-600" />
                          ) : (
                            <UploadCloud className="w-6 h-6" />
                          )}
                        </div>

                        <h4 className="font-bold text-slate-800 text-sm mb-0.5">
                          {isUploadingImage ? 'جاري قراءة ورفع الصور...' : 'اضغط هنا لاختيار صورة أو أكثر من جهازك'}
                        </h4>
                        <p className="text-sm text-slate-500">
                          أو اسحب ملفات الصور وأفلتها داخل هذا المربع (JPG, PNG, WEBP)
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* الخيار 2: المعرض المسبق — اضغط لإضافة الصورة أو إزالتها */}
                {imageSourceMode === 'presets' && (
                  <div className="border border-slate-200 rounded-xl p-3 bg-white">
                    <span className="text-xs font-bold text-slate-600 block mb-2">
                      اختر من المعرض الفاخر (يمكن اختيار أكثر من صورة):
                    </span>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {PRESET_IMAGES.map(cat => (
                        <button
                          key={cat.category}
                          type="button"
                          onClick={() => setSelectedPresetTab(cat.category)}
                          className={`px-2 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                            selectedPresetTab === cat.category
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {cat.category}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {PRESET_IMAGES.find(c => c.category === selectedPresetTab)?.items.map(item => {
                        const isSelected = formData.images.includes(item.url);
                        return (
                          <button
                            key={item.url}
                            type="button"
                            onClick={() => togglePresetImage(item.url)}
                            title={isSelected ? 'إزالة هذه الصورة' : 'إضافة هذه الصورة'}
                            className={`group relative rounded-lg overflow-hidden aspect-video border-2 transition cursor-pointer ${
                              isSelected ? 'border-emerald-600 ring-2 ring-emerald-400' : 'border-transparent hover:border-emerald-300'
                            }`}
                          >
                            <img src={item.url} alt={item.title} className="w-full h-full object-cover" />
                            {isSelected && (
                              <span className="absolute top-1 right-1 w-4 h-4 bg-emerald-600 rounded-full flex items-center justify-center shadow">
                                <Check className="w-3 h-3 text-white" />
                              </span>
                            )}
                            <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] p-0.5 truncate text-center font-bold">
                              {item.title}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* الخيار 3: رابط إنترنت — يضاف للمعرض */}
                {imageSourceMode === 'url' && (
                  <div className="flex gap-2">
                    <input
                      type="url"
                      placeholder="https://example.com/image.jpg"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddImageUrl();
                        }
                      }}
                      className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-mono text-left focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                    />
                    <button
                      type="button"
                      onClick={handleAddImageUrl}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition cursor-pointer flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      <span>إضافة الصورة</span>
                    </button>
                  </div>
                )}
              </div>

              {/* التسعير وإعدادات تتبع المخزون */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <span className="text-sm font-black text-slate-700 uppercase tracking-wider block">
                  إعدادات التسعير وحساب أصول المخزون
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1">
                      سعر البيع الأساسي (ج.م) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      name="price"
                      placeholder="1450"
                      value={formData.price}
                      onChange={handleChange}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-black text-left font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1">
                      سعر التخفيض (ج.م)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      name="salePrice"
                      placeholder="1250"
                      value={formData.salePrice}
                      onChange={handleChange}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-black text-rose-600 text-left font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1">
                      سعر التكلفة (ج.م)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      name="costPrice"
                      placeholder="600"
                      value={formData.costPrice}
                      onChange={handleChange}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-medium text-left font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1">
                      كمية المخزون (قطع) *
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      name="stock"
                      placeholder="20"
                      value={formData.stock}
                      onChange={handleChange}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-black text-left font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1">
                      حد تنبيه نقص المخزون (بالقطع)
                    </label>
                    <input
                      type="number"
                      min="1"
                      name="lowStockThreshold"
                      value={formData.lowStockThreshold}
                      onChange={handleChange}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-mono text-left focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    <span className="text-xs text-slate-500 mt-0.5 block">
                      سيتم إطلاق تنبيه عندما يصل رصيد المنتج لهذا العدد أو أقل.
                    </span>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1">
                      حالة المنتج في المتجر
                    </label>
                    <select
                      name="status"
                      value={formData.status}
                      onChange={handleChange}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    >
                      <option value="active">نشط ومعروض للزبائن</option>
                      <option value="draft">مسودة / مخفي مؤقتاً</option>
                    </select>
                  </div>
                </div>

                {/* الشحن والتوصيل */}
                <div className="pt-1">
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    الشحن والتوصيل لهذا المنتج
                  </label>
                  <select
                    name="shippingType"
                    value={formData.shippingType}
                    onChange={handleChange}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value="paid">شحن مدفوع — 90 ج.م (120 ج.م للصعيد والبحر الأحمر وسيناء)</option>
                    <option value="free">توصيل مجاني 🎉 (المنتج يشمل مصاريف الشحن)</option>
                  </select>
                  <span className="text-xs text-slate-500 mt-0.5 block">
                    إذا كانت كل منتجات الطلب «توصيل مجاني» يصبح شحن الطلب بالكامل مجاناً.
                  </span>
                </div>
              </div>

              {/* الوصف */}
              <div>
                <label className="block text-sm font-bold text-slate-800 mb-1">
                  الوصف والمواصفات
                </label>
                <textarea
                  name="description"
                  rows="3"
                  placeholder="اكتب مواصفات المنتج، الخامة، بلد المنشأ، أو تعليمات الاستخدام..."
                  value={formData.description}
                  onChange={handleChange}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 leading-relaxed"
                />
              </div>

              {/* أزرار الحفظ */}
              <div className="flex gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeModal}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm rounded-xl transition cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || isUploadingImage}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl shadow-md transition disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSubmitting ? 'جاري الحفظ...' : editingProduct ? 'حفظ التعديلات' : 'نشر المنتج في المتجر'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* نافذة إدارة الأقسام: عرض وحذف الأقسام */}
      {isManageCategoriesOpen && (
        <div
          className="fixed inset-0 z-[65] bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
          onClick={() => setIsManageCategoriesOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] supports-[height:1dvh]:max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-100 shrink-0">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <FolderOpen className="w-5 h-5 text-emerald-600" />
                إدارة الأقسام
              </h3>
              <button
                type="button"
                onClick={() => setIsManageCategoriesOpen(false)}
                title="إغلاق"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
              {(() => {
                const realCategories = categories.filter(c => c !== 'الكل' && !c.includes('العروض'));
                if (realCategories.length === 0) {
                  return (
                    <p className="text-center text-sm text-slate-500 font-bold py-8">
                      لا توجد أقسام بعد — أضف قسماً جديداً من نموذج المنتج.
                    </p>
                  );
                }
                return realCategories.map(cat => {
                  const count = products.filter(p => (p.category || '') === cat).length;
                  const isRemoving = removingCategoryName === cat;
                  return (
                    <div
                      key={cat}
                      className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-bold text-slate-800 truncate">{cat}</span>
                        <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${count > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'}`}>
                          {count} منتج
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveCategory(cat)}
                        disabled={count > 0 || removingCategoryName !== null}
                        title={count > 0 ? 'انقل المنتجات إلى قسم آخر أو احذفها أولاً' : 'حذف القسم'}
                        className="shrink-0 w-10 h-10 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition cursor-pointer"
                      >
                        {isRemoving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="p-4 border-t border-slate-100 shrink-0">
              <p className="text-[11px] font-bold text-slate-500 leading-relaxed">
                لا يمكن حذف قسم يحتوي على منتجات — انقل المنتجات إلى قسم آخر أو احذفها أولاً.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* عارض الصورة بالحجم الكامل داخل نموذج المنتج */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/95 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            title="إغلاق"
            className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="معاينة الصورة بالحجم الكامل"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] object-contain rounded-2xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
