import type { IncomingMessage, ServerResponse } from "node:http"
import {
  authorizeMemberRegistration,
  RequestError,
} from "./registration.js"

type VercelRequest = IncomingMessage & { body: unknown }
type VercelResponse = ServerResponse & {
  json: (body: unknown) => VercelResponse
  status: (statusCode: number) => VercelResponse
}

type SupabaseConfiguration = {
  url: string
  anonKey: string
  serviceRoleKey: string
}

function getSupabaseConfiguration(): SupabaseConfiguration {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "")
  const anonKey = process.env.SUPABASE_ANON_KEY
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !anonKey || !serviceRoleKey) {
    throw new RequestError(
      "Supabase registration is not configured. Contact the site administrator.",
      503
    )
  }

  try {
    if (new URL(url).protocol !== "https:") throw new Error()
  } catch {
    throw new RequestError("The Supabase project URL is misconfigured.", 503)
  }

  return { url, anonKey, serviceRoleKey }
}

function getBody(request: VercelRequest): Record<string, unknown> {
  if (
    typeof request.body !== "object" ||
    request.body === null ||
    Array.isArray(request.body)
  ) {
    throw new RequestError("A JSON request body is required.", 400)
  }
  return request.body as Record<string, unknown>
}

function getText(
  body: Record<string, unknown>,
  key: string,
  maximumLength: number
): string {
  const value = body[key]
  if (typeof value !== "string" || !value.trim()) {
    throw new RequestError(`The ${key} field is required.`, 400)
  }
  const trimmed = value.trim()
  if (trimmed.length > maximumLength) {
    throw new RequestError(`The ${key} field is too long.`, 400)
  }
  return trimmed
}

function getRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

async function getResponsePayload(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

function getServiceError(payload: unknown): string | undefined {
  const record = getRecord(payload)
  const message =
    record?.msg ?? record?.message ?? record?.error_description ?? record?.error
  return typeof message === "string" && message.length <= 240
    ? message
    : undefined
}

function getUserId(payload: unknown): string {
  const payloadRecord = getRecord(payload)
  const user = getRecord(payloadRecord?.user) ?? payloadRecord
  const id = user?.id
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) {
    throw new RequestError("Supabase did not return a valid account ID.", 502)
  }
  if (Array.isArray(user?.identities) && user.identities.length === 0) {
    throw new RequestError(
      "An account with this email may already exist.",
      409
    )
  }
  return id
}

async function deleteSupabaseUser(
  userId: string,
  config: SupabaseConfiguration
) {
  const response = await fetch(
    `${config.url}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
      },
    }
  )
  if (!response.ok && response.status !== 404) {
    throw new RequestError(
      "The temporary Supabase account could not be removed.",
      502
    )
  }
}

async function deleteMemberProfile(
  userId: string,
  config: SupabaseConfiguration
) {
  const response = await fetch(
    `${config.url}/rest/v1/members?id=eq.${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        "Accept-Profile": "users",
      },
    }
  )
  if (!response.ok) {
    throw new RequestError("The Supabase member profile could not be removed.", 502)
  }
}

async function rollbackMember(
  userId: string,
  config: SupabaseConfiguration
) {
  await deleteSupabaseUser(userId, config)
  await deleteMemberProfile(userId, config)
  return { deleted: true }
}

async function createMember(
  body: Record<string, unknown>,
  config: SupabaseConfiguration
) {
  if (process.env.SUPABASE_PRIVACY_NOTICE_APPROVED !== "true") {
    throw new RequestError(
      "Supabase registration is awaiting privacy notice approval.",
      503
    )
  }

  const fullName = getText(body, "full_name", 200)
  const email = getText(body, "email", 320).toLowerCase()
  const studentId = getText(body, "student_id", 8)
  const password = body.password
  if (typeof password !== "string" || password.length === 0) {
    throw new RequestError("The password field is required.", 400)
  }
  if (password.length > 128) {
    throw new RequestError("Password is too long.", 400)
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestError("Enter a valid email address.", 400)
  }
  if (!/^\d{2}-\d{5}$/.test(studentId)) {
    throw new RequestError("Enter a valid student ID in 00-00000 format.", 400)
  }
  if (password.length < 8) {
    throw new RequestError("Password must be at least 8 characters.", 400)
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new RequestError("Password must be no longer than 72 bytes.", 400)
  }

  const signupResponse = await fetch(`${config.url}/auth/v1/signup`, {
    method: "POST",
    headers: {
      apikey: config.anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  })
  const signupPayload = await getResponsePayload(signupResponse)
  if (!signupResponse.ok) {
    throw new RequestError(
      getServiceError(signupPayload) ??
        "Supabase Auth rejected the account registration.",
      signupResponse.status < 500 ? signupResponse.status : 502
    )
  }

  const userId = getUserId(signupPayload)
  const profileResponse = await fetch(`${config.url}/rest/v1/members`, {
    method: "POST",
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
      "Content-Type": "application/json",
      "Content-Profile": "users",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      id: userId,
      full_name: fullName,
      email,
      student_id: studentId,
    }),
  })
  if (!profileResponse.ok) {
    try {
      await deleteSupabaseUser(userId, config)
    } catch (cleanupError) {
      console.error(
        "Supabase profile insert failed and account cleanup failed.",
        cleanupError instanceof Error ? cleanupError.name : "UnknownError"
      )
      throw new RequestError(
        "The profile could not be saved and the temporary account could not be removed. Contact the site administrator.",
        502
      )
    }
    const profilePayload = await getResponsePayload(profileResponse)
    throw new RequestError(
      getServiceError(profilePayload) ??
        "The Supabase member profile could not be saved.",
      502
    )
  }

  return { userId }
}

export default async function handler(
  request: VercelRequest,
  response: VercelResponse
) {
  response.setHeader("Cache-Control", "no-store")
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST")
    response.status(405).json({ error: "Method not allowed." })
    return
  }

  try {
    const body = getBody(request)
    authorizeMemberRegistration(request, body)
    const config = getSupabaseConfiguration()

    let result: unknown
    if (body.action === "create") {
      result = await createMember(body, config)
    } else if (body.action === "rollback") {
      const userId = getText(body, "userId", 36)
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          userId
        )
      ) {
        throw new RequestError("The Supabase account ID is invalid.", 400)
      }
      result = await rollbackMember(userId, config)
    } else {
      throw new RequestError("The member registration action is invalid.", 400)
    }
    response.status(200).json(result)
  } catch (error) {
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    console.error(
      "Supabase member registration failed unexpectedly.",
      error instanceof Error ? error.name : "UnknownError"
    )
    response.status(500).json({
      error: "The Supabase account could not be created. Please try again later.",
    })
  }
}
