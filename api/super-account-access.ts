import {
  createHmac,
  timingSafeEqual,
} from "node:crypto"
import { RequestError } from "./registration.js"

const tokenLifetimeMs = 15 * 60 * 1000

function getSecret(): string {
  const secret = process.env.REGISTRATION_TOKEN_SECRET
  if (!secret || secret.length < 32) {
    throw new RequestError(
      "Super account access is not configured. Contact the site administrator.",
      503
    )
  }
  return secret
}

function timingSafeTextEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  )
}

export function verifySuperAccountPassword(password: string): boolean {
  const expectedPassword = process.env.SUPER_ACCOUNT_PASSWORD
  if (!expectedPassword) {
    throw new RequestError(
      "Super account access is not configured. Contact the site administrator.",
      503
    )
  }
  return timingSafeTextEqual(password, expectedPassword)
}

export function createSuperAccountAccessToken(adminUserId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      adminUserId,
      expiresAt: Date.now() + tokenLifetimeMs,
    })
  ).toString("base64url")
  const signature = createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url")
  return `${payload}.${signature}`
}

export function verifySuperAccountAccessToken(
  token: unknown,
  adminUserId: string
): boolean {
  if (typeof token !== "string") return false
  const parts = token.split(".")
  if (parts.length !== 2) return false

  try {
    const expectedSignature = createHmac("sha256", getSecret())
      .update(parts[0])
      .digest()
    const actualSignature = Buffer.from(parts[1], "base64url")
    if (
      expectedSignature.length !== actualSignature.length ||
      !timingSafeEqual(expectedSignature, actualSignature)
    ) {
      return false
    }

    const payload = JSON.parse(
      Buffer.from(parts[0], "base64url").toString("utf8")
    ) as { adminUserId?: unknown; expiresAt?: unknown }
    return (
      payload.adminUserId === adminUserId &&
      typeof payload.expiresAt === "number" &&
      payload.expiresAt > Date.now()
    )
  } catch {
    return false
  }
}
