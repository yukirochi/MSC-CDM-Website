import { useEffect, useRef, useState, type FormEvent } from "react"
import { QRCodeSVG } from "qrcode.react"
import {
  CalendarDays,
  Check,
  Clock3,
  Download,
  MapPin,
  Pencil,
  Plus,
  QrCode,
  Ticket,
  Trash2,
  UsersRound,
  UserRoundCheck,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PageShell } from "@/pages/PageShell"
import { downloadQrTicket } from "@/lib/download-qr-ticket"
import { getSupabaseClient } from "@/lib/supabase"

type EventStatus = "upcoming" | "ongoing" | "completed" | "cancelled"
type RsvpStatus = "confirmed" | "waitlisted" | "cancelled"

type CommunityEvent = {
  id: string
  title: string
  description: string | null
  event_type: string
  location: string | null
  start_time: string
  end_time: string | null
  max_capacity: number | null
  status: EventStatus
  created_at: string
  confirmedCount: number
  checkedInCount: number
  waitlistedCount: number
}

type MemberRsvp = {
  id: string
  event_id: string
  qr_token: string
  rsvp_status: RsvpStatus
  checked_in: boolean
  checked_in_at: string | null
}

type Attendee = {
  id: string
  member_id: string | null
  qr_token: string
  rsvp_status: RsvpStatus
  checked_in: boolean
  checked_in_at: string | null
  is_guest: boolean
  member: {
    full_name: string
    email: string
    student_id: string
    course: string
    year_level: string
  }
}

type OrganizerResult = {
  result: "checked-in" | "already-checked-in" | "invalid"
  checkedInAt?: string | null
  attendee?: Attendee["member"]
}

type AdminAction =
  | "create-event"
  | "update-event"
  | "delete-event"
  | "list-attendees"
  | "list-event-counts"
  | "check-in"

type EventForm = {
  title: string
  description: string
  eventType: string
  location: string
  startTime: string
  endTime: string
  maxCapacity: string
  status: EventStatus
}

type GuestRsvpForm = {
  name: string
  email: string
  course: string
  yearLevel: string
  studentId: string
}

const initialEventForm: EventForm = {
  title: "",
  description: "",
  eventType: "Workshop",
  location: "",
  startTime: "",
  endTime: "",
  maxCapacity: "",
  status: "upcoming",
}

const initialGuestRsvpForm: GuestRsvpForm = {
  name: "",
  email: "",
  course: "",
  yearLevel: "",
  studentId: "",
}

const descriptionPreviewLength = 180

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isMemberRsvp(value: unknown): value is MemberRsvp {
  if (!isRecord(value)) return false
  return (
    typeof value.id === "string" &&
    typeof value.event_id === "string" &&
    typeof value.qr_token === "string" &&
    (value.rsvp_status === "confirmed" ||
      value.rsvp_status === "waitlisted" ||
      value.rsvp_status === "cancelled") &&
    typeof value.checked_in === "boolean" &&
    (typeof value.checked_in_at === "string" || value.checked_in_at === null)
  )
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong."
}

function formatDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeStyle: "short",
  }).format(date)
}

function formatDateTimeInput(value: string | null) {
  if (!value) return ""
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  }).format(date)
}

async function adminEventRequest(
  action: AdminAction,
  payload: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error) throw error
  if (!data.session) {
    throw new Error("Sign in with an administrator account to manage events.")
  }

  const response = await fetch("/api/event-admin", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({ action, ...payload }),
  })
  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error("The event service returned an unreadable response.")
  }
  if (!response.ok) {
    throw new Error(
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : `The request failed (HTTP ${response.status}).`
    )
  }
  if (!isRecord(result)) {
    throw new Error("The event service returned an invalid response.")
  }
  return result
}

async function eventRsvpRequest(
  action: "guest-rsvp" | "list-event-counts",
  payload: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const response = await fetch("/api/event-rsvps", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...payload }),
  })
  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error("The RSVP service returned an unreadable response.")
  }
  if (!response.ok) {
    throw new Error(
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : `The request failed (HTTP ${response.status}).`
    )
  }
  if (!isRecord(result)) {
    throw new Error("The RSVP service returned an invalid response.")
  }
  return result
}

function QrScanner({
  onScan,
}: {
  onScan: (value: string) => void
}) {
  const onScanRef = useRef(onScan)
  onScanRef.current = onScan
  const [scannerError, setScannerError] = useState("")

  useEffect(() => {
    let handlingScan = false
    let scanCooldownTimer: number | undefined
    let active = true
    let scanner: import("html5-qrcode").Html5QrcodeScanner | undefined
    void import("html5-qrcode")
      .then(({ Html5QrcodeScanner }) => {
        if (!active) return
        scanner = new Html5QrcodeScanner(
          "event-qr-scanner",
          {
            fps: 10,
            qrbox: { width: 250, height: 250 },
            rememberLastUsedCamera: true,
          },
          false
        )
        scanner.render(
          (decodedText) => {
            if (handlingScan || !scanner) return
            handlingScan = true
            onScanRef.current(decodedText)
            scanCooldownTimer = window.setTimeout(() => {
              handlingScan = false
            }, 1500)
          },
          () => undefined
        )
      })
      .catch((error: unknown) => {
        if (active) {
          setScannerError(getErrorMessage(error))
        }
      })
    return () => {
      active = false
      if (scanCooldownTimer !== undefined) {
        window.clearTimeout(scanCooldownTimer)
      }
      void scanner?.clear().catch((error: unknown) => {
        console.error(
          "Could not stop the event QR scanner.",
          error instanceof Error ? error.message : "Unknown error"
        )
      })
    }
  }, [])

  return (
    <>
      {scannerError && (
        <p className="mb-2 text-sm text-destructive" role="alert">
          Could not start the camera scanner: {scannerError}
        </p>
      )}
      <div id="event-qr-scanner" className="w-full overflow-hidden rounded-lg" />
    </>
  )
}

