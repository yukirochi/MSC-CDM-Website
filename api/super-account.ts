import type { IncomingMessage, ServerResponse } from "node:http"
import {
  getAdminSupabaseConfiguration,
  requireAdmin,
  requireAdminOrigin,
} from "./admin-auth.js"
import {
  createSuperAccountAccessToken,
  verifySuperAccountPassword,
} from "./super-account-access.js"
import { RequestError } from "./registration.js"

type VercelRequest = IncomingMessage & { body: unknown }
type VercelResponse = ServerResponse & {
  json: (body: unknown) => VercelResponse
  status: (statusCode: number) => VercelResponse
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

function getPassword(body: Record<string, unknown>): string {
  const password = body.password
  if (typeof password !== "string" || !password) {
    throw new RequestError("The password field is required.", 400)
  }
  if (password.length > 200) {
    throw new RequestError("The password field is too long.", 400)
  }
  return password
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
    requireAdminOrigin(request)
    const body = getBody(request)
    const password = getPassword(body)
    const { client } = getAdminSupabaseConfiguration()
    const adminUserId = await requireAdmin(request, client)

    if (!verifySuperAccountPassword(password)) {
      throw new RequestError("The super account password is incorrect.", 403)
    }

    response.status(200).json({
      accessToken: createSuperAccountAccessToken(adminUserId),
    })
  } catch (error) {
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    console.error(
      "Super account access failed.",
      error instanceof Error ? error.name : "UnknownError"
    )
    response.status(500).json({
      error: "Super account access could not be completed.",
    })
  }
}
