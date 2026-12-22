import { useEffect, useState, type FormEvent } from "react"
import {
  BadgeCheck,
  Download,
  IdCard,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  Ticket,
  UserRound,
  XCircle,
} from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { getSupabaseClient } from "@/lib/supabase"
import { downloadQrTicket } from "@/lib/download-qr-ticket"
import { PageShell } from "@/pages/PageShell"

type ProfileTicket = {
  id: string
  event_id: string
  qr_token: string
  rsvp_status: "confirmed" | "waitlisted" | "cancelled"
  checked_in: boolean
  checked_in_at: string | null
  event:
    | Array<{
        id: string
        title: string
        event_type: string
        location: string | null
        start_time: string
        end_time: string | null
        status: string
      }>
    | {
        id: string
        title: string
        event_type: string
        location: string | null
        start_time: string
        end_time: string | null
        status: string
      }
    | null
}

type ProfileProject = {
    id: string
    name: string
    description: string | null
    project_link: string | null
    thumbnail_url: string | null
    project_date: string
    status: string
    is_active: boolean
}

type ProfilePageProps = {
  member: {
    full_name: string
    email: string
    student_id: string
    role: "admin" | "super_account" | "member"
  }
  isSigningOut: boolean
  onSignOut: () => void
  onOpenUserManagement: () => void
}

function isProfileProject(value: unknown): value is ProfileProject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }
  const project = value as Record<string, unknown>
  return (
    typeof project.id === "string" &&
    typeof project.name === "string" &&
    (typeof project.description === "string" ||
      project.description === null) &&
    (typeof project.project_link === "string" ||
      project.project_link === null) &&
    (typeof project.thumbnail_url === "string" ||
      project.thumbnail_url === null) &&
    typeof project.project_date === "string" &&
    typeof project.status === "string" &&
    typeof project.is_active === "boolean"
  )
}

function getProjectThumbnailUrl(value: string | null): string | null {
  const thumbnail = value?.trim()
  if (!thumbnail) return null

  try {
    const url = new URL(thumbnail)
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null
  } catch {
    const bucket = "project_thumbnails/"
    const objectPath = thumbnail.startsWith(bucket)
      ? thumbnail.slice(bucket.length)
      : thumbnail
    return getSupabaseClient()
      .storage.from("project_thumbnails")
      .getPublicUrl(objectPath.replace(/^\/+/, "")).data.publicUrl
  }
}

function getProjectLink(value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null
  } catch {
    return null
  }
}

function formatProjectDate(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date)
}

function formatEventDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeStyle: "short",
  }).format(date)
}

