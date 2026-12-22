import type { IncomingMessage, ServerResponse } from "node:http"
import type { SupabaseClient } from "@supabase/supabase-js"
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

type RequestBody = Record<string, unknown>
type EventFields = {
  title: string
  description: string | null
  event_type: string
  location: string | null
  start_time: string
  end_time: string | null
  max_capacity: number | null
  status: "upcoming" | "ongoing" | "completed" | "cancelled"
}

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

function getOptionalText(
  body: RequestBody,
  key: string,
  maximumLength: number
): string | null {
  const value = body[key]
  if (value === undefined || value === null) return null
  if (typeof value !== "string") {
    throw new RequestError(`The ${key} field is invalid.`, 400)
  }
  const trimmed = value.trim()
  if (trimmed.length > maximumLength) {
    throw new RequestError(`The ${key} field is too long.`, 400)
  }
  return trimmed || null
}

function getUuid(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value
    )
  ) {
    throw new RequestError(`The ${label} is invalid.`, 400)
  }
  return value
}

function getEventDateTime(
  body: RequestBody,
  key: string,
  required: boolean
): string | null {
  const value = required
    ? getRequiredText(body, key, 40)
    : getOptionalText(body, key, 40)
  if (value === null) return null
  const timestamp = Date.parse(value)
  if (Number.isNaN(timestamp)) {
    throw new RequestError(`The ${key} is invalid.`, 400)
  }
  return new Date(timestamp).toISOString()
}

function getEventFields(body: RequestBody): EventFields {
  const title = getRequiredText(body, "title", 300)
  const description = getOptionalText(body, "description", 10000)
  const eventType = getRequiredText(body, "eventType", 100)
  const location = getOptionalText(body, "location", 500)
  const startTime = getEventDateTime(body, "startTime", true)
  const endTime = getEventDateTime(body, "endTime", false)
  const statusValue = getOptionalText(body, "status", 20) ?? "upcoming"
  if (
    statusValue !== "upcoming" &&
    statusValue !== "ongoing" &&
    statusValue !== "completed" &&
    statusValue !== "cancelled"
  ) {
    throw new RequestError("The event status is invalid.", 400)
  }
  const capacityValue = body.maxCapacity
  let maxCapacity: number | null = null
  if (capacityValue !== undefined && capacityValue !== null && capacityValue !== "") {
    if (
      typeof capacityValue !== "number" ||
      !Number.isInteger(capacityValue) ||
      capacityValue < 1
    ) {
      throw new RequestError("The maximum capacity must be a positive whole number.", 400)
    }
    maxCapacity = capacityValue
  }
  if (startTime && endTime && Date.parse(endTime) <= Date.parse(startTime)) {
    throw new RequestError("The end time must be after the start time.", 400)
  }
  if (!startTime) {
    throw new RequestError("The start time is required.", 400)
  }

  return {
    title,
    description,
    event_type: eventType,
    location,
    start_time: startTime,
    end_time: endTime,
    max_capacity: maxCapacity,
    status: statusValue,
  }
}

async function createEvent(body: RequestBody, client: SupabaseClient) {
  const fields = getEventFields({ ...body, status: "upcoming" })
  const { data, error } = await client
    .from("events")
    .insert(fields)
    .select("id")
    .single()
  if (error) {
    throw new RequestError(`Could not create the event: ${error.message}`, 502)
  }
  return { created: true, eventId: data.id }
}

async function updateEvent(body: RequestBody, client: SupabaseClient) {
  const eventId = getUuid(body.eventId, "event ID")
  const fields = getEventFields(body)
  const { data, error } = await client
    .from("events")
    .update(fields)
    .eq("id", eventId)
    .select("id")
    .maybeSingle()
  if (error) {
    throw new RequestError(`Could not update the event: ${error.message}`, 502)
  }
  if (!data) throw new RequestError("The event was not found.", 404)
  return { updated: true }
}

