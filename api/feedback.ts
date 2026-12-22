import type { IncomingMessage, ServerResponse } from "node:http"
import {
  getAdminSupabaseConfiguration,
  requireAdmin,
  requireAdminOrigin,
} from "./admin-auth.js"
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
    const action =
      typeof body.action === "string" ? body.action.slice(0, 50) : ""
    const { client } = getAdminSupabaseConfiguration()

    if (action === "list-feedbacks") {
      await requireAdmin(request, client)
      const { data, error } = await client
        .from("feedback")
        .select("id,name,email,subject,message,created_at")
        .order("created_at", { ascending: false })
      if (error) {
        throw new RequestError(
          `Could not load feedback: ${error.message}`,
          502
        )
      }
      response.status(200).json({ feedbacks: data })
      return
    }

    const name = getText(body, "name", 200)
    const email = getText(body, "email", 254).toLowerCase()
    const subject = getText(body, "subject", 300)
    const message = getText(body, "message", 5000)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new RequestError("Enter a valid email address.", 400)
    }

    const { error } = await client.from("feedback").insert({
      name,
      email,
      subject,
      message,
    })
    if (error) {
      throw new RequestError(
        `Could not save your feedback: ${error.message}`,
        502
      )
    }

    response.status(200).json({ saved: true })
  } catch (error) {
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    console.error(
      "Feedback request failed.",
      error instanceof Error ? error.name : "UnknownError"
    )
    response.status(500).json({
      error: "Your message could not be saved. Please try again.",
    })
  }
}
