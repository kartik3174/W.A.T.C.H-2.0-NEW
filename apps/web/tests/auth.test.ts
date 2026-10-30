import { describe, it, expect, beforeEach } from "vitest";
import {
  AuthService,
  createSessionToken,
  verifySessionToken,
  checkLoginRateLimit,
  recordFailedLogin,
  resetLoginRateLimit,
  hashPassword,
  verifyPassword,
} from "../lib/auth-service";

describe("User Authentication & Session Security", () => {
  beforeEach(() => {
    AuthService.initializeBootstrapAccounts();
  });

  it("hashes and verifies passwords using constant-time crypto", () => {
    const pwd = "TestSecurePassword#2026!";
    const { hash, salt } = hashPassword(pwd);

    expect(hash).toBeDefined();
    expect(salt).toBeDefined();
    expect(verifyPassword(pwd, hash, salt)).toBe(true);
    expect(verifyPassword("WrongPassword", hash, salt)).toBe(false);
  });

  it("authenticates authorized administrator credentials", async () => {
    const result = await AuthService.authenticateUser(
      "admin@watch.conservation",
      "ConservationAdmin#2026!"
    );

    expect(result.sessionToken).toBeDefined();
    expect(result.user.email).toBe("admin@watch.conservation");
    expect(result.user.role).toBe("administrator");
    expect((result.user as any).passwordHash).toBeUndefined(); // Never leak hashes
  });

  it("authenticates authorized operator credentials", async () => {
    const result = await AuthService.authenticateUser(
      "operator@watch.conservation",
      "FieldOperator#2026!"
    );

    expect(result.sessionToken).toBeDefined();
    expect(result.user.role).toBe("operator");
  });

  it("rejects incorrect password with generic error message", async () => {
    await expect(
      AuthService.authenticateUser("admin@watch.conservation", "IncorrectPassword123!")
    ).rejects.toThrow("Invalid credentials or unauthorized account.");
  });

  it("rejects unknown user not on the restricted allowlist", async () => {
    await expect(
      AuthService.authenticateUser("stranger@external.domain", "AnyPassword#123")
    ).rejects.toThrow("Invalid credentials or unauthorized account.");
  });

  it("creates, signs, and verifies tamper-proof session tokens", () => {
    const token = createSessionToken({
      uid: "usr-test-123",
      email: "test@watch.conservation",
      displayName: "Test User",
      role: "viewer",
    });

    const verified = verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.email).toBe("test@watch.conservation");
    expect(verified?.role).toBe("viewer");

    // Tampered signature must fail verification
    const parts = token.split(".");
    const tampered = `${parts[0]}.invalidSignatureHex`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it("enforces brute-force rate limiting after 5 consecutive failed attempts", () => {
    const testIpKey = "test-rate-limit-client";
    resetLoginRateLimit(testIpKey);

    for (let i = 0; i < 5; i++) {
      recordFailedLogin(testIpKey);
    }

    const check = checkLoginRateLimit(testIpKey);
    expect(check.allowed).toBe(false);
    expect(check.remainingAttempts).toBe(0);
    expect(check.retryAfterSeconds).toBeGreaterThan(0);

    resetLoginRateLimit(testIpKey);
    const postReset = checkLoginRateLimit(testIpKey);
    expect(postReset.allowed).toBe(true);
  });

  it("prevents disabled accounts from authenticating", async () => {
    // Create temporary account
    const email = "temp-disabled@watch.conservation";
    await AuthService.createAuthorizedUser({
      email,
      displayName: "Temp User",
      role: "viewer",
      passwordPlain: "Temporary#12345",
    });

    // Disable account
    await AuthService.setAccountDisabled(email, true);

    await expect(
      AuthService.authenticateUser(email, "Temporary#12345")
    ).rejects.toThrow("Account has been suspended.");
  });
});
