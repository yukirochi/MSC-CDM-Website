import { OAuth2Client } from "google-auth-library"
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"

type VercelRequest = IncomingMessage & { body: unknown }
type VercelResponse = ServerResponse & {
  json: (body: unknown) => VercelResponse
  status: (statusCode: number) => VercelResponse
}

const defaultSpreadsheetId =
  "1-BQh1Lewx_OCfSyRxQXOTIpQSMhxC8_Nc3acUmWrtPQ"
const applicantDeclaration =
  "I have read, understood, and agree to the terms of this Data Privacy Consent Notice, and I hereby give my consent to Microsoft Student Community – Colegio de Montalban to collect, process, and store my personal information and supporting documents in accordance with Republic Act No. 10173."
const userIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const registrationHeaders = [
  "Submission ID",
  "Submitted At",
  "Full Name",
  "Preferred Name",
  "Personal Email",
  "School Email",
  "Mobile Number",
  "Facebook / Messenger Link",
  "Home Address",
  "Date of Birth",
  "Emergency Contact",
  "Student ID",
  "Program / Course",
  "Year Level",
  "Section",
  "Other Section",
  "Expected Graduation Year",
  "Skill Level",
  "Areas of Interest",
  "Microsoft Tools",
  "GitHub Username",
  "LinkedIn / Portfolio Link",
  "Previous Community",
  "Motivation",
  "Learning Goals",
  "Contribution",
  "Activities",
  "Committees",
  "Availability",
  "Membership Agreements",
  "CV Storage Path",
  "OVRF / COE Storage Path",
  "Letter of Intent Storage Path",
  "Privacy Consent",
  "Signature",
  "Consent Date",
  "Supabase User ID",
]

export class RequestError extends Error {
  readonly status: number

  constructor(
    message: string,
    status: number
  ) {
    super(message)
    this.status = status
  }
}

function getConfiguration() {
  const oauthClientId = process.env.GOOGLE_OAUTH_CLIENT_ID
  const oauthClientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET
  const oauthRefreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN
  const spreadsheetId =
    process.env.REGISTRATION_SHEET_ID || defaultSpreadsheetId
  const tabName = process.env.REGISTRATION_SHEET_TAB || "Applications"
  const allowedOrigin = process.env.REGISTRATION_ALLOWED_ORIGIN
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY
  const permitSecret = process.env.REGISTRATION_TOKEN_SECRET

  if (
    !oauthClientId ||
    !oauthClientSecret ||
    !oauthRefreshToken ||
    !spreadsheetId ||
    !allowedOrigin ||
    !turnstileSecret ||
    !permitSecret ||
    permitSecret.length < 32
  ) {
    throw new RequestError(
      "Registration is not configured. Contact the site administrator.",
      503
    )
  }

  return {
    oauthClientId,
    oauthClientSecret,
    oauthRefreshToken,
    spreadsheetId,
    tabName,
    allowedOrigin,
    turnstileSecret,
    permitSecret,
  }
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

async function verifyHuman(
  body: Record<string, unknown>,
  request: VercelRequest,
  config: ReturnType<typeof getConfiguration>,
  origin: string
) {
  const captchaToken = getText(body, "captchaToken", 2048, true)
  const forwardedFor = request.headers["x-forwarded-for"]
  const remoteIp =
    typeof forwardedFor === "string" ? forwardedFor.split(",")[0].trim() : ""
  const parameters = new URLSearchParams({
    secret: config.turnstileSecret,
    response: captchaToken,
  })
  if (remoteIp) parameters.set("remoteip", remoteIp)

  const response = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    { method: "POST", body: parameters }
  )
  if (!response.ok) {
    throw new RequestError("Could not verify the bot check. Please try again.", 502)
  }
  const result = (await response.json()) as {
    success?: boolean
    hostname?: string
    action?: string
  }
  const expectedHost = new URL(origin).hostname
  if (
    result.success !== true ||
    result.hostname !== expectedHost ||
    result.action !== "registration"
  ) {
    throw new RequestError("The bot check failed. Please try again.", 400)
  }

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

function requirePermit(
  body: Record<string, unknown>,
  permitSecret: string,
  origin: string
) {
  const permit = getText(body, "permit", 2048, true)
  const [payload, signature, extra] = permit.split(".")
  if (!payload || !signature || extra) {
    throw new RequestError("Please complete the bot check and try again.", 400)
  }

  const expectedSignature = createHmac("sha256", permitSecret)
    .update(payload)
    .digest()
  let actualSignature: Buffer
  try {
    actualSignature = Buffer.from(signature, "base64url")
  } catch {
    throw new RequestError("Please complete the bot check and try again.", 400)
  }
  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new RequestError("Please complete the bot check and try again.", 400)
  }

  let decoded: { expiresAt?: number; origin?: string }
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  } catch {
    throw new RequestError("Please complete the bot check and try again.", 400)
  }
  if (
    typeof decoded.expiresAt !== "number" ||
    decoded.expiresAt <= Date.now() ||
    decoded.origin !== origin
  ) {
    throw new RequestError("The bot check expired. Please try again.", 400)
  }
}

