import { describe, it, expect } from "vitest";
import {
  sanitizeIdentifier,
  validateImageMagicBytes,
  MAX_IMAGE_SIZE_BYTES,
  StorageService,
} from "../lib/storage-service";

describe("Storage Security & Upload Validation", () => {
  it("strictly rejects path traversal characters in deviceId and eventId", () => {
    const malicious = [
      "../../etc/passwd",
      "..\\windows\\system32",
      "../captures/evil",
      "/root/secret",
      "device; rm -rf /",
      "id with spaces",
      "device\0nullbyte",
    ];

    for (const badId of malicious) {
      expect(() => sanitizeIdentifier(badId)).toThrow("Invalid identifier");
    }
  });

  it("accepts valid alphanumeric, hyphenated, and underscored identifiers", () => {
    const valid = ["WATCH-CAM-001", "WATCH_CAM_002", "evt-1698200-001", "node_99"];
    for (const goodId of valid) {
      expect(sanitizeIdentifier(goodId)).toBe(goodId);
    }
  });

  it("validates authentic JPEG magic bytes (FF D8 FF)", () => {
    const validJpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const res = validateImageMagicBytes(validJpegHeader);
    expect(res.valid).toBe(true);
    expect(res.format).toBe("jpeg");
  });

  it("validates authentic PNG magic bytes (89 50 4E 47)", () => {
    const validPngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const res = validateImageMagicBytes(validPngHeader);
    expect(res.valid).toBe(true);
    expect(res.format).toBe("png");
  });

  it("rejects malicious executable or text payloads masquerading as images", () => {
    const phpScript = Buffer.from("<?php system($_GET['cmd']); ?>");
    const bashScript = Buffer.from("#!/bin/bash\necho 'hacked'");
    const textFile = Buffer.from("Just plain text file content");

    expect(validateImageMagicBytes(phpScript).valid).toBe(false);
    expect(validateImageMagicBytes(bashScript).valid).toBe(false);
    expect(validateImageMagicBytes(textFile).valid).toBe(false);
  });

  it("rejects uploads exceeding the 5MB maximum file limit", () => {
    const oversizedBuffer = Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1024, 0xff);
    oversizedBuffer[0] = 0xff;
    oversizedBuffer[1] = 0xd8;
    oversizedBuffer[2] = 0xff;

    const res = validateImageMagicBytes(oversizedBuffer);
    expect(res.valid).toBe(false);
    expect(res.error).toContain("exceeds maximum allowed size");
  });

  it("saves real image outside public directory and returns authenticated route", async () => {
    const validJpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00,
    ]);

    const result = await StorageService.saveImage(
      validJpeg,
      "WATCH-SEC-001",
      `sec-evt-${Date.now()}`
    );

    expect(result.imageUrl).toBeDefined();
    // Image URL must be an authenticated internal route or signed URL, NOT a raw public folder URL!
    expect(result.imageUrl).not.toContain("/uploads/captures/");
    expect(result.imageUrl).toContain("/api/images/serve");
  });
});
