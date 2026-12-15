const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_BYTES = 8 * 1024 * 1024; // 8 MB

export interface ImageUploadOptions {
  maxDimension?: number;
  quality?: number;
}

export async function processImageUpload(
  file: File,
  options: ImageUploadOptions = {}
): Promise<{ dataUrl?: string; error?: string }> {
  const { maxDimension = 360, quality = 0.82 } = options;

  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return {
      error: 'Please select a valid JPG, PNG, or WebP image file.',
    };
  }

  if (file.size > MAX_RAW_BYTES) {
    return {
      error: 'Image is too large. Please choose a photo under 8 MB.',
    };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error('Could not decode selected image.'));
        element.src = objectUrl;
      });

      const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
      const targetWidth = Math.max(1, Math.round(img.width * scale));
      const targetHeight = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { error: 'Your browser could not process this image.' };
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (!dataUrl.startsWith('data:image/')) {
        return { error: 'Failed to prepare image for saving.' };
      }

      return { dataUrl };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Unable to process image file.',
    };
  }
}
