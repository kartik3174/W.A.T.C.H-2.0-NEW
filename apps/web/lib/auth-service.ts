import crypto from "crypto";
import { getAdminFirestore, isFirebaseConfigured } from "./firebase/admin";

export type UserRole = "administrator" | "operator" | "viewer";

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  disabled: boolean;
  createdAt: string;
  lastLoginAt?: string;
  passwordHash?: string;
  salt?: string;
}

export interface UserSession {
  uid: string;
  email: string;
  role: UserRole;
  displayName: string;
  exp: number; // Unix timestamp seconds
}

// In-Memory store for authorized users when Firebase is not configured
const inMemoryUsers = new Map<string, UserAccount>();

// Rate limiting store: maps IP or Email to failed attempt count and lockout timestamp
interface RateLimitRecord {
  attempts: number;
  lockoutUntil: number;
}
const loginRateLimits = new Map<string, RateLimitRecord>();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

const INSECURE_DEFAULT_SECRETS = [
  "watch-session-secret-change-in-production-salt-9812739",
  "your_secure_session_secret_for_cookie_signing_replace_in_production",
];

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction) {
    if (!secret || INSECURE_DEFAULT_SECRETS.includes(secret)) {
      throw new Error(
        "Security configuration error: Insecure or missing SESSION_SECRET in production. Set a unique, 32+ character SESSION_SECRET."
      );
    }
    return secret;
  }

  return secret || "watch-session-secret-change-in-production-salt-9812739";
}

/**
 * Hashes a plaintext password using crypto.scryptSync with a cryptographically secure random salt.
 */
export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}

/**
 * Constant-time password verification.
 */
export function verifyPassword(password: string, hash: string, salt: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64).toString("hex");
    const bufA = Buffer.from(derived, "hex");
    const bufB = Buffer.from(hash, "hex");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Creates an HMAC-SHA256 signed session token.
 */
