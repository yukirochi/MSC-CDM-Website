import { randomUUID } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { SupabaseClient } from "@supabase/supabase-js"
import {
  getAdminSupabaseConfiguration,
  requireAdminOrigin,
} from "./admin-auth.js"
import { RequestError } from "./registration.js"

type VercelRequest = IncomingMessage & { body: unknown }
type VercelResponse = ServerResponse & {
  json: (body: unknown) => VercelResponse
  status: (statusCode: number) => VercelResponse
}

type RequestBody = Record<string, unknown>

function getBody(request: VercelRequest): RequestBody {
  if (
    typeof request.body !== "object" ||
    request.body === null ||
    Array.isArray(request.body)
  ) {
    throw new RequestError("A JSON request body is required.", 400)
  }
  return request.body as RequestBody
}

function getRequiredText(
  body: RequestBody,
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

function getEventId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value
    )
  ) {
    throw new RequestError("The event ID is invalid.", 400)
  }
  return value
}

function getRsvpId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value
    )
  ) {
    throw new RequestError("The RSVP ID is invalid.", 400)
  }
  return value
}

async function cancelMemberRsvp(
  body: RequestBody,
  request: VercelRequest,
  client: SupabaseClient
) {
  const rsvpId = getRsvpId(body.rsvpId)
  const authorization = request.headers.authorization
  const accessToken =
    typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length).trim()
      : ""
  if (!accessToken) {
    throw new RequestError("Sign in to cancel your RSVP.", 401)
  }

  const { data: authData, error: authError } =
    await client.auth.getUser(accessToken)
  if (authError || !authData.user) {
    throw new RequestError("Your session is invalid. Please sign in again.", 401)
  }

  const { data: rsvp, error } = await client
    .from("event_rsvps")
    .update({ rsvp_status: "cancelled" })
    .eq("id", rsvpId)
    .eq("member_id", authData.user.id)
    .eq("checked_in", false)
    .neq("rsvp_status", "cancelled")
    .select("id")
    .maybeSingle()
  if (error) {
    throw new RequestError(
      `Could not cancel your RSVP: ${error.message}`,
      502
    )
  }
  if (!rsvp) {
    throw new RequestError(
      "This RSVP could not be cancelled because it is already cancelled, checked in, or does not belong to you.",
      409
    )
  }
  return { cancelled: true }
}

async function createGuestRsvp(body: RequestBody, client: SupabaseClient) {
  const eventId = getEventId(body.eventId)
  const name = getRequiredText(body, "name", 200)
  const email = getRequiredText(body, "email", 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestError("Enter a valid email address.", 400)
  }
  const course = getRequiredText(body, "course", 120)
  const yearLevel = getRequiredText(body, "yearLevel", 1)
  if (!/^[1-4]$/.test(yearLevel)) {
    throw new RequestError("Year level must be a number from 1 to 4.", 400)
  }
  const studentId = getRequiredText(body, "studentId", 8)
  if (!/^[0-9]{2}-[0-9]{5}$/.test(studentId)) {
    throw new RequestError("Student ID must use the format 00-00000.", 400)
  }

  const { data: event, error: eventError } = await client
    .from("events")
    .select("id,status,max_capacity")
    .eq("id", eventId)
    .maybeSingle()
  if (eventError) {
    throw new RequestError(`Could not verify the event: ${eventError.message}`, 502)
  }
  if (!event || (event.status !== "upcoming" && event.status !== "ongoing")) {
    throw new RequestError("RSVP is only available for active events.", 409)
  }

  const { data: existingRsvp, error: duplicateError } = await client
    .from("event_rsvps")
    .select("id")
    .eq("event_id", eventId)
    .is("member_id", null)
    .eq("guest_student_id", studentId)
    .neq("rsvp_status", "cancelled")
    .maybeSingle()
  if (duplicateError) {
    if (duplicateError.code === "42703") {
      throw new RequestError(
        "Guest RSVP fields are missing from public.event_rsvps. Run the guest RSVP migration in README.md.",
        503
      )
    }
    throw new RequestError(
      `Could not verify the existing RSVP: ${duplicateError.message}`,
      502
    )
  }
  if (existingRsvp) {
    throw new RequestError(
      "An active RSVP already exists for this student ID and event.",
      409
    )
  }

  const { count, error: countError } = await client
    .from("event_rsvps")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
    .eq("rsvp_status", "confirmed")
  if (countError) {
    throw new RequestError(
      `Could not check event availability: ${countError.message}`,
      502
    )
  }
  const rsvpStatus =
    event.max_capacity !== null && (count ?? 0) >= event.max_capacity
      ? "waitlisted"
      : "confirmed"

  const { data: rsvp, error: insertError } = await client
    .from("event_rsvps")
    .insert({
      event_id: eventId,
      member_id: null,
      guest_name: name,
      guest_email: email,
      guest_course: course,
      guest_year_level: yearLevel,
      guest_student_id: studentId,
      rsvp_status: rsvpStatus,
      qr_token: randomUUID(),
    })
    .select("id,event_id,qr_token,rsvp_status,checked_in,checked_in_at")
    .single()
  if (insertError) {
    if (insertError.code === "42703") {
      throw new RequestError(
        "Guest RSVP fields are missing from public.event_rsvps. Run the updated guest RSVP migration in README.md.",
        503
      )
    }
    if (insertError.code === "23505") {
      throw new RequestError(
        "An active RSVP already exists for this student ID and event.",
        409
      )
    }
    throw new RequestError(`Could not save your RSVP: ${insertError.message}`, 502)
  }
  return { rsvp }
}

async function listEventCounts(client: SupabaseClient) {
  const { data: rsvps, error } = await client
    .from("event_rsvps")
    .select("event_id,rsvp_status,checked_in")
    .neq("rsvp_status", "cancelled")
  if (error) {
    throw new RequestError(
      `Could not load event attendance totals: ${error.message}`,
      502
    )
  }

  const counts = new Map<
    string,
    {
      confirmedCount: number
      checkedInCount: number
      waitlistedCount: number
    }
  >()
  for (const rsvp of rsvps) {
    const count = counts.get(rsvp.event_id) ?? {
      confirmedCount: 0,
      checkedInCount: 0,
      waitlistedCount: 0,
    }
    if (rsvp.rsvp_status === "confirmed") {
      count.confirmedCount += 1
      if (rsvp.checked_in) count.checkedInCount += 1
    } else if (rsvp.rsvp_status === "waitlisted") {
      count.waitlistedCount += 1
    }
    counts.set(rsvp.event_id, count)
  }
  return {
    eventCounts: [...counts].map(([eventId, count]) => ({
      eventId,
      ...count,
    })),
  }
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
    const action = getRequiredText(body, "action", 40)
    const { client } = getAdminSupabaseConfiguration()
    const result =
      action === "cancel-member-rsvp"
        ? await cancelMemberRsvp(body, request, client)
        : action === "guest-rsvp"
        ? await createGuestRsvp(body, client)
        : action === "list-event-counts"
          ? await listEventCounts(client)
          : (() => {
              throw new RequestError("The RSVP action is invalid.", 400)
            })()
    response.status(200).json(result)
  } catch (error) {
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    console.error(
      "Event RSVP request failed.",
      error instanceof Error ? error.name : "UnknownError"
    )
    response.status(500).json({
      error: "The RSVP could not be completed. Please try again.",
    })
  }
}