export function createMemberPermit(userId: string, submissionId: string) {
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

export function requireMemberPermit(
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
  const permit = getText(body, "memberPermit", 2048, true)
  const [payload, signature, extra] = permit.split(".")
  if (!payload || !signature || extra) {
    throw new RequestError("The member registration session is invalid.", 400)
  }

  const expectedSignature = createHmac("sha256", secret)
    .update(payload)
    .digest()
  const actualSignature = Buffer.from(signature, "base64url")
  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new RequestError("The member registration session is invalid.", 400)
  }

  let decoded: {
    expiresAt?: number
    userId?: string
    submissionId?: string
  }
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  } catch {
    throw new RequestError("The member registration session is invalid.", 400)
  }
  if (
    typeof decoded.expiresAt !== "number" ||
    decoded.expiresAt <= Date.now() ||
    decoded.userId !== userId ||
    decoded.submissionId !== submissionId
  ) {
    throw new RequestError("The member registration session expired.", 400)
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

function getRequestBody(request: VercelRequest): Record<string, unknown> {
  const body: unknown = request.body
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new RequestError("A JSON request body is required.", 400)
  }
  return body as Record<string, unknown>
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

function getEmail(body: Record<string, unknown>, key: string, required = false) {
  const email = getText(body, key, 320, required)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestError(`The ${key} field must be a valid email address.`, 400)
  }
  return email
}

function getHttpsUrl(
  body: Record<string, unknown>,
  key: string,
  required = false
) {
  const value = getText(body, key, 2000, required)
  if (!value) return ""
  try {
    if (new URL(value).protocol !== "https:") throw new Error()
  } catch {
    throw new RequestError(`The ${key} field must be a valid HTTPS URL.`, 400)
  }
  return value
}

function getStringList(
  body: Record<string, unknown>,
  key: string,
  maximumItems: number,
  required = false
): string[] {
  const value = body[key]
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    if (required) throw new RequestError(`Select at least one ${key}.`, 400)
    return []
  }
  const items = value.map((item) => item.trim()).filter(Boolean)
  if (items.length > maximumItems || items.some((item) => item.length > 200)) {
    throw new RequestError(`The ${key} selection is invalid.`, 400)
  }
  if (required && items.length === 0) {
    throw new RequestError(`Select at least one ${key}.`, 400)
  }
  return items
}

function getStoragePaths(
  body: Record<string, unknown>,
  userId: string
): { cv: string; ovrf: string; letter: string } {
  const value = body.files
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new RequestError("All required documents must be uploaded.", 400)
  }
  const files = value as Record<string, unknown>
  const rawPaths = {
    cv: files.cv,
    ovrf: files.ovrf,
    letter: files.letter,
  }
  if (
    typeof rawPaths.cv !== "string" ||
    typeof rawPaths.ovrf !== "string" ||
    typeof rawPaths.letter !== "string"
  ) {
    throw new RequestError("All required documents must be uploaded.", 400)
  }
  const paths = {
    cv: rawPaths.cv,
    ovrf: rawPaths.ovrf,
    letter: rawPaths.letter,
  }
  const validPaths = [
    new RegExp(`^${userId}/cv_\\d+\\.pdf$`, "i").test(paths.cv),
    new RegExp(
      `^${userId}/ovrf_\\d+\\.(png|jpe?g|gif|webp|bmp|heic|avif)$`,
      "i"
    ).test(paths.ovrf),
    new RegExp(
      `^${userId}/letter_\\d+\\.(pdf|png|jpe?g|gif|webp|bmp|heic|avif)$`,
      "i"
    ).test(paths.letter),
  ]
  if (validPaths.some((valid) => !valid)) {
    throw new RequestError("The uploaded document paths are invalid.", 400)
  }
  return paths
}

function getGoogleAuth() {
  const { oauthClientId, oauthClientSecret, oauthRefreshToken } =
    getConfiguration()
  const client = new OAuth2Client(oauthClientId, oauthClientSecret)
  client.setCredentials({ refresh_token: oauthRefreshToken })
  return client
}

function getRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined
}

function getSafeGoogleErrorField(value: unknown) {
  return typeof value === "string" &&
    /^[A-Za-z0-9_.\x5B\x5D]{1,160}$/.test(value)
    ? value
    : undefined
}

async function getGoogleErrorDetails(response: Response) {
  let payload: unknown
  try {
    payload = await response.json()
  } catch (error) {
    if (error instanceof SyntaxError) return []
    throw error
  }
  const googleError = getRecord(getRecord(payload)?.error)
  if (!googleError) return []

  const details: string[] = []
  const status = getSafeGoogleErrorField(googleError.status)
  if (status) details.push(status)

  if (Array.isArray(googleError.errors)) {
    const reason = googleError.errors
      .map((item) => getRecord(item)?.reason)
      .map(getSafeGoogleErrorField)
      .find((value) => value !== undefined)
    if (reason) details.push(`reason: ${reason}`)
  }

  if (Array.isArray(googleError.details)) {
    for (const detail of googleError.details) {
      const violations = getRecord(detail)?.fieldViolations
      if (!Array.isArray(violations)) continue
      const field = violations
        .map((violation) => getRecord(violation)?.field)
        .map(getSafeGoogleErrorField)
        .find((value) => value !== undefined)
      if (field) {
        details.push(`field: ${field}`)
        break
      }
    }
  }
  return details
}

async function googleFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const auth = getGoogleAuth()
  const token = await auth.getAccessToken()
  if (!token.token) {
    throw new RequestError("Could not authenticate with Google.", 502)
  }

  const response = await fetch(`https://sheets.googleapis.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token.token}`,
      ...init.headers,
    },
  })
  if (!response.ok) {
    const details = await getGoogleErrorDetails(response)
    throw new RequestError(
      `Google Sheets rejected the request (HTTP ${response.status}${details.length ? `; ${details.join("; ")}` : ""}). Check the request details and OAuth account access.`,
      502
    )
  }
  return response
}

function escapeSheetName(name: string) {
  return `'${name.replace(/'/g, "''")}'`
}

async function ensureRegistrationTab() {
  const { spreadsheetId, tabName } = getConfiguration()
  let spreadsheet = await googleFetch(
    `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId%2Ctitle%2CgridProperties(columnCount))`
  )
  let metadata = (await spreadsheet.json()) as {
    sheets?: Array<{
      properties?: {
        title?: string
        sheetId?: number
        gridProperties?: { columnCount?: number }
      }
    }>
  }
  const hasTab = metadata.sheets?.some(
    (sheet) => sheet.properties?.title === tabName
  )

  if (!hasTab) {
    await googleFetch(
      `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: [{ addSheet: { properties: { title: tabName } } }],
        }),
      }
    )
    spreadsheet = await googleFetch(
      `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId%2Ctitle%2CgridProperties(columnCount))`
    )
    metadata = (await spreadsheet.json()) as {
      sheets?: Array<{
        properties?: {
          title?: string
          sheetId?: number
          gridProperties?: { columnCount?: number }
        }
      }>
    }
  }

  const sheetProperties = metadata.sheets?.find(
    (sheet) => sheet.properties?.title === tabName
  )?.properties
  const sheetId = sheetProperties?.sheetId
  if (typeof sheetId !== "number") {
    throw new RequestError("Google did not return the registration tab ID.", 502)
  }
  if (
    typeof sheetProperties.gridProperties?.columnCount === "number" &&
    sheetProperties.gridProperties.columnCount < registrationHeaders.length
  ) {
    await googleFetch(
      `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: [
            {
              updateSheetProperties: {
                properties: {
                  sheetId,
                  gridProperties: { columnCount: registrationHeaders.length },
                },
                fields: "gridProperties.columnCount",
              },
            },
          ],
        }),
      }
    )
  }

  const quotedTab = escapeSheetName(tabName)
  const headerResponse = await googleFetch(
    `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${quotedTab}!1:1`)}`
  )
  const headerData = (await headerResponse.json()) as { values?: string[][] }
  const existingHeaders = headerData.values?.[0] ?? []
  if (existingHeaders.length === 0) {
    await googleFetch(
      `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${quotedTab}!A1`)}?valueInputOption=RAW`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values: [registrationHeaders] }),
      }
    )
  } else if (
    existingHeaders.length !== registrationHeaders.length ||
    existingHeaders.some((header, index) => header.trim() !== registrationHeaders[index])
  ) {
    throw new RequestError(
      `The "${tabName}" tab has different columns. Update its first row to the expected registration headers or use an empty tab.`,
      409
    )
  }
  return { quotedTab, sheetId }
}

