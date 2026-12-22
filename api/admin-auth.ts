import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { IncomingMessage } from "node:http"
import WebSocket from "ws"
import { RequestError } from "./registration.js"

export type AdminSupabaseConfiguration = {
  url: string
  serviceRoleKey: string
  client: SupabaseClient
}

export type AdminRole = "admin" | "super_account"

export function getAdminSupabaseConfiguration(): AdminSupabaseConfiguration {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "")
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) {
    throw new RequestError(
      "Supabase server configuration is missing. Contact the site administrator.",
      503
    )
  }

  try {
    if (new URL(url).protocol !== "https:") throw new Error()
  } catch {
    throw new RequestError("The Supabase project URL is misconfigured.", 503)
  }

  const client = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
    realtime: { transport: WebSocket },
  })

  return { url, serviceRoleKey, client }
}

export function requireAdminOrigin(request: IncomingMessage) {
  const allowedOrigin = process.env.REGISTRATION_ALLOWED_ORIGIN
  let normalizedAllowedOrigin: string
  try {
    if (!allowedOrigin) throw new Error()
    normalizedAllowedOrigin = new URL(allowedOrigin).origin
  } catch {
    throw new RequestError("The registration origin is misconfigured.", 503)
  }
  if (request.headers.origin !== normalizedAllowedOrigin) {
    throw new RequestError("This request is not allowed.", 403)
  }
}

export async function requireAdminRole(
  request: IncomingMessage,
  client: SupabaseClient
): Promise<{ id: string; role: AdminRole }> {
  const authorization = request.headers.authorization
  const accessToken =
    typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length).trim()
      : ""
  if (!accessToken) {
    throw new RequestError("Sign in with an administrator account.", 401)
  }

  const { data: authData, error: authError } =
    await client.auth.getUser(accessToken)
  if (authError) {
    if (authError.status === 401) {
      throw new RequestError("Your session is invalid. Please sign in again.", 401)
    }
    throw new RequestError("Could not verify the administrator session.", 502)
  }
  if (!authData.user) {
    throw new RequestError("Your session is invalid. Please sign in again.", 401)
  }

  const { data: member, error: memberError } = await client
    .schema("users")
    .from("members")
    .select("role")
    .eq("id", authData.user.id)
    .maybeSingle()
  if (memberError) {
    throw new RequestError("Could not verify administrator access.", 502)
  }
  if (member?.role !== "admin" && member?.role !== "super_account") {
    throw new RequestError("Administrator access is required.", 403)
  }
  return { id: authData.user.id, role: member.role }
}

export async function requireAdmin(
  request: IncomingMessage,
  client: SupabaseClient
): Promise<string> {
  return (await requireAdminRole(request, client)).id
}
