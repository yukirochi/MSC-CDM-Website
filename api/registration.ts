import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"

type VercelRequest = IncomingMessage & { body: unknown }
type VercelResponse = ServerResponse & {
  json: (body: unknown) => VercelResponse
  status: (statusCode: number) => VercelResponse
}

type RegistrationConfiguration = {
  allowedOrigin: string
  permitSecret: string
}

export class RequestError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function getConfiguration(): RegistrationConfiguration {
  const allowedOrigin = process.env.REGISTRATION_ALLOWED_ORIGIN
  const permitSecret = process.env.REGISTRATION_TOKEN_SECRET

  const missingVariables: string[] = []
  if (!allowedOrigin) missingVariables.push("REGISTRATION_ALLOWED_ORIGIN")
  if (!permitSecret) missingVariables.push("REGISTRATION_TOKEN_SECRET")
  const invalidVariables =
    permitSecret && permitSecret.length < 32
      ? ["REGISTRATION_TOKEN_SECRET"]
      : []

  if (missingVariables.length || invalidVariables.length) {
    console.error("Registration configuration is incomplete.", {
      missingEnvironmentVariables: missingVariables,
      invalidEnvironmentVariables: invalidVariables,
    })
    throw new RequestError(
      "Registration is not configured. Contact the site administrator.",
      503
    )
  }

  return { allowedOrigin, permitSecret }
}

function requireRegistrationEnabled() {
  if (
    process.env.REGISTRATION_ENABLED === "false" ||
    process.env.REGISTRATION_PRIVACY_NOTICE_APPROVED === "false"
  ) {
    throw new RequestError("Registration submissions are not open.", 503)
  }
}

function requireSameOrigin(
  request: IncomingMessage,
  allowedOrigin: string
): string {
  const requestOrigin = request.headers.origin
  let normalizedAllowedOrigin: string

  try {
    normalizedAllowedOrigin = new URL(allowedOrigin).origin
  } catch {
    throw new RequestError("The registration origin is misconfigured.", 503)
  }

  if (requestOrigin !== normalizedAllowedOrigin) {
    throw new RequestError("This request is not allowed.", 403)
  }
  return normalizedAllowedOrigin
}

function getText(
  body: Record<string, unknown>,
  key: string,
  maximumLength: number,
  required = false
): string {
  const value = body[key]
  if (typeof value !== "string") {
    if (required) throw new RequestError(`The ${key} field is required.`, 400)
    return ""
  }
  const trimmed = value.trim()
  if (required && !trimmed) {
    throw new RequestError(`The ${key} field is required.`, 400)
  }
  if (trimmed.length > maximumLength) {
    throw new RequestError(`The ${key} field is too long.`, 400)
  }
  return trimmed
}

function getRequestBody(request: VercelRequest): Record<string, unknown> {
  const body: unknown = request.body
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new RequestError("A JSON request body is required.", 400)
  }
  return body as Record<string, unknown>
}

function requirePermit(
  body: Record<string, unknown>,
  permitSecret: string,
  origin: string
) {
  const permit = getText(body, "permit", 2048, true)
  const [payload, signature, extra] = permit.split(".")
  if (!payload || !signature || extra) {
    throw new RequestError("The registration session is invalid.", 400)
  }

  const expectedSignature = createHmac("sha256", permitSecret)
    .update(payload)
    .digest()
  const actualSignature = Buffer.from(signature, "base64url")
  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new RequestError("The registration session is invalid.", 400)
  }

  let decoded: { expiresAt?: number; origin?: string }
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  } catch {
    throw new RequestError("The registration session is invalid.", 400)
  }
  if (
    typeof decoded.expiresAt !== "number" ||
    decoded.expiresAt <= Date.now() ||
    decoded.origin !== origin
  ) {
    throw new RequestError("The registration session expired. Please try again.", 400)
  }
}