async function appendRegistrationRow(
  values: string[],
  config: ReturnType<typeof getConfiguration>
) {
  const { sheetId } = await ensureRegistrationTab()
  if (values.length !== registrationHeaders.length) {
    throw new RequestError("The registration row has an invalid number of columns.", 500)
  }
  await googleFetch(
    `/v4/spreadsheets/${encodeURIComponent(config.spreadsheetId)}:batchUpdate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: [
          {
            appendCells: {
              sheetId,
              rows: [
                {
                  values: values.map((value) => ({
                    userEnteredValue: { stringValue: value },
                  })),
                },
              ],
              fields: "userEnteredValue",
            },
          },
        ],
      }),
    }
  )
  return { submissionId: values[0] }
}

async function submitRegistration(body: Record<string, unknown>) {
  const config = getConfiguration()
  if (body.privacyConsent !== true) {
    throw new RequestError("Privacy consent is required.", 400)
  }

  const fullName = getText(body, "fullName", 200, true)
  const personalEmail = getEmail(body, "personalEmail", true)
  const studentId = getText(body, "studentId", 8, true)
  if (!/^\d{2}-\d{5}$/.test(studentId)) {
    throw new RequestError("The studentId field must match the format 00-00000.", 400)
  }

  const userId = getText(body, "userId", 36, true)
  if (!userIdPattern.test(userId)) {
    throw new RequestError("The Supabase user ID is invalid.", 400)
  }
  const submissionId = getText(body, "submissionId", 36, true)
  if (!userIdPattern.test(submissionId)) {
    throw new RequestError("The submission ID is invalid.", 400)
  }
  const files = getStoragePaths(body, userId)

  const dateOfBirth = getText(body, "dateOfBirth", 30, true)
  const parsedBirthDate = new Date(`${dateOfBirth}T00:00:00.000Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) ||
    Number.isNaN(parsedBirthDate.getTime()) ||
    parsedBirthDate.toISOString().slice(0, 10) !== dateOfBirth ||
    parsedBirthDate.getTime() > Date.now()
  ) {
    throw new RequestError("The dateOfBirth field is invalid.", 400)
  }
  const consentDate = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
  }).format(new Date())
  const graduationYear = getText(body, "graduationYear", 10, true)
  if (
    !/^\d{4}$/.test(graduationYear) ||
    Number(graduationYear) < new Date().getFullYear()
  ) {
    throw new RequestError("The graduationYear field is invalid.", 400)
  }

  const values = [
    submissionId,
    new Date().toISOString(),
    fullName,
    getText(body, "preferredName", 120),
    personalEmail,
    getEmail(body, "schoolEmail"),
    getText(body, "mobileNumber", 60, true),
    getHttpsUrl(body, "facebookLink", true),
    getText(body, "homeAddress", 1000, true),
    dateOfBirth,
    getText(body, "emergencyContact", 100),
    studentId,
    getText(body, "program", 120, true),
    getText(body, "yearLevel", 40, true),
    getText(body, "section", 80, true),
    getText(body, "sectionOther", 100),
    graduationYear,
    getText(body, "skillLevel", 40, true),
    getStringList(body, "interestAreas", 20, true).join("; "),
    getStringList(body, "microsoftTools", 20, true).join("; "),
    getText(body, "githubUsername", 100),
    getHttpsUrl(body, "portfolioLink"),
    getText(body, "previousCommunity", 2000),
    getText(body, "whyJoin", 5000, true),
    getText(body, "learningGoals", 3000, true),
    getText(body, "contribution", 3000, true),
    getStringList(body, "activities", 20, true).join("; "),
    getStringList(body, "committees", 20, true).join("; "),
    getStringList(body, "availability", 20, true).join("; "),
    getStringList(body, "membershipAgreements", 10, true).join("; "),
    files.cv,
    files.ovrf,
    files.letter,
    applicantDeclaration,
    getText(body, "signature", 200, true),
    consentDate,
    userId,
  ]

  return appendRegistrationRow(values, config)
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
    const knownActions = [
      "verify-human",
      "submit",
    ]
    action =
      typeof body.action === "string" && knownActions.includes(body.action)
        ? body.action
        : "unknown"

    let result: unknown
    switch (body.action) {
      case "verify-human":
        result = await verifyHuman(body, request, config, origin)
        break
      case "submit":
        requirePermit(body, config.permitSecret, origin)
        result = await submitRegistration(body)
        break
      default:
        throw new RequestError("The registration action is invalid.", 400)
    }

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
