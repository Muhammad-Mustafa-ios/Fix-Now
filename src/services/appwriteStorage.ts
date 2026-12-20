import { Permission, Role } from 'appwrite';
import {
  APPWRITE_IDS,
  getStorage,
  isAppwriteConfigured,
  makeAppwriteId,
} from '../lib/appwrite';
import { processImageUpload } from '../utils/imageUpload';

export type FixNowBucketKind = 'avatar' | 'cnic' | 'attachment';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const mimeType = match[1];
  const byteChars = atob(match[2]);
  const bytes = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i += 1) {
    bytes[i] = byteChars.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function getBucketId(kind: FixNowBucketKind): string {
  if (kind === 'avatar') return APPWRITE_IDS.buckets.avatars;
  if (kind === 'cnic') return APPWRITE_IDS.buckets.verificationDocuments;
  return APPWRITE_IDS.buckets.attachments;
}

export function resolveStorageFileReference(
  fileUrl: string,
  kind: FixNowBucketKind
): { bucketId: string; fileId: string } | null {
  const match = fileUrl.match(
    /\/storage\/buckets\/([^/]+)\/files\/([^/?]+)\/(?:view|preview|download)/
  );
  const fallbackMatch = fileUrl.match(/\/files\/([^/?]+)\/(?:view|preview|download)/);
  const fileId = match?.[2] || fallbackMatch?.[1];
  if (!fileId) return null;
  return {
    bucketId: match?.[1] || getBucketId(kind),
    fileId,
  };
}

function buildFilePermissions(kind: FixNowBucketKind, ownerUserId: string): string[] {
  if (kind === 'avatar') {
    return [
      Permission.read(Role.users()),
      Permission.update(Role.user(ownerUserId)),
      Permission.delete(Role.user(ownerUserId)),
    ];
  }
  if (kind === 'cnic') {
    return [
      Permission.read(Role.user(ownerUserId)),
      Permission.read(Role.label('admin')),
      Permission.update(Role.user(ownerUserId)),
      Permission.delete(Role.user(ownerUserId)),
    ];
  }
  return [
    Permission.read(Role.users()),
    Permission.update(Role.user(ownerUserId)),
    Permission.delete(Role.user(ownerUserId)),
    Permission.read(Role.label('admin')),
  ];
}

export async function uploadImageBlobToAppwrite(params: {
  blob: Blob;
  fileName: string;
  kind: FixNowBucketKind;
  ownerUserId: string;
}): Promise<{ fileId?: string; url?: string; error?: string }> {
  const { blob, fileName, kind, ownerUserId } = params;
  if (!isAppwriteConfigured) {
    return { error: 'Appwrite Storage is not configured yet.' };
  }
  if (!ALLOWED_MIME_TYPES.has(blob.type)) {
    return { error: 'Only JPG, PNG, or WebP images are supported.' };
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    return { error: 'Image must be 5 MB or smaller.' };
  }

  try {
    const storage = getStorage();
    const bucketId = getBucketId(kind);
    const fileId = makeAppwriteId(kind === 'avatar' ? 'avt' : kind === 'cnic' ? 'cnc' : 'att');
    const fileObj = new File([blob], fileName, { type: blob.type });

    await storage.createFile({
      bucketId,
      fileId,
      file: fileObj,
      permissions: buildFilePermissions(kind, ownerUserId),
    });

    const url = storage.getFileView({ bucketId, fileId });
    return { fileId, url };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Unable to upload image to Appwrite Storage.',
    };
  }
}

export async function prepareAndUploadImage(params: {
  file: File;
  kind: FixNowBucketKind;
  ownerUserId?: string;
  maxDimension?: number;
  quality?: number;
}): Promise<{ url?: string; dataUrl?: string; error?: string }> {
  const { file, kind, ownerUserId, maxDimension = 360, quality = 0.82 } = params;
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return { error: 'Please select a valid JPG, PNG, or WebP image file.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { error: 'Image is too large. Please choose a photo under 5 MB.' };
  }

  const processed = await processImageUpload(file, { maxDimension, quality });
  if (processed.error || !processed.dataUrl) {
    return { error: processed.error || 'Could not process image.' };
  }

  if (ownerUserId && isAppwriteConfigured) {
    const blob = dataUrlToBlob(processed.dataUrl);
    if (blob) {
      const uploaded = await uploadImageBlobToAppwrite({
        blob,
        fileName: `${kind}_${Date.now()}.jpg`,
        kind,
        ownerUserId,
      });
      if (uploaded.url) {
        return { url: uploaded.url, dataUrl: uploaded.url };
      }
    }
  }

  return { dataUrl: processed.dataUrl };
}

/**
 * Ensures any client-side DataURL (e.g., chosen during registration before a session existed)
 * is uploaded to Appwrite Storage once the authenticated user session is active.
 */
export async function ensureUploadedImageUrl(
  value: string | null | undefined,
  kind: FixNowBucketKind,
  ownerUserId: string
): Promise<string | null> {
  if (!value) return null;
  if (!value.startsWith('data:image/')) {
    return value;
  }
  if (!isAppwriteConfigured || !ownerUserId) {
    return null;
  }

  const blob = dataUrlToBlob(value);
  if (!blob) return null;
  const uploaded = await uploadImageBlobToAppwrite({
    blob,
    fileName: `${kind}_${Date.now()}.jpg`,
    kind,
    ownerUserId,
  });
  return uploaded.url ?? null;
}

export async function deleteStorageFileByUrl(
  fileUrl: string | undefined,
  kind: FixNowBucketKind
): Promise<void> {
  if (!fileUrl || !isAppwriteConfigured) return;
  const file = resolveStorageFileReference(fileUrl, kind);
  if (!file) return;
  try {
    const storage = getStorage();
    await storage.deleteFile({
      bucketId: file.bucketId,
      fileId: file.fileId,
    });
  } catch {
    // Non-fatal cleanup error
  }
}
