// Client-side image compression for product photos.
//
// Photos are stored as base64 data URLs inside Firestore documents, and every
// Firestore document is hard-capped at 1 MiB. Phone photos are typically
// 2–8 MB, so an uncompressed gallery silently breaks product saves once it
// grows. This resizes + re-encodes images in the browser so saves stay well
// under the limit. Already-small images pass through untouched (no quality
// loss on re-saves).

const MAX_DIM = 1280; // longest side after resize
const START_QUALITY = 0.8;
const MIN_QUALITY = 0.55;
// Target ~160 KB JPEG ≈ 220 KB as base64 (base64 adds ~37% overhead)
const TARGET_BYTES = 160 * 1024;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for compression'));
    img.src = src;
  });
}

/**
 * Compress an image data URL. Non-data URLs, GIFs and already-small images
 * are returned unchanged.
 */
export async function compressImage(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return dataUrl; // external URL — nothing to do
  }
  if (dataUrl.startsWith('data:image/gif')) {
    return dataUrl; // may be animated — re-encoding would break it
  }
  if (dataUrl.length <= TARGET_BYTES * 1.4) {
    return dataUrl; // already small enough
  }

  const img = await loadImage(dataUrl);
  const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  // Flatten transparency onto white (JPEG has no alpha channel)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = START_QUALITY;
  let out = canvas.toDataURL('image/jpeg', quality);
  while (out.length > TARGET_BYTES * 1.4 && quality > MIN_QUALITY) {
    quality -= 0.08;
    out = canvas.toDataURL('image/jpeg', quality);
  }
  return out;
}

/**
 * Compress every data-URL image in a gallery (called right before saving).
 */
export async function compressGallery(images) {
  if (!Array.isArray(images)) return images;
  return Promise.all(images.map(compressImage));
}