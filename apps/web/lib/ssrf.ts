/**
 * Server-Side Request Forgery (SSRF) Validation Utility
 * Validates and constrains network targets for IoT device probing.
 */

export interface ParsedIPv4 {
  valid: boolean;
  ip?: string;
  port?: number;
  error?: string;
}

/**
 * Validates and parses an IPv4 string.
 * Strictly disallows hostnames, URLs, octal/hex notation, and dangerous IP spaces.
 */
export function parseIPv4(target: string): ParsedIPv4 {
  if (!target || typeof target !== "string") {
    return { valid: false, error: "Target must be a non-empty string." };
  }

  // Strip any leading protocol or trailing slashes
  const clean = target.replace(/^https?:\/\//i, "").replace(/\/.*$/, "").trim();

  // Strict regex: 4 numeric octets and optional port
  const match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/);
  if (!match) {
    return { valid: false, error: "Target must be a valid numeric IPv4 address (hostnames and URLs are forbidden)." };
  }

  const octets = [parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10), parseInt(match[4], 10)];
  for (const oct of octets) {
    if (oct < 0 || oct > 255) {
      return { valid: false, error: "IPv4 octets must be in the range 0-255." };
    }
  }

  let port = 80;
  if (match[5]) {
    port = parseInt(match[5], 10);
    if (port < 1 || port > 65535) {
      return { valid: false, error: "Port must be in the range 1-65535." };
    }
  }

  // SSRF Protection: Block dangerous IP spaces
  // 1. Loopback addresses (127.0.0.0/8)
  if (octets[0] === 127) {
    return { valid: false, error: "Probing loopback addresses (127.0.0.0/8) is strictly forbidden." };
  }

  // 2. Cloud Instance Metadata and Link-Local (169.254.0.0/16) - covers 169.254.169.254 (AWS, GCP, Azure, OpenStack)
  if (octets[0] === 169 && octets[1] === 254) {
    return { valid: false, error: "Probing link-local and cloud metadata services (169.254.0.0/16) is strictly forbidden." };
  }

  // 3. Zero network (0.0.0.0/8)
  if (octets[0] === 0) {
    return { valid: false, error: "Probing zero network addresses is strictly forbidden." };
  }

  // 4. Multicast (224.0.0.0/4) and Broadcast (255.255.255.255)
  if (octets[0] >= 224) {
    return { valid: false, error: "Probing multicast or broadcast addresses is strictly forbidden." };
  }

  const ipStr = `${octets[0]}.${octets[1]}.${octets[2]}.${octets[3]}`;
  return { valid: true, ip: port === 80 ? ipStr : `${ipStr}:${port}`, port };
}

export function isPrivateSubnet(ip: string): boolean {
  return (
    /^192\.168\./.test(ip) ||
    /^10\./.test(ip) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip)
  );
}
