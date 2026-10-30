/**
 * Environment Variable Validation for W.A.T.C.H. Web Application
 * Ensures critical secrets and configurations are validated at startup
 * and prevents insecure fallback credentials in production deployments.
 */

export interface EnvValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const INSECURE_DEFAULT_SECRETS = [
  "watch-session-secret-change-in-production-salt-9812739",
  "your_secure_session_secret_for_cookie_signing_replace_in_production",
  "your_secure_device_token_here_replace_in_production",
  "YOUR_SECURE_DEVICE_TOKEN_FROM_SERVER_ENV",
  "test-secret-token-12345",
  "ConservationAdmin#2026!",
  "FieldOperator#2026!",
];

export function validateEnvironment(env: Record<string, string | undefined> = process.env): EnvValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const isProduction = env.NODE_ENV === "production";

  // 1. Validate SESSION_SECRET
  const sessionSecret = env.SESSION_SECRET;
  if (!sessionSecret) {
    if (isProduction) {
      errors.push("SESSION_SECRET is required in production but is not set.");
    } else {
      warnings.push("SESSION_SECRET is not set. A development fallback will be used.");
    }
  } else if (INSECURE_DEFAULT_SECRETS.includes(sessionSecret)) {
    if (isProduction) {
      errors.push("SESSION_SECRET is set to a known insecure default value. Provide a unique cryptographically secure secret.");
    } else {
      warnings.push("SESSION_SECRET is set to an example placeholder.");
    }
  } else if (sessionSecret.length < 32) {
    if (isProduction) {
      errors.push("SESSION_SECRET is too short (must be at least 32 characters in production).");
    } else {
      warnings.push("SESSION_SECRET should ideally be at least 32 characters.");
    }
  }

  // 2. Validate API_DEVICE_TOKEN
  const deviceToken = env.API_DEVICE_TOKEN;
  const isHardwareMode = env.WATCH_MODE === "hardware" || env.NEXT_PUBLIC_WATCH_MODE === "hardware";
  if (!deviceToken) {
    if (isProduction || isHardwareMode) {
      errors.push("API_DEVICE_TOKEN is required in production/hardware mode for device authentication but is not set.");
    } else {
      warnings.push("API_DEVICE_TOKEN is not configured. Device ingestion endpoints will return 500 until configured.");
    }
  } else if (INSECURE_DEFAULT_SECRETS.includes(deviceToken)) {
    if (isProduction || isHardwareMode) {
      errors.push("API_DEVICE_TOKEN is set to a known placeholder. Provide a dedicated secure token.");
    } else {
      warnings.push("API_DEVICE_TOKEN is using an example placeholder.");
    }
  } else if (deviceToken.length < 16) {
    if (isProduction) {
      errors.push("API_DEVICE_TOKEN must be at least 16 characters in production.");
    }
  }

  // 3. Validate Initial Admin Credentials (if provided)
  const initialAdminPass = env.INITIAL_ADMIN_PASSWORD;
  if (initialAdminPass && INSECURE_DEFAULT_SECRETS.includes(initialAdminPass) && isProduction) {
    errors.push("INITIAL_ADMIN_PASSWORD is set to the default example password in production. Change it or configure individual accounts.");
  }

  // 4. Validate Firebase Admin Configuration (if partially configured)
  const hasProjectId = Boolean(env.FIREBASE_PROJECT_ID);
  const hasClientEmail = Boolean(env.FIREBASE_CLIENT_EMAIL);
  const hasPrivateKey = Boolean(env.FIREBASE_PRIVATE_KEY);

  const anyFirebase = hasProjectId || hasClientEmail || hasPrivateKey;
  const allFirebase = hasProjectId && hasClientEmail && hasPrivateKey;

  if (anyFirebase && !allFirebase) {
    warnings.push("Firebase Admin is partially configured. FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY must all be provided together.");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Asserts that the environment is valid. Throws an error in production if invalid.
 */
export function assertValidEnvironment(): void {
  const result = validateEnvironment();
  if (!result.valid) {
    const errorMsg = `[CRITICAL SECURITY CONFIGURATION ERROR] Application startup halted:\n${result.errors.map((e) => ` - ${e}`).join("\n")}`;
    console.error(errorMsg);
    if (process.env.NODE_ENV === "production") {
      throw new Error(errorMsg);
    }
  }
}
