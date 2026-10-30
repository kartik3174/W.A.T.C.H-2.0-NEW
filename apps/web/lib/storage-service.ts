import fs from "fs";
import path from "path";
import { getAdminStorage, isFirebaseConfigured } from "./firebase/admin";

export interface StoredImageResult {
  storagePath: string;
  imageUrl: string;
  isMock: boolean;
  format?: string;
  bytesCount: number;
}

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB max per frame

/**
 * Validates that an identifier contains only alphanumeric characters, underscores, and hyphens.
 * Strictly prevents path traversal attacks (e.g. "../", "\\", null bytes).
 */
export function sanitizeIdentifier(id: string): string {
  if (!id || typeof id !== "string") {
    throw new Error("Invalid identifier: Identifier must be a non-empty string.");
  }
  // Remove any whitespace
  const trimmed = id.trim();
  // Check for safe characters only (1 to 64 chars)
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(trimmed)) {
    throw new Error(`Invalid identifier '${trimmed}'. Must only contain letters, numbers, underscores, or hyphens (max 64 chars).`);
  }
  return trimmed;
}

export type SupportedImageFormat = "jpeg" | "png" | "webp";

/**
 * Validates image content via magic bytes header inspection.
 * Prevents disguised executable uploads (e.g., .php or .sh files with image/jpeg Content-Type).
 */
export function validateImageMagicBytes(buffer: Buffer): { valid: boolean; format?: SupportedImageFormat; error?: string } {
  if (!buffer || buffer.length < 8) {
    return { valid: false, error: "Image file is too small or empty." };
  }

  if (buffer.length > MAX_IMAGE_SIZE_BYTES) {
    return { valid: false, error: `Image file exceeds maximum allowed size of ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB.` };
  }

  // 1. JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, format: "jpeg" };
  }

  // 2. PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, format: "png" };
  }

  // 3. WebP: RIFF ... WEBP
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { valid: true, format: "webp" };
  }

  return { valid: false, error: "Invalid image format: Magic bytes signature did not match JPEG, PNG, or WebP." };
}

export class StorageService {
  /**
   * Securely saves an image buffer.
   * If Firebase is configured: uploads to private Google Cloud Storage bucket with metadata and returns a signed read URL.
   * If Firebase is not configured (local dev): writes the image to a private storage directory outside public/
   * and returns an authenticated internal serving URL.
   */
  static async saveImage(
    buffer: Buffer,
    deviceId: string,
    eventId: string,
    declaredContentType = "image/jpeg"
  ): Promise<StoredImageResult> {
    // 1. Strict identifier sanitization
    const safeDeviceId = sanitizeIdentifier(deviceId);
    const safeEventId = sanitizeIdentifier(eventId);

    // 2. Magic bytes validation
    const magicCheck = validateImageMagicBytes(buffer);
    if (!magicCheck.valid) {
      throw new Error(`Security validation failed: ${magicCheck.error}`);
    }

    const format = magicCheck.format || "jpeg";
    const extension = format === "jpeg" ? "jpg" : format;
    const contentType = `image/${format}`;
    const storagePath = `captures/${safeDeviceId}/${safeEventId}.${extension}`;

    // 3. Firebase Cloud Storage (Production Mode)
    if (isFirebaseConfigured()) {
      const storage = getAdminStorage();
      if (storage) {
        const bucket = storage.bucket();
        const bucketFile = bucket.file(storagePath);

        // Upload WITHOUT public: true (preserves private access and satisfies Uniform Bucket-Level Access)
        await bucketFile.save(buffer, {
          contentType,
          metadata: {
            deviceId: safeDeviceId,
            eventId: safeEventId,
            format,
            uploadedAt: new Date().toISOString(),
          },
        });

        // Generate signed URL valid for 7 days
        const [signedUrl] = await bucketFile.getSignedUrl({
          action: "read",
          expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
        });

        return {
          storagePath,
          imageUrl: signedUrl,
          isMock: false,
          format,
          bytesCount: buffer.length,
        };
      }
    }

    // 4. Secure Local Filesystem Storage (Stored OUTSIDE public/ directory to prevent unauthenticated static serving)
    try {
      const baseStorageDir = path.resolve(process.cwd(), "storage", "captures");
      const targetDir = path.resolve(baseStorageDir, safeDeviceId);
      const localFilePath = path.resolve(targetDir, `${safeEventId}.${extension}`);

      // Path containment verification
      if (!localFilePath.startsWith(baseStorageDir)) {
        throw new Error("Path traversal security violation: File path escaped base storage directory.");
      }

      await fs.promises.mkdir(targetDir, { recursive: true });
      await fs.promises.writeFile(localFilePath, buffer);

      // Return authenticated proxy serving route
      const imageUrl = `/api/images/serve?deviceId=${safeDeviceId}&eventId=${safeEventId}&ext=${extension}`;

      return {
        storagePath,
        imageUrl,
        isMock: false,
        format,
        bytesCount: buffer.length,
      };
    } catch (err: any) {
      console.warn("[StorageService] Could not write local file storage:", err?.message || err);
      // Data URL fallback to prevent data loss in restricted filesystems
      return {
        storagePath,
        imageUrl: `data:${contentType};base64,${buffer.toString("base64")}`,
        isMock: false,
        format,
        bytesCount: buffer.length,
      };
    }
  }

  /**
   * Retrieves a locally stored image file with path containment check.
   */
  static async getLocalImageFile(deviceId: string, eventId: string, ext = "jpg"): Promise<{ buffer: Buffer; contentType: string } | null> {
    const safeDeviceId = sanitizeIdentifier(deviceId);
    const safeEventId = sanitizeIdentifier(eventId);
    const safeExt = ext.replace(/[^a-zA-Z0-9]/g, "");

    const baseStorageDir = path.resolve(process.cwd(), "storage", "captures");
    const localFilePath = path.resolve(baseStorageDir, safeDeviceId, `${safeEventId}.${safeExt}`);

    if (!localFilePath.startsWith(baseStorageDir)) {
      throw new Error("Path traversal detected.");
    }

    try {
      const buffer = await fs.promises.readFile(localFilePath);
      const contentType = safeExt === "png" ? "image/png" : safeExt === "webp" ? "image/webp" : "image/jpeg";
      return { buffer, contentType };
    } catch {
      return null;
    }
  }
}