function ProfilePage({
  member,
  isSigningOut,
  onSignOut,
  onOpenUserManagement,
}: ProfilePageProps) {
  const [tickets, setTickets] = useState<ProfileTicket[]>([])
  const [isLoadingTickets, setIsLoadingTickets] = useState(true)
  const [ticketError, setTicketError] = useState("")
  const [ticketDownloadError, setTicketDownloadError] = useState("")
  const [cancellingTicketId, setCancellingTicketId] = useState("")
  const [showSuperAccountAccess, setShowSuperAccountAccess] = useState(false)
  const [superAccountPassword, setSuperAccountPassword] = useState("")
  const [isAccessingSuperAccount, setIsAccessingSuperAccount] =
    useState(false)
  const [superAccountError, setSuperAccountError] = useState("")
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const [deleteAccountError, setDeleteAccountError] = useState("")
  const [projects, setProjects] = useState<ProfileProject[]>([])
  const [isLoadingProjects, setIsLoadingProjects] = useState(true)
  const [projectError, setProjectError] = useState("")

  useEffect(() => {
    let active = true

    async function loadTickets() {
      try {
        const supabase = getSupabaseClient()
        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!sessionData.session) {
          throw new Error("Sign in to view your event tickets.")
        }

        const { data, error } = await supabase
          .from("event_rsvps")
          .select(
            `
              id,
              event_id,
              qr_token,
              rsvp_status,
              checked_in,
              checked_in_at,
              event:events (
                id,
                title,
                event_type,
                location,
                start_time,
                end_time,
                status
              )
            `
          )
          .eq("member_id", sessionData.session.user.id)
          .neq("rsvp_status", "cancelled")
          .order("created_at", { ascending: false })
        if (error) throw error
        if (active) setTickets(data as ProfileTicket[])
      } catch (error) {
        if (active) {
          setTicketError(
            error instanceof Error
              ? error.message
              : "Could not load your event tickets."
          )
        }
      } finally {
        if (active) setIsLoadingTickets(false)
      }
    }

    void loadTickets()
    return () => {
      active = false
    }
  }, [])

  async function cancelTicket(ticket: ProfileTicket) {
    setCancellingTicketId(ticket.id)
    setTicketDownloadError("")
    try {
      const supabase = getSupabaseClient()
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession()
      if (sessionError) throw sessionError
      if (!sessionData.session) {
        throw new Error("Sign in to cancel your RSVP.")
      }

      const response = await fetch("/api/event-rsvps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify({
          action: "cancel-member-rsvp",
          rsvpId: ticket.id,
        }),
      })
      const result: unknown = await response.json()
      if (
        !response.ok ||
        typeof result !== "object" ||
        result === null ||
        !("cancelled" in result) ||
        result.cancelled !== true
      ) {
        const message =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Could not cancel your RSVP."
        throw new Error(message)
      }
      setTickets((current) =>
        current.filter((item) => item.id !== ticket.id)
      )
    } catch (error) {
      setTicketDownloadError(
        error instanceof Error ? error.message : "Could not cancel your RSVP."
      )
    } finally {
      setCancellingTicketId("")
    }
  }

    async function deleteOwnAccount() {
      if (
        !window.confirm(
          "Delete your account and all of your projects? This cannot be undone."
        )
      ) {
        return
      }

      setIsDeletingAccount(true)
      setDeleteAccountError("")
      try {
        const supabase = getSupabaseClient()
        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!sessionData.session) {
          throw new Error("Sign in to delete your account.")
        }

        const response = await fetch("/api/member-registration", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionData.session.access_token}`,
          },
          body: JSON.stringify({ action: "delete-own-account" }),
        })
        const result: unknown = await response.json()
        if (
          !response.ok ||
          typeof result !== "object" ||
          result === null ||
          !("deleted" in result) ||
          result.deleted !== true
        ) {
          const message =
            typeof result === "object" &&
            result !== null &&
            "error" in result &&
            typeof result.error === "string"
              ? result.error
              : "Your account could not be deleted."
          throw new Error(message)
        }
        onSignOut()
      } catch (error) {
        setDeleteAccountError(
          error instanceof Error
            ? error.message
            : "Your account could not be deleted."
        )
      } finally {
        setIsDeletingAccount(false)
      }
    }

    async function accessSuperAccount(event: FormEvent<HTMLFormElement>) {
      event.preventDefault()
      setIsAccessingSuperAccount(true)
      setSuperAccountError("")
      try {
        const supabase = getSupabaseClient()
        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!sessionData.session) {
          throw new Error("Sign in with your administrator account first.")
        }

        const response = await fetch("/api/super-account", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionData.session.access_token}`,
          },
          body: JSON.stringify({ password: superAccountPassword }),
        })
        const result: unknown = await response.json()
        if (
          !response.ok ||
          typeof result !== "object" ||
          result === null ||
          !("accessToken" in result) ||
          typeof result.accessToken !== "string"
        ) {
          const message =
            typeof result === "object" &&
            result !== null &&
            "error" in result &&
            typeof result.error === "string"
              ? result.error
              : "Super account access failed."
          throw new Error(message)
        }

        window.sessionStorage.setItem(
          "msc-super-account-access",
          result.accessToken
        )
        setSuperAccountPassword("")
        onOpenUserManagement()
      } catch (error) {
        setSuperAccountError(
          error instanceof Error
            ? error.message
            : "Super account access failed."
        )
      } finally {
        setIsAccessingSuperAccount(false)
      }
    }

  useEffect(() => {
    let active = true

    async function loadMemberProjects() {
      try {
        const supabase = getSupabaseClient()
        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!sessionData.session) {
          throw new Error("Sign in to view your projects.")
        }

        const { data, error } = await supabase
          .schema("public")
          .from("projects")
          .select(
            "id, name, description, project_link, thumbnail_url, project_date, status, is_active"
          )
          .eq("member_id", sessionData.session.user.id)
          .order("created_at", { ascending: false })
        if (error) throw error
        if (!Array.isArray(data) || !data.every(isProfileProject)) {
          throw new Error("The project service returned invalid project data.")
        }
        if (active) setProjects(data)
      } catch (error) {
        if (active) {
          setProjectError(
            error instanceof Error
              ? error.message
              : "Could not load your projects."
          )
        }
      } finally {
        if (active) setIsLoadingProjects(false)
      }
    }

    void loadMemberProjects()
    return () => {
      active = false
    }
  }, [])

  const initials = member.full_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
  const firstName = member.full_name.trim().split(/\s+/)[0] || "Member"

  return (
    <PageShell
      eyebrow="Member Profile"
      title={`Welcome, ${firstName}`}
      description="Manage your profile, projects, and event tickets in one place."
      icon={UserRound}
      bannerTheme="brand-light"
    >
      <div className="mx-auto max-w-5xl space-y-6">
        <Card className="overflow-hidden border-slate-200 shadow-sm">
          <CardContent className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="flex size-20 shrink-0 items-center justify-center rounded-full bg-blue-100 text-2xl font-semibold text-blue-950 ring-4 ring-white shadow-sm">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-semibold tracking-tight">
                  {member.full_name}
                </h2>
                <Badge className="gap-1 bg-emerald-100 text-emerald-900 hover:bg-emerald-100">
                  <BadgeCheck aria-hidden="true" className="size-3.5" />
                  {member.role === "admin" || member.role === "super_account"
                    ? "Admin"
                    : "Member"}
                </Badge>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {member.role === "admin" || member.role === "super_account"
                  ? "Your administrator account can review membership applications."
                  : "Your account details are managed securely by Supabase Auth."}
              </p>
            </div>
            {(member.role === "admin" || member.role === "super_account") && (
              <Button type="button" onClick={onOpenUserManagement}>
                <ShieldCheck aria-hidden="true" />
                User management
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={isSigningOut}
              onClick={onSignOut}
            >
              <LogOut aria-hidden="true" />
              {isSigningOut ? "Signing out…" : "Sign out"}
            </Button>
          </CardContent>
        </Card>

        {member.role === "admin" && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound aria-hidden="true" className="size-5" />
                Access super account
              </CardTitle>
              <CardDescription>
                Enter the super account password to unlock promote and demote
                controls.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!showSuperAccountAccess ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowSuperAccountAccess(true)}
                >
                  <KeyRound aria-hidden="true" />
                  Access super account
                </Button>
              ) : (
                <form
                  className="max-w-md space-y-3"
                  onSubmit={accessSuperAccount}
                >
                  <div className="space-y-2">
                    <Label htmlFor="super-account-password">
                      Super account password
                    </Label>
                    <Input
                      id="super-account-password"
                      type="password"
                      autoComplete="off"
                      value={superAccountPassword}
                      onChange={(event) =>
                        setSuperAccountPassword(event.currentTarget.value)
                      }
                      required
                    />
                  </div>
                  {superAccountError && (
                    <p className="text-sm text-destructive" role="alert">
                      {superAccountError}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      disabled={isAccessingSuperAccount}
                    >
                      {isAccessingSuperAccount
                        ? "Checking…"
                        : "Unlock super account"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setShowSuperAccountAccess(false)
                        setSuperAccountError("")
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6 md:grid-cols-[1.4fr_0.8fr]">
          <Card>
            <CardHeader>
              <CardTitle>Profile details</CardTitle>
              <CardDescription>
                Information associated with your member record.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-border p-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Mail aria-hidden="true" className="size-4" />
                  Email address
                </div>
                <p className="mt-2 break-all font-medium">{member.email}</p>
              </div>
              <div className="rounded-xl border border-border p-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <IdCard aria-hidden="true" className="size-4" />
                  Student ID
                </div>
                <p className="mt-2 font-medium">{member.student_id}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Account access</CardTitle>
              <CardDescription>
                Your password is securely handled by Supabase Auth and is not
                stored in the member profile.
              </CardDescription>
            </CardHeader>
          </Card>

        </div>

        <Card>
          <CardHeader>
            <CardTitle>My projects</CardTitle>
            <CardDescription>
              Projects you have shared with the community, including inactive
              drafts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingProjects ? (
              <p className="text-sm text-muted-foreground" role="status">
                Loading your projects…
              </p>
            ) : projectError ? (
              <p className="text-sm text-destructive" role="alert">
                Could not load your projects: {projectError}
              </p>
            ) : projects.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                You haven’t shared any projects yet.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {projects.map((project) => {
                  const thumbnailUrl = getProjectThumbnailUrl(
                    project.thumbnail_url
                  )
                  const projectLink = getProjectLink(project.project_link)
                  const projectStatus =
                    project.status === "Finished"
                      ? project.status
                      : "In development"

                  return (
                    <Card
                      key={project.id}
                      className="gap-0 overflow-hidden border-border/70 py-0 shadow-none"
                    >
                      {thumbnailUrl && (
                        <img
                          src={thumbnailUrl}
                          alt={`Thumbnail for ${project.name}`}
                          className="aspect-video w-full object-cover"
                        />
                      )}
                      <CardHeader className="py-4">
                        <div className="flex flex-wrap gap-2">
                          <Badge variant="outline">{projectStatus}</Badge>
                          <Badge
                            variant={project.is_active ? "secondary" : "outline"}
                          >
                            {project.is_active ? "Active" : "Not active"}
                          </Badge>
                        </div>
                        <CardTitle className="pt-1 text-base">
                          {project.name}
                        </CardTitle>
                        <CardDescription>
                          {formatProjectDate(project.project_date)}
                        </CardDescription>
                        {project.description && (
                          <CardDescription className="line-clamp-3 leading-6">
                            {project.description}
                          </CardDescription>
                        )}
                      </CardHeader>
                      {projectLink && (
                        <CardContent className="pb-4">
                          <a
                            className="text-sm font-medium text-blue-700 hover:underline"
                            href={projectLink}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Open project link
                          </a>
                        </CardContent>
                      )}
                    </Card>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Ticket aria-hidden="true" className="size-5" />
              My event tickets
            </CardTitle>
            <CardDescription>
              Your active RSVPs and QR codes for event check-in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {ticketDownloadError && (
              <p className="mb-4 text-sm text-destructive" role="alert">
                {ticketDownloadError}
              </p>
            )}
            {isLoadingTickets ? (
              <p className="text-sm text-muted-foreground" role="status">
                Loading your tickets…
              </p>
            ) : ticketError ? (
              <p className="text-sm text-destructive" role="alert">
                Could not load your event tickets: {ticketError}
              </p>
            ) : tickets.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                You don’t have any active event RSVPs yet.
              </p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {tickets.map((ticket) => {
                  const event = Array.isArray(ticket.event)
                    ? ticket.event[0]
                    : ticket.event
                  const eventTitle = event?.title ?? "Community event"
                  const ticketReference = ticket.id.slice(0, 8).toUpperCase()
                  return (
                    <div key={ticket.id} className="mx-auto w-full max-w-[360px]">
                      <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-lg">
                        <div className="p-4 sm:p-5">
                          <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                            Member
                          </p>
                          <p className="mt-1 text-xl font-semibold tracking-tight">
                            {member.full_name}
                          </p>

                          <div className="mt-5 flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                                Event
                              </p>
                              <h3 className="mt-1 text-lg font-semibold leading-tight">
                                {eventTitle}
                              </h3>
                            </div>
                            <Badge variant="outline" className="shrink-0">
                              {event?.event_type ?? "Event"}
                            </Badge>
                          </div>

                          <div className="mt-5 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
                            <div>
                              <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                                Date & time
                              </p>
                              <p className="mt-1 text-sm font-medium">
                                {event
                                  ? formatEventDate(event.start_time)
                                  : "Schedule unavailable"}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                                Location
                              </p>
                              <p className="mt-1 text-sm font-medium">
                                {event?.location || "To be announced"}
                              </p>
                            </div>
                          </div>

                          <div className="mt-5 grid grid-cols-3 gap-3 border-t border-slate-100 pt-5">
                            <div>
                              <p className="text-xs text-muted-foreground">
                                Ticket ref
                              </p>
                              <p className="mt-1 text-sm font-semibold">
                                {ticketReference}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-muted-foreground">
                                Status
                              </p>
                              <p className="mt-1 text-sm font-semibold">
                                {ticket.checked_in
                                  ? "Checked in"
                                  : ticket.rsvp_status === "confirmed"
                                    ? "Confirmed"
                                    : "Waitlisted"}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-muted-foreground">
                                Ticket
                              </p>
                              <p className="mt-1 text-sm font-semibold">
                                QR
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="relative border-t-2 border-dashed border-slate-200 px-5 py-6">
                          <span
                            aria-hidden="true"
                            className="absolute -left-3 -top-3 size-6 rounded-full bg-slate-50"
                          />
                          <span
                            aria-hidden="true"
                            className="absolute -right-3 -top-3 size-6 rounded-full bg-slate-50"
                          />
                          {ticket.rsvp_status === "confirmed" ? (
                            <div className="flex flex-col items-center">
                              <div className="rounded-xl border border-slate-200 bg-white p-3">
                                <QRCodeSVG
                                  id={`profile-ticket-${ticket.id}`}
                                  value={ticket.qr_token}
                                  size={144}
                                  level="H"
                                  includeMargin
                                  aria-label={`QR ticket for ${eventTitle}`}
                                />
                              </div>
                              <p className="mt-3 text-xs text-muted-foreground">
                                Scan this QR code at event check-in
                              </p>
                            </div>
                          ) : (
                            <p className="text-center text-sm text-muted-foreground">
                              Your ticket is waitlisted. QR access will be available
                              after confirmation.
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap justify-center gap-2">
                        {ticket.rsvp_status === "confirmed" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              try {
                                downloadQrTicket(
                                  `profile-ticket-${ticket.id}`,
                                  eventTitle
                                )
                                setTicketDownloadError("")
                              } catch (error) {
                                setTicketDownloadError(
                                  error instanceof Error
                                    ? error.message
                                    : "Could not download the ticket."
                                )
                              }
                            }}
                          >
                            <Download aria-hidden="true" />
                            Download ticket
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={Boolean(cancellingTicketId)}
                          onClick={() => void cancelTicket(ticket)}
                        >
                          <XCircle aria-hidden="true" />
                          {cancellingTicketId === ticket.id
                            ? "Cancelling…"
                            : "Cancel RSVP"}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {member.role === "member" && (
          <Card className="border-destructive/30">
            <CardHeader>
              <CardTitle className="text-destructive">Delete account</CardTitle>
              <CardDescription>
                Permanently delete your account and all projects you uploaded.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {deleteAccountError && (
                <p className="mb-3 text-sm text-destructive" role="alert">
                  {deleteAccountError}
                </p>
              )}
              <Button
                type="button"
                variant="destructive"
                disabled={isDeletingAccount}
                onClick={() => void deleteOwnAccount()}
              >
                {isDeletingAccount ? "Deleting…" : "Delete my account"}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </PageShell>
  )
}

export default ProfilePage