export function createSessionToken(session: Omit<UserSession, "exp">, expiresInSeconds = 43200): string {
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const payloadObj: UserSession = { ...session, exp };
  const payloadStr = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const secret = getSessionSecret();
  const signature = crypto.createHmac("sha256", secret).update(payloadStr).digest("base64url");
  return `${payloadStr}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 session token and returns the payload if valid and unexpired.
 */
export function verifySessionToken(token: string): UserSession | null {
  if (!token || !token.includes(".")) return null;
  const [payloadStr, signature] = token.split(".");
  if (!payloadStr || !signature) return null;

  try {
    const secret = getSessionSecret();
    const expectedSig = crypto.createHmac("sha256", secret).update(payloadStr).digest("base64url");

    const bufSig = Buffer.from(signature, "utf8");
    const bufExp = Buffer.from(expectedSig, "utf8");
    if (bufSig.length !== bufExp.length || !crypto.timingSafeEqual(bufSig, bufExp)) {
      return null;
    }

    const payload: UserSession = JSON.parse(Buffer.from(payloadStr, "base64url").toString("utf8"));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp < now) {
      return null; // Expired session
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Validates password strength policy.
 */
export function isStrongPassword(password: string): { valid: boolean; error?: string } {
  if (!password || typeof password !== "string") {
    return { valid: false, error: "Password must be a non-empty string." };
  }
  if (password.length < 8) {
    return { valid: false, error: "Password must be at least 8 characters long." };
  }
  if (password.length > 128) {
    return { valid: false, error: "Password cannot exceed 128 characters." };
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  if (!hasUpper || !hasLower || (!hasNumber && !hasSpecial)) {
    return {
      valid: false,
      error: "Password must contain uppercase, lowercase, and at least one number or special character.",
    };
  }
  return { valid: true };
}

/**
 * Extracts and verifies the authenticated UserSession from request cookie headers.
 */
export function getSessionFromRequest(request: Request): UserSession | null {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/watch_session=([^;]+)/);
  const token = match ? match[1] : null;
  if (!token) return null;
  return verifySessionToken(token);
}

/**
 * Enforces role-based access control for API route handlers.
 * Returns { authorized: true, session } or { authorized: false, status, error }.
 */
export function requireRole(
  request: Request,
  allowedRoles: UserRole[] = ["administrator", "operator", "viewer"]
): { authorized: boolean; session?: UserSession; status: number; error: string } {
  const session = getSessionFromRequest(request);
  if (!session) {
    return {
      authorized: false,
      status: 401,
      error: "Authentication required. Please sign in to W.A.T.C.H.",
    };
  }
  if (!allowedRoles.includes(session.role)) {
    return {
      authorized: false,
      status: 403,
      error: `Access denied. Requires one of the following roles: ${allowedRoles.join(", ")}.`,
    };
  }
  return { authorized: true, session, status: 200, error: "" };
}

/**
 * Checks rate limiting for a client key (e.g. IP + email).
 */
export function checkLoginRateLimit(key: string): { allowed: boolean; remainingAttempts: number; retryAfterSeconds?: number } {
  const record = loginRateLimits.get(key);
  const now = Date.now();

  if (record) {
    if (record.lockoutUntil > now) {
      const retryAfterSeconds = Math.ceil((record.lockoutUntil - now) / 1000);
      return { allowed: false, remainingAttempts: 0, retryAfterSeconds };
    }
    // Lockout expired, reset
    if (record.lockoutUntil <= now && record.attempts >= MAX_FAILED_ATTEMPTS) {
      loginRateLimits.delete(key);
    }
  }

  const currentAttempts = record ? record.attempts : 0;
  return {
    allowed: true,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - currentAttempts),
  };
}

/**
 * Records a failed login attempt for rate limiting.
 */
export function recordFailedLogin(key: string): void {
  const record = loginRateLimits.get(key) || { attempts: 0, lockoutUntil: 0 };
  record.attempts += 1;
  if (record.attempts >= MAX_FAILED_ATTEMPTS) {
    record.lockoutUntil = Date.now() + LOCKOUT_DURATION_MS;
  }
  loginRateLimits.set(key, record);
}

/**
 * Resets rate limit records on successful login.
 */
export function resetLoginRateLimit(key: string): void {
  loginRateLimits.delete(key);
}

export class AuthService {
  /**
   * Resets in-memory users for testing isolation.
   */
  static resetUsersForTesting(): void {
    inMemoryUsers.clear();
  }

  /**
   * Initializes bootstrap accounts.
   * In production mode: Never seeds hardcoded default accounts or fallback passwords.
   * Only seeds an initial administrator if INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD are set.
   */
  static initializeBootstrapAccounts(): void {
    const isProduction = process.env.NODE_ENV === "production";

    if (isProduction) {
      const adminEmail = process.env.INITIAL_ADMIN_EMAIL;
      const adminPassword = process.env.INITIAL_ADMIN_PASSWORD;

      if (adminEmail && adminPassword && !inMemoryUsers.has(adminEmail)) {
        if (INSECURE_DEFAULT_SECRETS.includes(adminPassword)) {
          throw new Error("INITIAL_ADMIN_PASSWORD cannot be a known default password in production.");
        }
        const { hash, salt } = hashPassword(adminPassword);
        inMemoryUsers.set(adminEmail.toLowerCase().trim(), {
          uid: "usr-admin-bootstrap",
          email: adminEmail.toLowerCase().trim(),
          displayName: "System Administrator",
          role: "administrator",
          disabled: false,
          createdAt: new Date().toISOString(),
          passwordHash: hash,
          salt,
        });
      }
      return;
    }

    // Development / test / demo bootstrap accounts
    const adminEmail = process.env.INITIAL_ADMIN_EMAIL || "admin@watch.conservation";
    const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || "ConservationAdmin#2026!";

    if (!inMemoryUsers.has(adminEmail)) {
      const { hash, salt } = hashPassword(adminPassword);
      inMemoryUsers.set(adminEmail, {
        uid: "usr-admin-001",
        email: adminEmail,
        displayName: "Chief Conservation Warden",
        role: "administrator",
        disabled: false,
        createdAt: new Date().toISOString(),
        passwordHash: hash,
        salt,
      });
    }

    // Provision an operator account for field testing in non-production
    const operatorEmail = "operator@watch.conservation";
    if (!inMemoryUsers.has(operatorEmail)) {
      const { hash, salt } = hashPassword("FieldOperator#2026!");
      inMemoryUsers.set(operatorEmail, {
        uid: "usr-op-002",
        email: operatorEmail,
        displayName: "Field Station Operator",
        role: "operator",
        disabled: false,
        createdAt: new Date().toISOString(),
        passwordHash: hash,
        salt,
      });
    }
  }

  /**
   * Authenticates user credentials against the restricted allowlist.
   * Returns a valid session token on success, or throws an error on failure.
   */
  static async authenticateUser(
    email: string,
    passwordPlain: string
  ): Promise<{ sessionToken: string; user: Omit<UserAccount, "passwordHash" | "salt"> }> {
    this.initializeBootstrapAccounts();

    const normalizedEmail = email.toLowerCase().trim();

    // 1. Firebase Authentication & Firestore Allowlist (if configured)
    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      const userDoc = await db.collection("authorized_users").doc(normalizedEmail).get();

      if (!userDoc.exists) {
        throw new Error("Invalid credentials or unauthorized account.");
      }

      const userData = userDoc.data() as UserAccount;
      if (userData.disabled) {
        throw new Error("Account has been suspended. Contact your system administrator.");
      }

      if (!userData.passwordHash || !userData.salt) {
        throw new Error("Account is configured for external SSO authentication.");
      }

      const isValid = verifyPassword(passwordPlain, userData.passwordHash, userData.salt);
      if (!isValid) {
        throw new Error("Invalid credentials or unauthorized account.");
      }

      // Update last seen
      await db.collection("authorized_users").doc(normalizedEmail).update({
        lastLoginAt: new Date().toISOString(),
      });

      const sessionToken = createSessionToken({
        uid: userData.uid,
        email: userData.email,
        displayName: userData.displayName,
        role: userData.role,
      });

      const { passwordHash, salt, ...safeUser } = userData;
      return { sessionToken, user: safeUser };
    }

    // 2. In-Memory Store Authentication (Development / Local Hardware Mode)
    const localUser = inMemoryUsers.get(normalizedEmail);
    if (!localUser) {
      throw new Error("Invalid credentials or unauthorized account.");
    }

    if (localUser.disabled) {
      throw new Error("Account has been suspended. Contact your system administrator.");
    }

    if (!localUser.passwordHash || !localUser.salt) {
      throw new Error("Invalid credentials or unauthorized account.");
    }

    const isValid = verifyPassword(passwordPlain, localUser.passwordHash, localUser.salt);
    if (!isValid) {
      throw new Error("Invalid credentials or unauthorized account.");
    }

    localUser.lastLoginAt = new Date().toISOString();

    const sessionToken = createSessionToken({
      uid: localUser.uid,
      email: localUser.email,
      displayName: localUser.displayName,
      role: localUser.role,
    });

    const { passwordHash, salt, ...safeUser } = localUser;
    return { sessionToken, user: safeUser };
  }

  /**
   * Retrieves all authorized user accounts (Administrator only).
   */
  static async listAuthorizedUsers(): Promise<Omit<UserAccount, "passwordHash" | "salt">[]> {
    this.initializeBootstrapAccounts();

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      const snap = await db.collection("authorized_users").get();
      return snap.docs.map((d: { data: () => unknown }) => {
        const { passwordHash, salt, ...safe } = d.data() as UserAccount;
        return safe;
      });
    }

    return Array.from(inMemoryUsers.values()).map(({ passwordHash, salt, ...safe }) => safe);
  }

  /**
   * Creates or updates an authorized user (Administrator only).
   */
  static async createAuthorizedUser(params: {
    email: string;
    displayName: string;
    role: UserRole;
    passwordPlain: string;
  }): Promise<Omit<UserAccount, "passwordHash" | "salt">> {
    const normalizedEmail = params.email.toLowerCase().trim();
    const strength = isStrongPassword(params.passwordPlain);
    if (!strength.valid) {
      throw new Error(strength.error || "Password does not meet strength requirements.");
    }
    const { hash, salt } = hashPassword(params.passwordPlain);

    const newAccount: UserAccount = {
      uid: `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      email: normalizedEmail,
      displayName: params.displayName.trim(),
      role: params.role,
      disabled: false,
      createdAt: new Date().toISOString(),
      passwordHash: hash,
      salt,
    };

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("authorized_users").doc(normalizedEmail).set(newAccount);
    } else {
      inMemoryUsers.set(normalizedEmail, newAccount);
    }

    const { passwordHash, salt: s, ...safe } = newAccount;
    return safe;
  }

  /**
   * Toggles disabled state of an account.
   */
  static async setAccountDisabled(email: string, disabled: boolean): Promise<boolean> {
    const normalizedEmail = email.toLowerCase().trim();

    if (isFirebaseConfigured()) {
      const db = getAdminFirestore()!;
      await db.collection("authorized_users").doc(normalizedEmail).update({ disabled });
      return true;
    }

    const user = inMemoryUsers.get(normalizedEmail);
    if (user) {
      user.disabled = disabled;
      return true;
    }
    return false;
  }
}