function createRegistrationPermit(
  config: RegistrationConfiguration,
  origin: string
) {
  const payload = Buffer.from(
    JSON.stringify({
      expiresAt: Date.now() + 15 * 60 * 1000,
      origin,
      nonce: randomUUID(),
    })
  ).toString("base64url")
  const signature = createHmac("sha256", config.permitSecret)
    .update(payload)
    .digest("base64url")
  return { permit: `${payload}.${signature}` }
}

export function createApplicationPermit(userId: string, submissionId: string) {
  const secret = process.env.REGISTRATION_TOKEN_SECRET
  if (!secret || secret.length < 32) {
    throw new RequestError(
      "Registration is not configured. Contact the site administrator.",
      503
    )
  }
  const payload = Buffer.from(
    JSON.stringify({
      userId,
      submissionId,
      expiresAt: Date.now() + 60 * 60 * 1000,
    })
  ).toString("base64url")
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url")
  return `${payload}.${signature}`
}

export function requireApplicationPermit(
  body: Record<string, unknown>,
  userId: string,
  submissionId: string
) {
  const secret = process.env.REGISTRATION_TOKEN_SECRET
  if (!secret || secret.length < 32) {
    throw new RequestError(
      "Registration is not configured. Contact the site administrator.",
      503
    )
  }
  const permit = getText(body, "applicationPermit", 2048, true)
  const [payload, signature, extra] = permit.split(".")
  if (!payload || !signature || extra) {
    throw new RequestError("The applicant registration session is invalid.", 400)
  }

  const expectedSignature = createHmac("sha256", secret)
    .update(payload)
    .digest()
  const actualSignature = Buffer.from(signature, "base64url")
  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new RequestError("The applicant registration session is invalid.", 400)
  }

  let decoded: {
    expiresAt?: number
    userId?: string
    submissionId?: string
  }
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  } catch {
    throw new RequestError("The applicant registration session is invalid.", 400)
  }
  if (
    typeof decoded.expiresAt !== "number" ||
    decoded.expiresAt <= Date.now() ||
    decoded.userId !== userId ||
    decoded.submissionId !== submissionId
  ) {
    throw new RequestError("The applicant registration session expired.", 400)
  }
}

function getSafeErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown error"

  return error.message
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted URL]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted email]")
    .replace(/\b(?:Bearer\s+)?[A-Za-z0-9._~+/-]{32,}={0,2}\b/g, "[redacted]")
    .slice(0, 300)
}

export function authorizeMemberRegistration(
  request: IncomingMessage,
  body: Record<string, unknown>
) {
  requireRegistrationEnabled()

  const allowedOrigin = process.env.REGISTRATION_ALLOWED_ORIGIN
  const permitSecret = process.env.REGISTRATION_TOKEN_SECRET
  if (!allowedOrigin || !permitSecret || permitSecret.length < 32) {
    throw new RequestError(
      "Registration is not configured. Contact the site administrator.",
      503
    )
  }

  const origin = requireSameOrigin(request, allowedOrigin)
  requirePermit(body, permitSecret, origin)
}

export default async function handler(
  request: VercelRequest,
  response: VercelResponse
) {
  const requestId = randomUUID()
  let action = "parse-request"
  response.setHeader("X-Request-Id", requestId)
  response.setHeader("Cache-Control", "no-store")
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST")
    response.status(405).json({ error: "Method not allowed." })
    return
  }

  try {
    requireRegistrationEnabled()
    const config = getConfiguration()
    const origin = requireSameOrigin(request, config.allowedOrigin)
    const body = getRequestBody(request)
    action = body.action === "create-permit" ? "create-permit" : "unknown"
    if (body.action !== "create-permit") {
      throw new RequestError("The registration action is invalid.", 400)
    }

    const result = createRegistrationPermit(config, origin)
    response.status(200).json(result)
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 500
    console.error("Registration request failed.", {
      requestId,
      action,
      status,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: getSafeErrorMessage(error),
    })
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    response.status(500).json({
      error: "The registration could not be completed. Please try again later.",
    })
  }
}