function EventList({ calendar = false }: { calendar?: boolean }) {
  const [events, setEvents] = useState<CommunityEvent[]>([])
  const [rsvps, setRsvps] = useState<Record<string, MemberRsvp>>({})
  const [memberId, setMemberId] = useState("")
  const [isAdmin, setIsAdmin] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState("")
  const [busyEventId, setBusyEventId] = useState("")
  const [activeTicket, setActiveTicket] = useState<{
    event: CommunityEvent
    rsvp: MemberRsvp
  } | null>(null)
  const [ticketDownloadError, setTicketDownloadError] = useState("")
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [editingEventId, setEditingEventId] = useState("")
  const [deletingEventId, setDeletingEventId] = useState("")
  const [eventForm, setEventForm] = useState(initialEventForm)
  const [formError, setFormError] = useState("")
  const [organizerEventId, setOrganizerEventId] = useState("")
  const [attendees, setAttendees] = useState<Attendee[]>([])
  const [checkedInCount, setCheckedInCount] = useState(0)
  const [totalConfirmed, setTotalConfirmed] = useState(0)
  const [organizerError, setOrganizerError] = useState("")
  const [expandedRsvpEventId, setExpandedRsvpEventId] = useState("")
  const [expandedDescriptions, setExpandedDescriptions] = useState<
    Set<string>
  >(new Set())
  const [rsvpLists, setRsvpLists] = useState<Record<string, Attendee[]>>({})
  const [rsvpListErrors, setRsvpListErrors] = useState<Record<string, string>>({})
  const [loadingRsvpEventId, setLoadingRsvpEventId] = useState("")
  const [guestRsvpEvent, setGuestRsvpEvent] = useState<CommunityEvent | null>(null)
  const [guestRsvpForm, setGuestRsvpForm] = useState(initialGuestRsvpForm)
  const [guestRsvpError, setGuestRsvpError] = useState("")
  const [guestRsvpNotice, setGuestRsvpNotice] = useState("")
  const [isSubmittingGuestRsvp, setIsSubmittingGuestRsvp] = useState(false)
  const [scannerResult, setScannerResult] = useState<{
    kind: "success" | "warning" | "error"
    message: string
    detail?: string
  } | null>(null)
  const [isCheckingIn, setIsCheckingIn] = useState(false)

  function toggleDescription(eventId: string) {
    setExpandedDescriptions((current) => {
      const next = new Set(current)
      if (next.has(eventId)) next.delete(eventId)
      else next.add(eventId)
      return next
    })
  }

  async function loadEvents() {
    setIsLoading(true)
    setLoadError("")
    try {
      const supabase = getSupabaseClient()
      const [
        { data: sessionData, error: sessionError },
        { data: eventRows, error: eventError },
      ] = await Promise.all([
        supabase.auth.getSession(),
        supabase
          .from("events")
          .select(
            "id,title,description,event_type,location,start_time,end_time,max_capacity,status,created_at"
          )
          .order("start_time", { ascending: true }),
      ])
      if (sessionError) throw sessionError
      if (eventError) throw eventError

      const authenticatedUserId = sessionData.session?.user.id ?? ""
      let currentMemberId = ""
      let currentIsAdmin = false
      if (authenticatedUserId) {
        const { data: member, error: memberError } = await supabase
          .schema("users")
          .from("members")
          .select("id,role")
          .eq("id", authenticatedUserId)
          .maybeSingle()
        if (memberError) throw memberError
        if (
          member &&
          (member.role === "admin" ||
            member.role === "super_account" ||
            member.role === "member")
        ) {
          currentMemberId = member.id
          currentIsAdmin =
            member.role === "admin" || member.role === "super_account"
        }
      }
      setMemberId(currentMemberId)
      if (currentMemberId) {
        const { data: ownRsvps, error: rsvpError } = await supabase
          .from("event_rsvps")
          .select("id,event_id,qr_token,rsvp_status,checked_in,checked_in_at")
          .eq("member_id", currentMemberId)
        if (rsvpError) throw rsvpError
        setRsvps(
          Object.fromEntries(
            ownRsvps.map((rsvp) => [rsvp.event_id, rsvp as MemberRsvp])
          )
        )
      } else {
        setRsvps({})
      }

      setIsAdmin(currentIsAdmin)

      const eventCounts = new Map<
        string,
        { confirmedCount: number; checkedInCount: number; waitlistedCount: number }
      >()
      const countResult = currentIsAdmin
        ? await adminEventRequest("list-event-counts")
        : await eventRsvpRequest("list-event-counts")
      if (!Array.isArray(countResult.eventCounts)) {
        throw new Error("The event service returned invalid attendance totals.")
      }
      for (const item of countResult.eventCounts) {
        if (
          !isRecord(item) ||
          typeof item.eventId !== "string" ||
          typeof item.confirmedCount !== "number" ||
          typeof item.checkedInCount !== "number" ||
          typeof item.waitlistedCount !== "number"
        ) {
          throw new Error("The event service returned invalid attendance totals.")
        }
        eventCounts.set(item.eventId, {
          confirmedCount: item.confirmedCount,
          checkedInCount: item.checkedInCount,
          waitlistedCount: item.waitlistedCount,
        })
      }

      const eventsWithCounts = eventRows.map((event) => {
        const counts = eventCounts.get(event.id) ?? {
          confirmedCount: 0,
          checkedInCount: 0,
          waitlistedCount: 0,
        }
        return {
          ...event,
          ...counts,
        } as CommunityEvent
      })
      setEvents(eventsWithCounts)
    } catch (error) {
      setLoadError(getErrorMessage(error))
      setEvents([])
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    void loadEvents()
    let active = true
    let unsubscribe: (() => void) | undefined
    try {
      const supabase = getSupabaseClient()
      const authChange = supabase.auth.onAuthStateChange(() => {
        if (active) void loadEvents()
      })
      unsubscribe = () => authChange.data.subscription.unsubscribe()
    } catch (error) {
      setLoadError(getErrorMessage(error))
    }
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  async function handleRsvp(event: CommunityEvent) {
    const currentRsvp = rsvps[event.id]
    if (!memberId) {
      setGuestRsvpEvent(event)
      setGuestRsvpForm(initialGuestRsvpForm)
      setGuestRsvpError("")
      setGuestRsvpNotice("")
      return
    }
    const requestedStatus: RsvpStatus =
      event.max_capacity !== null &&
      event.confirmedCount >= event.max_capacity
        ? "waitlisted"
        : "confirmed"
    setBusyEventId(event.id)
    setLoadError("")
    try {
      const supabase = getSupabaseClient()
      if (currentRsvp && currentRsvp.rsvp_status !== "cancelled") {
        const { error } = await supabase
          .from("event_rsvps")
          .update({ rsvp_status: "cancelled" })
          .eq("id", currentRsvp.id)
          .eq("member_id", memberId)
        if (error) throw error
      } else if (currentRsvp) {
        const { data, error } = await supabase
          .from("event_rsvps")
          .update({
            rsvp_status: requestedStatus,
            qr_token: crypto.randomUUID(),
            checked_in: false,
            checked_in_at: null,
          })
          .eq("id", currentRsvp.id)
          .eq("member_id", memberId)
          .select("id,event_id,qr_token,rsvp_status,checked_in,checked_in_at")
          .single()
        if (error) throw error
        setRsvps((current) => ({ ...current, [event.id]: data as MemberRsvp }))
      } else {
        const { data, error } = await supabase
          .from("event_rsvps")
          .insert({
            event_id: event.id,
            member_id: memberId,
            rsvp_status: requestedStatus,
          })
          .select("id,event_id,qr_token,rsvp_status,checked_in,checked_in_at")
          .single()
        if (error) throw error
        setRsvps((current) => ({ ...current, [event.id]: data as MemberRsvp }))
      }
      await loadEvents()
    } catch (error) {
      setLoadError(getErrorMessage(error))
    } finally {
      setBusyEventId("")
    }
  }

  async function submitGuestRsvp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!guestRsvpEvent || isSubmittingGuestRsvp) return
    setIsSubmittingGuestRsvp(true)
    setGuestRsvpError("")
    setGuestRsvpNotice("")
    setLoadError("")
    try {
      const result = await eventRsvpRequest("guest-rsvp", {
        eventId: guestRsvpEvent.id,
        ...guestRsvpForm,
      })
      if (!isMemberRsvp(result.rsvp)) {
        throw new Error("The RSVP service returned invalid ticket information.")
      }
      const rsvp = result.rsvp
      const eventForTicket = guestRsvpEvent
      setGuestRsvpEvent(null)
      setGuestRsvpForm(initialGuestRsvpForm)
      await loadEvents()
      if (rsvp.rsvp_status === "confirmed") {
        setActiveTicket({ event: eventForTicket, rsvp })
      } else {
        setGuestRsvpNotice(
          `You are on the waitlist for ${eventForTicket.title}.`
        )
      }
    } catch (error) {
      setGuestRsvpError(getErrorMessage(error))
    } finally {
      setIsSubmittingGuestRsvp(false)
    }
  }

  async function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isCreating) return
    setIsCreating(true)
    setFormError("")
    try {
      const payload = {
        ...eventForm,
        maxCapacity: eventForm.maxCapacity
          ? Number(eventForm.maxCapacity)
          : null,
        startTime: new Date(eventForm.startTime).toISOString(),
        endTime: eventForm.endTime
          ? new Date(eventForm.endTime).toISOString()
          : null,
      }
      const result = await adminEventRequest(
        editingEventId ? "update-event" : "create-event",
        editingEventId ? { ...payload, eventId: editingEventId } : payload
      )
      if (
        (editingEventId && result.updated !== true) ||
        (!editingEventId && result.created !== true)
      ) {
        throw new Error("The event service did not confirm the changes.")
      }
      setEventForm(initialEventForm)
      setEditingEventId("")
      setIsCreateOpen(false)
      await loadEvents()
    } catch (error) {
      setFormError(getErrorMessage(error))
    } finally {
      setIsCreating(false)
    }
  }

  async function loadAttendees(eventId: string) {
    setOrganizerError("")
    try {
      const result = await adminEventRequest("list-attendees", { eventId })
      if (
        !Array.isArray(result.attendees) ||
        typeof result.checkedInCount !== "number" ||
        typeof result.totalConfirmed !== "number"
      ) {
        throw new Error("The event service returned invalid attendee information.")
      }
      const eventAttendees = result.attendees as Attendee[]
      setAttendees(eventAttendees)
      setRsvpLists((current) => ({ ...current, [eventId]: eventAttendees }))
      setCheckedInCount(result.checkedInCount)
      setTotalConfirmed(result.totalConfirmed)
    } catch (error) {
      setOrganizerError(getErrorMessage(error))
      setAttendees([])
    }
  }

  async function toggleEventRsvps(eventId: string) {
    if (expandedRsvpEventId === eventId) {
      setExpandedRsvpEventId("")
      return
    }

    setExpandedRsvpEventId(eventId)

    setLoadingRsvpEventId(eventId)
    setRsvpListErrors((current) => ({ ...current, [eventId]: "" }))
    try {
      const result = await adminEventRequest("list-attendees", { eventId })
      if (!Array.isArray(result.attendees)) {
        throw new Error("The event service returned an invalid RSVP list.")
      }
      setRsvpLists((current) => ({
        ...current,
        [eventId]: result.attendees as Attendee[],
      }))
    } catch (error) {
      setRsvpListErrors((current) => ({
        ...current,
        [eventId]: getErrorMessage(error),
      }))
    } finally {
      setLoadingRsvpEventId("")
    }
  }

  function updateEventForm(field: keyof EventForm, value: string) {
    setEventForm((current) => ({ ...current, [field]: value }))
  }

  function openCreateEvent() {
    setEditingEventId("")
    setEventForm(initialEventForm)
    setFormError("")
    setIsCreateOpen(true)
  }

  function openEditEvent(event: CommunityEvent) {
    setEditingEventId(event.id)
    setEventForm({
      title: event.title,
      description: event.description ?? "",
      eventType: event.event_type,
      location: event.location ?? "",
      startTime: formatDateTimeInput(event.start_time),
      endTime: formatDateTimeInput(event.end_time),
      maxCapacity:
        event.max_capacity === null ? "" : String(event.max_capacity),
      status: event.status,
    })
    setFormError("")
    setIsCreateOpen(true)
  }

  async function deleteEvent(event: CommunityEvent) {
    if (
      deletingEventId ||
      !window.confirm(
        `Delete "${event.title}" and all of its RSVP records and tickets? This cannot be undone.`
      )
    ) {
      return
    }

    setDeletingEventId(event.id)
    setLoadError("")
    try {
      const result = await adminEventRequest("delete-event", {
        eventId: event.id,
      })
      if (result.deleted !== true) {
        throw new Error("The event service did not confirm deletion.")
      }
      setEvents((current) => current.filter((item) => item.id !== event.id))
      setRsvpLists((current) => {
        const next = { ...current }
        delete next[event.id]
        return next
      })
      setRsvps((current) => {
        const next = { ...current }
        delete next[event.id]
        return next
      })
      if (organizerEventId === event.id) {
        setOrganizerEventId("")
        setAttendees([])
      }
      if (expandedRsvpEventId === event.id) setExpandedRsvpEventId("")
    } catch (error) {
      setLoadError(getErrorMessage(error))
    } finally {
      setDeletingEventId("")
    }
  }

  async function checkIn(qrToken: string, attendee?: Attendee) {
    if (!organizerEventId || isCheckingIn) return
    setIsCheckingIn(true)
    setScannerResult(null)
    try {
      const result = (await adminEventRequest("check-in", {
        eventId: organizerEventId,
        qrToken,
      })) as OrganizerResult
      if (result.result === "invalid") {
        setScannerResult({
          kind: "error",
          message: "Invalid ticket",
          detail: "No confirmed RSVP matches this QR code for the selected event.",
        })
        return
      }
      if (result.result === "already-checked-in") {
        setScannerResult({
          kind: "warning",
          message: "Ticket already checked in",
          detail: `${result.attendee?.full_name ?? "Attendee"} checked in${
            result.checkedInAt ? ` at ${formatDateTime(result.checkedInAt)}` : ""
          }.`,
        })
        return
      }
      setScannerResult({
        kind: "success",
        message: "Check-in successful",
        detail: `${result.attendee?.full_name ?? attendee?.member.full_name ?? "Attendee"}${
          result.attendee?.student_id
            ? ` · ${result.attendee.student_id}`
            : attendee?.member.student_id
              ? ` · ${attendee.member.student_id}`
              : ""
        }`,
      })
      await loadAttendees(organizerEventId)
    } catch (error) {
      setScannerResult({
        kind: "error",
        message: "Could not check in",
        detail: getErrorMessage(error),
      })
    } finally {
      setIsCheckingIn(false)
    }
  }

  const activeEvent = events.find((event) => event.id === organizerEventId)

  return (
    <PageShell
      eyebrow="Events"
      title={calendar ? "Community calendar" : "Events & programs"}
      description="Discover upcoming community events, RSVP, and keep your ticket ready on your phone."
      icon={CalendarDays}
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {calendar ? "Event calendar" : "Upcoming events"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Events and programs hosted by the MSC CDM community.
          </p>
        </div>
        {isAdmin && (
          <Button type="button" onClick={openCreateEvent}>
            <Plus aria-hidden="true" />
            Create event
          </Button>
        )}
      </div>

      {loadError && (
        <p className="mb-4 text-sm text-destructive" role="alert">
          {loadError}
        </p>
      )}
      {guestRsvpNotice && (
        <p className="mb-4 text-sm text-emerald-700" role="status">
          {guestRsvpNotice}
        </p>
      )}
      {isLoading ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground" role="status">
            Loading events…
          </CardContent>
        </Card>
      ) : events.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="font-medium">No events to show</p>
            <p className="mt-1 text-sm text-muted-foreground">
              New community events will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {events.map((event) => {
            const rsvp = rsvps[event.id]
            const canRsvp =
              event.status === "upcoming" || event.status === "ongoing"
            const remaining =
              event.max_capacity === null
                ? null
                : Math.max(0, event.max_capacity - event.confirmedCount)
            return (
              <Card key={event.id} className="gap-0 overflow-hidden border-border/70 py-0 shadow-none">
                <div className="grid md:grid-cols-[8rem_1fr_auto]">
                  <div className="flex items-center justify-center gap-2 bg-primary/5 p-4 text-primary md:flex-col">
                    <CalendarDays aria-hidden="true" className="size-5" />
                    <span className="text-center text-sm font-medium">
                      {formatDate(event.start_time)}
                    </span>
                  </div>
                  <CardContent className="min-w-0 py-5 md:py-6">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{event.event_type}</Badge>
                      <Badge
                        variant="outline"
                        className={
                          event.status === "cancelled"
                            ? "border-destructive/40 text-destructive"
                            : ""
                        }
                      >
                        {event.status}
                      </Badge>
                    </div>
                    <h3 className="mt-3 text-lg font-semibold">{event.title}</h3>
                    {event.description && (
                      <div className="mt-1">
                        <p className="whitespace-pre-wrap break-all text-sm leading-6 text-muted-foreground">
                          {event.description.length > descriptionPreviewLength &&
                          !expandedDescriptions.has(event.id)
                            ? `${event.description
                                .slice(0, descriptionPreviewLength)
                                .trimEnd()}…`
                            : event.description}
                          {event.description.length >
                            descriptionPreviewLength && (
                            <Button
                              type="button"
                              variant="link"
                              size="sm"
                              className="ml-1 inline h-auto p-0 align-baseline font-semibold"
                              aria-expanded={expandedDescriptions.has(event.id)}
                              onClick={() => toggleDescription(event.id)}
                            >
                              {expandedDescriptions.has(event.id)
                                ? "Read less"
                                : "Read more"}
                            </Button>
                          )}
                        </p>
                      </div>
                    )}
                    <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock3 aria-hidden="true" className="size-3.5" />
                        {formatDateTime(event.start_time)}
                        {event.end_time && ` – ${formatDateTime(event.end_time)}`}
                      </span>
                      {event.location && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin aria-hidden="true" className="size-3.5" />
                          {event.location}
                        </span>
                      )}
                      {remaining !== null && (
                        <span>
                          {remaining} of {event.max_capacity} spots remaining
                        </span>
                      )}
                      {isAdmin && (
                        <span className="inline-flex items-center gap-1.5">
                          <UsersRound aria-hidden="true" className="size-3.5" />
                          {event.confirmedCount} attending
                          {event.checkedInCount > 0 &&
                            ` · ${event.checkedInCount} checked in`}
                          {event.waitlistedCount > 0 &&
                            ` · ${event.waitlistedCount} waitlisted`}
                        </span>
                      )}
                    </div>
                  </CardContent>
                  <div className="flex flex-wrap items-center gap-2 px-5 pb-5 md:flex-col md:items-stretch md:justify-center md:py-5">
                    {isAdmin && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={loadingRsvpEventId === event.id}
                          onClick={() => void toggleEventRsvps(event.id)}
                        >
                          <UsersRound aria-hidden="true" />
                          {loadingRsvpEventId === event.id
                            ? "Loading RSVPs…"
                            : expandedRsvpEventId === event.id
                              ? "Hide RSVPs"
                              : "View RSVPs"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => openEditEvent(event)}
                        >
                          <Pencil aria-hidden="true" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          disabled={Boolean(deletingEventId)}
                          onClick={() => void deleteEvent(event)}
                        >
                          <Trash2 aria-hidden="true" />
                          {deletingEventId === event.id
                            ? "Deleting…"
                            : "Delete"}
                        </Button>
                      </>
                    )}
                    {rsvp && rsvp.rsvp_status !== "cancelled" ? (
                      <>
                        <Badge
                          variant={
                            rsvp.rsvp_status === "confirmed"
                              ? "default"
                              : "secondary"
                          }
                        >
                          {rsvp.rsvp_status === "confirmed"
                            ? "Confirmed"
                            : "Waitlisted"}
                        </Badge>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={rsvp.rsvp_status !== "confirmed"}
                          onClick={() => setActiveTicket({ event, rsvp })}
                        >
                          <Ticket aria-hidden="true" />
                          My ticket
                        </Button>
                        {canRsvp && (
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busyEventId === event.id}
                            onClick={() => void handleRsvp(event)}
                          >
                            {busyEventId === event.id
                              ? "Updating…"
                              : "Cancel RSVP"}
                          </Button>
                        )}
                      </>
                    ) : (
                      canRsvp && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busyEventId === event.id}
                          onClick={() => void handleRsvp(event)}
                        >
                          {busyEventId === event.id
                            ? "RSVP…"
                            : remaining === 0
                              ? "Join waitlist"
                              : "RSVP"}
                        </Button>
                      )
                    )}
                  </div>
                </div>
                {isAdmin && expandedRsvpEventId === event.id && (
                  <CardContent className="border-t bg-muted/20 py-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold">Event RSVPs</h4>
                      <p className="text-sm text-muted-foreground">
                        {event.confirmedCount} confirmed
                        {event.waitlistedCount > 0 &&
                          ` · ${event.waitlistedCount} waitlisted`}
                      </p>
                    </div>
                    {rsvpListErrors[event.id] && (
                      <p className="mb-3 text-sm text-destructive" role="alert">
                        Could not load the RSVP list: {rsvpListErrors[event.id]}
                      </p>
                    )}
                    {loadingRsvpEventId === event.id ? (
                      <p className="text-sm text-muted-foreground" role="status">
                        Loading attendees…
                      </p>
                    ) : rsvpLists[event.id]?.length ? (
                      <div className="divide-y rounded-lg border bg-background">
                        {rsvpLists[event.id].map((attendee) => (
                          <div
                            key={attendee.id}
                            className="flex flex-wrap items-center justify-between gap-3 p-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="font-medium">
                                  {attendee.member.full_name}
                                </p>
                                {attendee.is_guest && (
                                  <Badge variant="outline">Guest</Badge>
                                )}
                              </div>
                              <p className="break-all text-sm text-muted-foreground">
                                {attendee.member.student_id}
                                {attendee.member.email &&
                                  ` · ${attendee.member.email}`}
                              </p>
                              {(attendee.member.course ||
                                attendee.member.year_level) && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {[attendee.member.course, attendee.member.year_level]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              )}
                              {attendee.checked_in && attendee.checked_in_at && (
                                <p className="mt-1 text-xs text-emerald-700">
                                  Checked in {formatDateTime(attendee.checked_in_at)}
                                </p>
                              )}
                            </div>
                            <Badge
                              variant={
                                attendee.checked_in
                                  ? "secondary"
                                  : attendee.rsvp_status === "confirmed"
                                    ? "default"
                                    : "outline"
                              }
                            >
                              {attendee.checked_in
                                ? "Checked in"
                                : attendee.rsvp_status === "confirmed"
                                  ? "Confirmed"
                                  : "Waitlisted"}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    ) : (
                      !rsvpListErrors[event.id] && (
                        <p className="text-sm text-muted-foreground">
                          No active RSVPs for this event yet.
                        </p>
                      )
                    )}
                  </CardContent>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {isAdmin && (
        <Card className="mt-10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <QrCode aria-hidden="true" />
              Organizer check-in
            </CardTitle>
            <CardDescription>
              Select an event to scan tickets or check attendees in manually.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            <div className="grid gap-2">
              <Label htmlFor="organizer-event">Event</Label>
              <select
                id="organizer-event"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={organizerEventId}
                onChange={(event) => {
                  const eventId = event.currentTarget.value
                  setOrganizerEventId(eventId)
                  setScannerResult(null)
                  if (eventId) void loadAttendees(eventId)
                  else setAttendees([])
                }}
              >
                <option value="">Select an event</option>
                {events
                  .filter((event) => event.status === "upcoming" || event.status === "ongoing")
                  .map((event) => (
                    <option key={event.id} value={event.id}>
                      {event.title} · {formatDateTime(event.start_time)}
                    </option>
                  ))}
              </select>
            </div>

            {activeEvent && (
              <>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div>
                    <p className="text-sm font-medium">Attendance</p>
                    <p className="mt-1 text-2xl font-semibold">
                      {checkedInCount}{" "}
                      <span className="text-base font-normal text-muted-foreground">
                        / {totalConfirmed} confirmed
                      </span>
                    </p>
                  </div>
                  <div className="h-3 self-center overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-[width]"
                      style={{
                        width: `${
                          totalConfirmed > 0
                            ? Math.min(100, (checkedInCount / totalConfirmed) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
                <div className="grid gap-5 lg:grid-cols-2">
                  <div>
                    <p className="mb-2 text-sm font-medium">Scan attendee ticket</p>
                    <QrScanner
                      onScan={(qrToken) => void checkIn(qrToken)}
                    />
                    {scannerResult && (
                      <div
                        className={`mt-3 rounded-lg border p-3 text-sm ${
                          scannerResult.kind === "success"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                            : scannerResult.kind === "warning"
                              ? "border-amber-300 bg-amber-50 text-amber-900"
                              : "border-destructive/30 bg-destructive/5 text-destructive"
                        }`}
                        role="status"
                      >
                        <p className="font-semibold">{scannerResult.message}</p>
                        {scannerResult.detail && <p className="mt-1">{scannerResult.detail}</p>}
                      </div>
                    )}
                    {isCheckingIn && (
                      <p className="mt-2 text-sm text-muted-foreground" role="status">
                        Verifying ticket…
                      </p>
                    )}
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">Manual check-in</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void loadAttendees(organizerEventId)}
                      >
                        Refresh
                      </Button>
                    </div>
                    {organizerError && (
                      <p className="mb-2 text-sm text-destructive" role="alert">
                        {organizerError}
                      </p>
                    )}
                    <div className="max-h-96 divide-y overflow-y-auto rounded-lg border">
                      {attendees.length === 0 ? (
                        <p className="p-4 text-sm text-muted-foreground">
                          No RSVPs for this event yet.
                        </p>
                      ) : (
                        attendees.map((attendee) => (
                          <div
                            key={attendee.id}
                            className="flex items-center justify-between gap-3 p-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="truncate text-sm font-medium">
                                  {attendee.member.full_name}
                                </p>
                                {attendee.is_guest && (
                                  <Badge variant="outline">Guest</Badge>
                                )}
                              </div>
                              <p className="truncate text-xs text-muted-foreground">
                                {attendee.member.student_id || attendee.member.email}
                              </p>
                              {(attendee.member.course ||
                                attendee.member.year_level) && (
                                <p className="truncate text-xs text-muted-foreground">
                                  {[attendee.member.course, attendee.member.year_level]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              )}
                              {attendee.checked_in && attendee.checked_in_at && (
                                <p className="mt-1 text-xs text-emerald-700">
                                  Checked in {formatDateTime(attendee.checked_in_at)}
                                </p>
                              )}
                            </div>
                            {attendee.checked_in ? (
                              <Badge variant="secondary">Checked in</Badge>
                            ) : attendee.rsvp_status === "confirmed" ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={isCheckingIn}
                                onClick={() =>
                                  void checkIn(attendee.qr_token, attendee)
                                }
                              >
                                <UserRoundCheck aria-hidden="true" />
                                Check in
                              </Button>
                            ) : (
                              <Badge variant="outline">Waitlisted</Badge>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog
        open={Boolean(guestRsvpEvent)}
        onOpenChange={(open) => {
          if (!open && !isSubmittingGuestRsvp) {
            setGuestRsvpEvent(null)
            setGuestRsvpError("")
          }
        }}
      >
        {guestRsvpEvent && (
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>RSVP as a guest</DialogTitle>
              <DialogDescription>
                No member account is needed. Enter your name, email, course,
                year level, and student ID for {guestRsvpEvent.title}. Keep your
                QR ticket if your RSVP is confirmed.
              </DialogDescription>
            </DialogHeader>
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                void submitGuestRsvp(event)
              }}
            >
              <div className="grid gap-2">
                <Label htmlFor="guest-rsvp-name">Full name</Label>
                <Input
                  id="guest-rsvp-name"
                  autoComplete="name"
                  maxLength={200}
                  required
                  value={guestRsvpForm.name}
                  onChange={(event) => {
                    const name = event.currentTarget.value
                    setGuestRsvpForm((current) => ({ ...current, name }))
                  }}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="guest-rsvp-email">Email</Label>
                <Input
                  id="guest-rsvp-email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                  value={guestRsvpForm.email}
                  onChange={(event) => {
                    const email = event.currentTarget.value
                    setGuestRsvpForm((current) => ({ ...current, email }))
                  }}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="guest-rsvp-course">Course / program</Label>
                  <Input
                    id="guest-rsvp-course"
                    maxLength={120}
                    required
                    value={guestRsvpForm.course}
                    onChange={(event) => {
                      const course = event.currentTarget.value
                      setGuestRsvpForm((current) => ({ ...current, course }))
                    }}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="guest-rsvp-year">Year level</Label>
                  <select
                    id="guest-rsvp-year"
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    required
                    value={guestRsvpForm.yearLevel}
                    onChange={(event) => {
                      const yearLevel = event.currentTarget.value
                      setGuestRsvpForm((current) => ({
                        ...current,
                        yearLevel,
                      }))
                    }}
                  >
                    <option value="">Select year level</option>
                    {[1, 2, 3, 4].map((year) => (
                      <option key={year} value={String(year)}>
                        {year}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="guest-rsvp-student-id">Student ID</Label>
                <Input
                  id="guest-rsvp-student-id"
                  autoComplete="off"
                  maxLength={8}
                  minLength={8}
                  pattern="[0-9]{2}-[0-9]{5}"
                  placeholder="00-00000"
                  required
                  title="Enter your student ID in the format 00-00000."
                  value={guestRsvpForm.studentId}
                  onChange={(event) => {
                    const studentId = event.currentTarget.value
                    setGuestRsvpForm((current) => ({
                      ...current,
                      studentId,
                    }))
                  }}
                />
              </div>
              {guestRsvpError && (
                <p className="text-sm text-destructive" role="alert">
                  {guestRsvpError}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmittingGuestRsvp}
                  onClick={() => setGuestRsvpEvent(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmittingGuestRsvp}>
                  {isSubmittingGuestRsvp ? "Submitting…" : "Submit RSVP"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>

      {isAdmin && (
        <Dialog
          open={isCreateOpen}
          onOpenChange={(open) => {
            if (!isCreating) setIsCreateOpen(open)
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>
                {editingEventId ? "Edit event" : "Create an event"}
              </DialogTitle>
              <DialogDescription>
                {editingEventId
                  ? "Update the event details and status."
                  : "Add an event to the community calendar."}
              </DialogDescription>
            </DialogHeader>
            <form className="grid gap-4" onSubmit={(event) => void createEvent(event)}>
              <div className="grid gap-2">
                <Label htmlFor="event-title">Title</Label>
                <Input
                  id="event-title"
                  required
                  maxLength={300}
                  value={eventForm.title}
                  onChange={(event) =>
                    updateEventForm("title", event.currentTarget.value)
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="event-description">Description</Label>
                <Textarea
                  id="event-description"
                  maxLength={10000}
                  value={eventForm.description}
                  onChange={(event) =>
                    updateEventForm("description", event.currentTarget.value)
                  }
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="event-type">Type</Label>
                  <select
                    id="event-type"
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                    value={eventForm.eventType}
                    onChange={(event) =>
                      updateEventForm("eventType", event.currentTarget.value)
                    }
                  >
                    {["Workshop", "Seminar", "Social", "Program"].map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="event-location">Location</Label>
                  <Input
                    id="event-location"
                    maxLength={500}
                    value={eventForm.location}
                    onChange={(event) =>
                      updateEventForm("location", event.currentTarget.value)
                    }
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="event-start">Start</Label>
                  <Input
                    id="event-start"
                    type="datetime-local"
                    required
                    value={eventForm.startTime}
                    onChange={(event) =>
                      updateEventForm("startTime", event.currentTarget.value)
                    }
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="event-end">End (optional)</Label>
                  <Input
                    id="event-end"
                    type="datetime-local"
                    value={eventForm.endTime}
                    onChange={(event) =>
                      updateEventForm("endTime", event.currentTarget.value)
                    }
                  />
                </div>
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="event-capacity">Maximum capacity (optional)</Label>
                  <Input
                    id="event-capacity"
                    type="number"
                    min={1}
                    step={1}
                    value={eventForm.maxCapacity}
                    onChange={(event) =>
                      updateEventForm("maxCapacity", event.currentTarget.value)
                    }
                  />
                </div>
                {editingEventId && (
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor="event-status">Event status</Label>
                    <select
                      id="event-status"
                      className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                      value={eventForm.status}
                      onChange={(event) =>
                        updateEventForm("status", event.currentTarget.value)
                      }
                    >
                      {(
                        [
                          "upcoming",
                          "ongoing",
                          "completed",
                          "cancelled",
                        ] as EventStatus[]
                      ).map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              {formError && (
                <p className="text-sm text-destructive" role="alert">
                  {formError}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isCreating}
                  onClick={() => {
                    setIsCreateOpen(false)
                    setEditingEventId("")
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreating}>
                  {isCreating
                    ? editingEventId
                      ? "Saving…"
                      : "Creating…"
                    : editingEventId
                      ? "Save changes"
                      : "Create event"}
                  {!isCreating && <Plus aria-hidden="true" />}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      <Dialog
        open={Boolean(activeTicket)}
        onOpenChange={(open) => {
          if (!open) setActiveTicket(null)
        }}
      >
        {activeTicket && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Event ticket</DialogTitle>
              <DialogDescription>{activeTicket.event.title}</DialogDescription>
            </DialogHeader>
            <div className="grid justify-items-center gap-4 py-2">
              {ticketDownloadError && (
                <p className="text-sm text-destructive" role="alert">
                  {ticketDownloadError}
                </p>
              )}
              <QRCodeSVG
                id="event-ticket-qr"
                value={activeTicket.rsvp.qr_token}
                size={240}
                level="H"
                includeMargin
                aria-label={`QR ticket for ${activeTicket.event.title}`}
                className="max-w-full"
              />
              <Badge
                variant={
                  activeTicket.rsvp.checked_in ? "secondary" : "default"
                }
                className="px-3 py-1"
              >
                {activeTicket.rsvp.checked_in ? (
                  <>
                    <Check aria-hidden="true" />
                    Checked In
                  </>
                ) : (
                  "Confirmed Ticket"
                )}
              </Badge>
              {activeTicket.rsvp.checked_in_at && (
                <p className="text-sm text-muted-foreground">
                  Checked in {formatDateTime(activeTicket.rsvp.checked_in_at)}
                </p>
              )}
              <p className="break-all text-center font-mono text-xs text-muted-foreground">
                {activeTicket.rsvp.qr_token}
              </p>
              <p className="text-center text-sm text-muted-foreground">
                Present this QR code to the event organizer at check-in.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  try {
                    downloadQrTicket(
                      "event-ticket-qr",
                      activeTicket.event.title
                    )
                    setTicketDownloadError("")
                  } catch (error) {
                    setTicketDownloadError(getErrorMessage(error))
                  }
                }}
              >
                <Download aria-hidden="true" />
                Download ticket
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </PageShell>
  )
}

export default EventList