async function deleteEvent(body: RequestBody, client: SupabaseClient) {
  const eventId = getUuid(body.eventId, "event ID")
  const { data: event, error: eventError } = await client
    .from("events")
    .select("id")
    .eq("id", eventId)
    .maybeSingle()
  if (eventError) {
    throw new RequestError(`Could not find the event: ${eventError.message}`, 502)
  }
  if (!event) throw new RequestError("The event was not found.", 404)

  const { error: rsvpError } = await client
    .from("event_rsvps")
    .delete()
    .eq("event_id", eventId)
  if (rsvpError) {
    throw new RequestError(`Could not remove event RSVPs: ${rsvpError.message}`, 502)
  }

  const { error: deleteError } = await client
    .from("events")
    .delete()
    .eq("id", eventId)
  if (deleteError) {
    throw new RequestError(
      `The RSVPs were removed, but the event could not be deleted: ${deleteError.message}`,
      502
    )
  }
  return { deleted: true }
}

async function listAttendees(body: RequestBody, client: SupabaseClient) {
  const eventId = getUuid(body.eventId, "event ID")
  const { data: rsvps, error: rsvpError } = await client
    .from("event_rsvps")
    .select(
      "id,member_id,qr_token,rsvp_status,checked_in,checked_in_at,created_at,guest_name,guest_email,guest_course,guest_year_level,guest_student_id"
    )
    .eq("event_id", eventId)
    .neq("rsvp_status", "cancelled")
    .order("created_at", { ascending: true })
  if (rsvpError) {
    throw new RequestError(`Could not load event attendees: ${rsvpError.message}`, 502)
  }

  const memberIds = [
    ...new Set(
      rsvps
        .map((rsvp) => rsvp.member_id)
        .filter((memberId): memberId is string => typeof memberId === "string")
    ),
  ]
  const membersById = new Map<
    string,
    {
      full_name: string
      email: string
      student_id: string
      course: string
      year_level: string
    }
  >()
  if (memberIds.length > 0) {
    const { data: members, error: membersError } = await client
      .schema("users")
      .from("members")
      .select("id,full_name,email,student_id,role")
      .in("id", memberIds)
    if (membersError) {
      throw new RequestError(`Could not load attendee details: ${membersError.message}`, 502)
    }
    const hiddenMemberIds = new Set(
      members
        .filter((member) => member.role === "super_account")
        .map((member) => member.id)
    )
    for (const member of members) {
      if (hiddenMemberIds.has(member.id)) continue
      membersById.set(member.id, {
        full_name: member.full_name,
        email: member.email,
        student_id: member.student_id,
        course: "",
        year_level: "",
      })
    }
  }

  const visibleRsvps = rsvps.filter(
    (rsvp) => !rsvp.member_id || membersById.has(rsvp.member_id)
  )
  const attendees = visibleRsvps.map((rsvp) => {
    const member = rsvp.member_id
      ? membersById.get(rsvp.member_id)
      : undefined
    return {
      ...rsvp,
      is_guest: !rsvp.member_id,
      member: member ?? {
        full_name: rsvp.guest_name ?? "Member",
        email: rsvp.guest_email ?? "",
        student_id: rsvp.guest_student_id ?? "",
        course: rsvp.guest_course ?? "",
        year_level: rsvp.guest_year_level ?? "",
      },
    }
  })
  const confirmed = attendees.filter((rsvp) => rsvp.rsvp_status === "confirmed")
  return {
    attendees,
    totalConfirmed: confirmed.length,
    checkedInCount: confirmed.filter((rsvp) => rsvp.checked_in).length,
  }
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

async function checkInAttendee(body: RequestBody, client: SupabaseClient) {
  const eventId = getUuid(body.eventId, "event ID")
  const qrToken = getUuid(body.qrToken, "QR ticket")
  const { data: event, error: eventError } = await client
    .from("events")
    .select("status")
    .eq("id", eventId)
    .maybeSingle()
  if (eventError) {
    throw new RequestError(`Could not verify the event: ${eventError.message}`, 502)
  }
  if (!event || (event.status !== "upcoming" && event.status !== "ongoing")) {
    throw new RequestError("Check-in is only available for active events.", 409)
  }

  const { data: rsvp, error } = await client
    .from("event_rsvps")
    .select(
      "id,member_id,rsvp_status,checked_in,checked_in_at,guest_name,guest_email,guest_course,guest_year_level,guest_student_id"
    )
    .eq("event_id", eventId)
    .eq("qr_token", qrToken)
    .maybeSingle()
  if (error) {
    throw new RequestError(`Could not verify the ticket: ${error.message}`, 502)
  }
  if (!rsvp || rsvp.rsvp_status !== "confirmed") {
    return { result: "invalid" as const }
  }

  let attendee: {
    full_name: string
    email: string
    student_id: string
    course: string
    year_level: string
  }
  if (rsvp.member_id) {
    const { data: member, error: memberError } = await client
      .schema("users")
      .from("members")
      .select("full_name,email,student_id")
      .eq("id", rsvp.member_id)
      .maybeSingle()
    if (memberError) {
      throw new RequestError(
        `Could not load attendee details: ${memberError.message}`,
        502
      )
    }
    attendee = {
      full_name: member?.full_name ?? "Member",
      email: member?.email ?? "",
      student_id: member?.student_id ?? "",
      course: "",
      year_level: "",
    }
  } else {
    attendee = {
      full_name: rsvp.guest_name ?? "Guest",
      email: rsvp.guest_email ?? "",
      student_id: rsvp.guest_student_id ?? "",
      course: rsvp.guest_course ?? "",
      year_level: rsvp.guest_year_level ?? "",
    }
  }
  if (rsvp.checked_in) {
    return {
      result: "already-checked-in" as const,
      checkedInAt: rsvp.checked_in_at,
      attendee,
    }
  }

  const { data: updated, error: updateError } = await client
    .from("event_rsvps")
    .update({ checked_in: true, checked_in_at: new Date().toISOString() })
    .eq("id", rsvp.id)
    .eq("checked_in", false)
    .select("checked_in,checked_in_at")
    .maybeSingle()
  if (updateError) {
    throw new RequestError(`Could not check in the attendee: ${updateError.message}`, 502)
  }
  if (!updated) {
    const { data: latest, error: latestError } = await client
      .from("event_rsvps")
      .select("checked_in,checked_in_at")
      .eq("id", rsvp.id)
      .single()
    if (latestError) {
      throw new RequestError(`Could not verify attendee check-in: ${latestError.message}`, 502)
    }
    return {
      result: "already-checked-in" as const,
      checkedInAt: latest.checked_in_at,
      attendee,
    }
  }

  return {
    result: "checked-in" as const,
    checkedInAt: updated.checked_in_at,
    attendee,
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
    const action = getRequiredText(body, "action", 50)
    const { client } = getAdminSupabaseConfiguration()
    await requireAdmin(request, client)
    let result: unknown

    if (action === "create-event") {
      result = await createEvent(body, client)
    } else if (action === "update-event") {
      result = await updateEvent(body, client)
    } else if (action === "delete-event") {
      result = await deleteEvent(body, client)
    } else if (action === "list-attendees") {
      result = await listAttendees(body, client)
    } else if (action === "list-event-counts") {
      result = await listEventCounts(client)
    } else if (action === "check-in") {
      result = await checkInAttendee(body, client)
    } else {
      throw new RequestError("The event management action is invalid.", 400)
    }

    response.status(200).json(result)
  } catch (error) {
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    console.error(
      "Event management request failed.",
      error instanceof Error ? error.name : "UnknownError"
    )
    response.status(500).json({
      error: "The event could not be updated. Please try again.",
    })
  }
}
