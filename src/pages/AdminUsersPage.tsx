import { useEffect, useState } from "react"
import { Check, UsersRound } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { getSupabaseClient } from "@/lib/supabase"
import { PageShell } from "@/pages/PageShell"

type RegistrationApplication = {
  submission_id: string
  user_id: string
  full_name: string
  preferred_name: string
  personal_email: string
  school_email: string
  mobile_number: string
  student_id: string
  program: string
  year_level: string
  section: string
  graduation_year: number
  skill_level: string
  interest_areas: string[]
  microsoft_tools: string[]
  github_username: string
  portfolio_link: string
  previous_community: string
  motivation: string
  learning_goals: string
  contribution: string
  activities: string[]
  committees: string[]
  availability: string[]
  status: "pending"
}

type MemberDirectoryEntry = {
  id: string
  full_name: string
  email: string
  course: string
  year: string
  role: "member" | "admin"
}

type FeedbackEntry = {
  id: number
  name: string
  email: string
  subject: string
  message: string
  created_at: string
}

type PendingAdminEntry = {
  id: string
  full_name: string
  student_id: string
  email: string
  role: "pending_admin"
  created_at: string
}

type AdminAccountEntry = {
  id: string
  full_name: string
  student_id: string
  email: string
  created_at: string
}

type AdminSection =
  | "members"
  | "admins"
  | "feedback"
  | "pending"
  | "pending-admins"

type ApplicationFileKey = "cv" | "ovrf" | "letter"

const applicationFiles: Array<{ key: ApplicationFileKey; label: string }> = [
  { key: "cv", label: "CV" },
  { key: "ovrf", label: "OVRF" },
  { key: "letter", label: "Letter of intent" },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

function isRegistrationApplication(
  value: unknown
): value is RegistrationApplication {
  if (!isRecord(value)) return false
  return (
    typeof value.submission_id === "string" &&
    typeof value.user_id === "string" &&
    typeof value.full_name === "string" &&
    typeof value.preferred_name === "string" &&
    typeof value.personal_email === "string" &&
    typeof value.school_email === "string" &&
    typeof value.mobile_number === "string" &&
    typeof value.student_id === "string" &&
    typeof value.program === "string" &&
    typeof value.year_level === "string" &&
    typeof value.section === "string" &&
    typeof value.graduation_year === "number" &&
    typeof value.skill_level === "string" &&
    isStringArray(value.interest_areas) &&
    isStringArray(value.microsoft_tools) &&
    typeof value.github_username === "string" &&
    typeof value.portfolio_link === "string" &&
    typeof value.previous_community === "string" &&
    typeof value.motivation === "string" &&
    typeof value.learning_goals === "string" &&
    typeof value.contribution === "string" &&
    isStringArray(value.activities) &&
    isStringArray(value.committees) &&
    isStringArray(value.availability) &&
    value.status === "pending"
  )
}

function isMemberDirectoryEntry(value: unknown): value is MemberDirectoryEntry {
  if (!isRecord(value)) return false
  return (
    typeof value.id === "string" &&
    typeof value.full_name === "string" &&
    typeof value.email === "string" &&
    typeof value.course === "string" &&
    typeof value.year === "string" &&
    (value.role === "member" || value.role === "admin")
  )
}

function isFeedbackEntry(value: unknown): value is FeedbackEntry {
  if (!isRecord(value)) return false
  return (
    typeof value.id === "number" &&
    typeof value.name === "string" &&
    typeof value.email === "string" &&
    typeof value.subject === "string" &&
    typeof value.message === "string" &&
    typeof value.created_at === "string"
  )
}

function isPendingAdminEntry(value: unknown): value is PendingAdminEntry {
  if (!isRecord(value)) return false
  return (
    typeof value.id === "string" &&
    typeof value.full_name === "string" &&
    typeof value.student_id === "string" &&
    typeof value.email === "string" &&
    value.role === "pending_admin" &&
    typeof value.created_at === "string"
  )
}

function isAdminAccountEntry(value: unknown): value is AdminAccountEntry {
  if (!isRecord(value)) return false
  return (
    typeof value.id === "string" &&
    typeof value.full_name === "string" &&
    typeof value.student_id === "string" &&
    typeof value.email === "string" &&
    typeof value.created_at === "string"
  )
}

async function sendFeedbackAdminRequest(): Promise<Record<string, unknown>> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error) throw error
  if (!data.session) {
    throw new Error("Sign in with an administrator account to continue.")
  }

  const response = await fetch("/api/feedback", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({ action: "list-feedbacks" }),
  })
  const result: unknown = await response.json()
  if (
    !response.ok ||
    typeof result !== "object" ||
    result === null ||
    Array.isArray(result)
  ) {
    const message =
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : "The feedback service returned an unreadable response."
    throw new Error(message)
  }
  return result as Record<string, unknown>
}

async function sendAdminRequest(
  action:
    | "list-applications"
    | "list-members"
    | "list-pending-admins"
    | "list-admins"
    | "approve-pending-admin"
    | "promote-member"
    | "demote-member"
    | "approve-application"
    | "create-application-file-url",
  submissionId?: string,
  memberId?: string,
  fileKey?: ApplicationFileKey
): Promise<Record<string, unknown>> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error) throw error
  if (!data.session) {
    throw new Error("Sign in with an administrator account to continue.")
  }

  const response = await fetch("/api/member-registration", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({
      action,
      submissionId,
      userId: memberId,
      fileKey,
      superAccountToken:
        window.sessionStorage.getItem("msc-super-account-access") ?? undefined,
    }),
  })
  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error("The user management service returned an unreadable response.")
  }
  if (!response.ok) {
    const message =
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : `The request failed (HTTP ${response.status}).`
    throw new Error(message)
  }
  if (!isRecord(result)) {
    throw new Error("The user management service returned an invalid response.")
  }
  return result
}

function parseApplications(result: Record<string, unknown>) {
  if (
    !Array.isArray(result.applications) ||
    !result.applications.every(isRegistrationApplication)
  ) {
    throw new Error("The user management service returned invalid applications.")
  }
  return result.applications
}

function parseMembers(result: Record<string, unknown>) {
  if (
    !Array.isArray(result.members) ||
    !result.members.every(isMemberDirectoryEntry)
  ) {
    throw new Error("The user management service returned invalid members.")
  }
  return {
    members: result.members,
    canManageAdmins: result.canManageAdmins === true,
  }
}

function parseFeedbacks(result: Record<string, unknown>) {
  if (
    !Array.isArray(result.feedbacks) ||
    !result.feedbacks.every(isFeedbackEntry)
  ) {
    throw new Error("The feedback service returned invalid feedback.")
  }
  return result.feedbacks
}

function parsePendingAdmins(result: Record<string, unknown>) {
  if (
    !Array.isArray(result.pendingAdmins) ||
    !result.pendingAdmins.every(isPendingAdminEntry)
  ) {
    throw new Error(
      "The user management service returned invalid pending administrators."
    )
  }
  return result.pendingAdmins
}

function parseAdmins(result: Record<string, unknown>) {
  if (!Array.isArray(result.admins) || !result.admins.every(isAdminAccountEntry)) {
    throw new Error(
      "The user management service returned invalid administrator accounts."
    )
  }
  return result.admins
}

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Could not complete the user management request."
}

function AdminUsersPage() {
  const [activeSection, setActiveSection] =
    useState<AdminSection>("pending")
  const [applications, setApplications] = useState<RegistrationApplication[]>([])
  const [members, setMembers] = useState<MemberDirectoryEntry[]>([])
  const [canManageAdmins, setCanManageAdmins] = useState(false)
  const [feedbacks, setFeedbacks] = useState<FeedbackEntry[]>([])
  const [pendingAdmins, setPendingAdmins] = useState<PendingAdminEntry[]>([])
  const [admins, setAdmins] = useState<AdminAccountEntry[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isMembersLoading, setIsMembersLoading] = useState(true)
  const [isFeedbacksLoading, setIsFeedbacksLoading] = useState(true)
  const [isPendingAdminsLoading, setIsPendingAdminsLoading] = useState(true)
  const [isAdminsLoading, setIsAdminsLoading] = useState(false)
  const [approvingId, setApprovingId] = useState("")
  const [promotingId, setPromotingId] = useState("")
  const [approvingPendingAdminId, setApprovingPendingAdminId] =
    useState("")
  const [openingFileKey, setOpeningFileKey] = useState("")
  const [documentUrls, setDocumentUrls] = useState<Record<string, string>>({})
  const [errorMessage, setErrorMessage] = useState("")
  const [membersErrorMessage, setMembersErrorMessage] = useState("")
  const [feedbacksErrorMessage, setFeedbacksErrorMessage] = useState("")
  const [pendingAdminsErrorMessage, setPendingAdminsErrorMessage] =
    useState("")
  const [adminsErrorMessage, setAdminsErrorMessage] = useState("")
  const [statusMessage, setStatusMessage] = useState("")

  function exitSuperAccount() {
    window.sessionStorage.removeItem("msc-super-account-access")
    setCanManageAdmins(false)
    setStatusMessage("Super account access has been exited.")
  }

  useEffect(() => {
    let active = true
    void sendAdminRequest("list-applications")
      .then(parseApplications)
      .then((pendingApplications) => {
        if (active) setApplications(pendingApplications)
      })
      .catch((error: unknown) => {
        if (active) setErrorMessage(getErrorMessage(error))
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    void sendFeedbackAdminRequest()
      .then(parseFeedbacks)
      .then((feedbackEntries) => {
        if (active) setFeedbacks(feedbackEntries)
      })
      .catch((error: unknown) => {
        if (active) setFeedbacksErrorMessage(getErrorMessage(error))
      })
      .finally(() => {
        if (active) setIsFeedbacksLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    void sendAdminRequest("list-members")
      .then(parseMembers)
      .then((directory) => {
        if (active) {
          setMembers(directory.members)
          setCanManageAdmins(directory.canManageAdmins)
        }
      })
      .catch((error: unknown) => {
        if (active) setMembersErrorMessage(getErrorMessage(error))
      })
      .finally(() => {
        if (active) setIsMembersLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!canManageAdmins) {
      setPendingAdmins([])
      setPendingAdminsErrorMessage("")
      setIsPendingAdminsLoading(false)
      return
    }

    let active = true
    setIsPendingAdminsLoading(true)
    void sendAdminRequest("list-pending-admins")
      .then(parsePendingAdmins)
      .then((entries) => {
        if (active) setPendingAdmins(entries)
      })
      .catch((error: unknown) => {
        if (active) {
          setPendingAdminsErrorMessage(getErrorMessage(error))
        }
      })
      .finally(() => {
        if (active) setIsPendingAdminsLoading(false)
      })
    return () => {
      active = false
    }
  }, [canManageAdmins])

  useEffect(() => {
    if (!canManageAdmins || activeSection !== "admins") {
      if (!canManageAdmins) {
        setAdmins([])
        setAdminsErrorMessage("")
        setIsAdminsLoading(false)
      }
      return
    }

    let active = true
    setIsAdminsLoading(true)
    setAdminsErrorMessage("")
    void sendAdminRequest("list-admins")
      .then(parseAdmins)
      .then((entries) => {
        if (active) setAdmins(entries)
      })
      .catch((error: unknown) => {
        if (active) setAdminsErrorMessage(getErrorMessage(error))
      })
      .finally(() => {
        if (active) setIsAdminsLoading(false)
      })
    return () => {
      active = false
    }
  }, [activeSection, canManageAdmins])

  async function approveApplication(application: RegistrationApplication) {
    setApprovingId(application.submission_id)
    setErrorMessage("")
    setStatusMessage("")
    try {
      await sendAdminRequest("approve-application", application.submission_id)
      setApplications((current) =>
        current.filter(
          (item) => item.submission_id !== application.submission_id
        )
      )
      setMembersErrorMessage("")
      void sendAdminRequest("list-members")
        .then(parseMembers)
        .then((directory) => {
          setMembers(directory.members)
          setCanManageAdmins(directory.canManageAdmins)
        })
        .catch((error: unknown) =>
          setMembersErrorMessage(getErrorMessage(error))
        )
      setStatusMessage(`${application.full_name} was accepted as a member.`)
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setApprovingId("")
    }
  }

  async function promoteMember(member: MemberDirectoryEntry) {
    setPromotingId(member.id)
    setMembersErrorMessage("")
    setStatusMessage("")
    try {
      await sendAdminRequest("promote-member", undefined, member.id)
      setMembers((current) =>
        current.map((item) =>
          item.id === member.id ? { ...item, role: "admin" } : item
        )
      )
      setStatusMessage(`${member.full_name} was promoted to administrator.`)
    } catch (error) {
      setMembersErrorMessage(getErrorMessage(error))
    } finally {
      setPromotingId("")
    }
  }

  async function demoteMember(member: MemberDirectoryEntry) {
    setPromotingId(member.id)
    setMembersErrorMessage("")
    setStatusMessage("")
    try {
      await sendAdminRequest("demote-member", undefined, member.id)
      setMembers((current) =>
        current.map((item) =>
          item.id === member.id ? { ...item, role: "member" } : item
        )
      )
      setStatusMessage(`${member.full_name} was demoted to member.`)
    } catch (error) {
      setMembersErrorMessage(getErrorMessage(error))
    } finally {
      setPromotingId("")
    }
  }

  async function demoteAdmin(admin: AdminAccountEntry) {
    setPromotingId(admin.id)
    setAdminsErrorMessage("")
    setStatusMessage("")
    try {
      await sendAdminRequest("demote-member", undefined, admin.id)
      setAdmins((current) => current.filter((item) => item.id !== admin.id))
      setMembers((current) => {
        const existingMember = current.find((item) => item.id === admin.id)
        if (existingMember) {
          return current.map((item) =>
            item.id === admin.id ? { ...item, role: "member" } : item
          )
        }
        return [
          ...current,
          {
            id: admin.id,
            full_name: admin.full_name,
            email: admin.email,
            course: "",
            year: "",
            role: "member" as const,
          },
        ].sort((left, right) => left.full_name.localeCompare(right.full_name))
      })
      setStatusMessage(`${admin.full_name} was demoted to member.`)
    } catch (error) {
      setAdminsErrorMessage(getErrorMessage(error))
    } finally {
      setPromotingId("")
    }
  }

  async function approvePendingAdmin(member: PendingAdminEntry) {
    setApprovingPendingAdminId(member.id)
    setPendingAdminsErrorMessage("")
    setStatusMessage("")
    try {
      await sendAdminRequest(
        "approve-pending-admin",
        undefined,
        member.id
      )
      setPendingAdmins((current) =>
        current.filter((item) => item.id !== member.id)
      )
      setStatusMessage(`${member.full_name} was approved as an administrator.`)
    } catch (error) {
      setPendingAdminsErrorMessage(getErrorMessage(error))
    } finally {
      setApprovingPendingAdminId("")
    }
  }

  async function prepareApplicationFile(
    application: RegistrationApplication,
    file: { key: ApplicationFileKey; label: string }
  ) {
    const requestKey = `${application.submission_id}:${file.key}`
    setOpeningFileKey(requestKey)
    setErrorMessage("")
    try {
      const result = await sendAdminRequest(
        "create-application-file-url",
        application.submission_id,
        undefined,
        file.key
      )
      const signedUrl = result.signedUrl
      if (typeof signedUrl !== "string") {
        throw new Error("The document service did not return a secure link.")
      }
      setDocumentUrls((current) => ({
        ...current,
        [requestKey]: signedUrl,
      }))
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setOpeningFileKey("")
    }
  }

  return (
    <PageShell
      eyebrow="Administrator tools"
      title="User management"
      description="Review pending membership applications and accept applicants as members."
      icon={UsersRound}
      bannerTheme="brand-light"
    >
      <section className="mx-auto max-w-5xl space-y-5">
        {errorMessage && (
          <p
            className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            role="alert"
          >
            {errorMessage}
          </p>
        )}
        {statusMessage && (
          <p
            className="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900"
            role="status"
          >
            {statusMessage}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <nav
            className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-muted/40 p-1"
            aria-label="User management sections"
          >
          {([
            ["pending", "Pending applications"],
            ["members", "Member directory"],
            ...(canManageAdmins
              ? [
                  ["admins", "Administrators"] as const,
                  ["pending-admins", "Pending admins"] as const,
                ]
              : []),
            ["feedback", "Feedback"],
          ] as const).map(([section, label]) => (
            <Button
              key={section}
              type="button"
              variant={activeSection === section ? "secondary" : "ghost"}
              size="sm"
              className="shrink-0"
              aria-current={activeSection === section ? "page" : undefined}
              onClick={() => setActiveSection(section)}
            >
              {label}
            </Button>
          ))}
          </nav>
          {canManageAdmins && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exitSuperAccount}
            >
              Exit super account
            </Button>
          )}
        </div>

        {activeSection === "members" && (
          <Card>
          <CardHeader>
            <CardTitle>Member directory</CardTitle>
            <CardDescription>
              Accepted members with their email, course, and year level.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isMembersLoading ? (
              <p className="text-sm text-muted-foreground" role="status">
                Loading members…
              </p>
            ) : membersErrorMessage ? (
              <p className="text-sm text-destructive" role="alert">
                {membersErrorMessage}
              </p>
            ) : members.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                There are no accepted members.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium">Email</th>
                      <th className="px-3 py-2 font-medium">Course</th>
                      <th className="px-3 py-2 font-medium">Year</th>
                      <th className="px-3 py-2 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((member) => (
                      <tr key={member.id} className="border-b last:border-0">
                        <td className="px-3 py-3 font-medium">
                          {member.full_name}
                        </td>
                        <td className="break-all px-3 py-3 text-muted-foreground">
                          {member.email}
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">
                          {member.course || "Not provided"}
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">
                          {member.year || "Not provided"}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-2">
                            {canManageAdmins && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={Boolean(promotingId)}
                                onClick={() =>
                                  member.role === "admin"
                                    ? void demoteMember(member)
                                    : void promoteMember(member)
                                }
                              >
                                {promotingId === member.id
                                  ? member.role === "admin"
                                    ? "Demoting…"
                                    : "Promoting…"
                                  : member.role === "admin"
                                    ? "Demote to member"
                                    : "Promote to admin"}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
          </Card>
        )}

        {activeSection === "pending-admins" && canManageAdmins && (
          <Card>
            <CardHeader>
              <CardTitle>Pending administrator accounts</CardTitle>
              <CardDescription>
                Review administrator accounts created through the restricted
                registration page.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isPendingAdminsLoading ? (
                <p className="text-sm text-muted-foreground" role="status">
                  Loading pending administrator accounts…
                </p>
              ) : pendingAdminsErrorMessage ? (
                <p className="text-sm text-destructive" role="alert">
                  {pendingAdminsErrorMessage}
                </p>
              ) : pendingAdmins.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  There are no pending administrator accounts.
                </p>
              ) : (
                <div className="grid gap-3">
                  {pendingAdmins.map((member) => (
                    <div
                      key={member.id}
                      className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="font-medium">{member.full_name}</p>
                        <p className="break-all text-sm text-muted-foreground">
                          {member.email} · Student ID: {member.student_id}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Requested{" "}
                          {new Date(member.created_at).toLocaleString()}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        disabled={Boolean(approvingPendingAdminId)}
                        onClick={() => void approvePendingAdmin(member)}
                      >
                        {approvingPendingAdminId === member.id
                          ? "Approving…"
                          : "Approve administrator"}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {activeSection === "admins" && canManageAdmins && (
          <Card>
            <CardHeader>
              <CardTitle>Administrator accounts</CardTitle>
              <CardDescription>
                Current administrator accounts, excluding the super account.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isAdminsLoading ? (
                <p className="text-sm text-muted-foreground" role="status">
                  Loading administrators…
                </p>
              ) : adminsErrorMessage ? (
                <p className="text-sm text-destructive" role="alert">
                  {adminsErrorMessage}
                </p>
              ) : admins.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  There are no administrator accounts.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Name</th>
                        <th className="px-3 py-2 font-medium">Email</th>
                        <th className="px-3 py-2 font-medium">Student ID</th>
                        <th className="px-3 py-2 font-medium">Added</th>
                        <th className="px-3 py-2 font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {admins.map((admin) => (
                        <tr key={admin.id} className="border-b last:border-0">
                          <td className="px-3 py-3 font-medium">
                            {admin.full_name}
                          </td>
                          <td className="break-all px-3 py-3 text-muted-foreground">
                            {admin.email}
                          </td>
                          <td className="px-3 py-3 text-muted-foreground">
                            {admin.student_id}
                          </td>
                          <td className="px-3 py-3 text-muted-foreground">
                            {new Date(admin.created_at).toLocaleDateString()}
                          </td>
                          <td className="px-3 py-3">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={Boolean(promotingId)}
                              onClick={() => void demoteAdmin(admin)}
                            >
                              {promotingId === admin.id
                                ? "Demoting…"
                                : "Demote to member"}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {activeSection === "feedback" && (
          <Card>
          <CardHeader>
            <CardTitle>Feedback messages</CardTitle>
            <CardDescription>
              Messages submitted through the Contact Us page.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isFeedbacksLoading ? (
              <p className="text-sm text-muted-foreground" role="status">
                Loading feedback…
              </p>
            ) : feedbacksErrorMessage ? (
              <p className="text-sm text-destructive" role="alert">
                {feedbacksErrorMessage}
              </p>
            ) : feedbacks.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                There are no feedback messages.
              </p>
            ) : (
              <div className="grid gap-4">
                {feedbacks.map((feedback) => (
                  <article
                    key={feedback.id}
                    className="rounded-xl border border-border p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">{feedback.subject}</h3>
                        <p className="text-sm text-muted-foreground">
                          {feedback.name} ·{" "}
                          <a
                            className="break-all text-primary underline underline-offset-4"
                            href={`mailto:${feedback.email}`}
                          >
                            {feedback.email}
                          </a>
                        </p>
                      </div>
                      <time
                        className="text-xs text-muted-foreground"
                        dateTime={feedback.created_at}
                      >
                        {new Date(feedback.created_at).toLocaleString()}
                      </time>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6">
                      {feedback.message}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </CardContent>
          </Card>
        )}

        {activeSection === "pending" && (isLoading ? (
          <p className="text-sm text-muted-foreground" role="status">
            Loading pending applications…
          </p>
        ) : applications.length === 0 ? (
          errorMessage ? null : (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                There are no pending membership applications.
              </CardContent>
            </Card>
          )
        ) : (
          applications.map((application) => (
            <Card key={application.submission_id}>
              <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>{application.full_name}</CardTitle>
                    <Badge variant="outline">Pending</Badge>
                  </div>
                  <CardDescription>
                    {application.preferred_name &&
                      `Preferred name: ${application.preferred_name} · `}
                    Student ID: {application.student_id}
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  disabled={Boolean(approvingId)}
                  onClick={() => void approveApplication(application)}
                >
                  <Check aria-hidden="true" />
                  {approvingId === application.submission_id
                    ? "Accepting…"
                    : "Accept as member"}
                </Button>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1 text-sm">
                  <p className="font-medium">Contact</p>
                  <p className="break-all text-muted-foreground">
                    {application.personal_email}
                  </p>
                  {application.school_email && (
                    <p className="break-all text-muted-foreground">
                      {application.school_email}
                    </p>
                  )}
                  <p className="text-muted-foreground">
                    {application.mobile_number}
                  </p>
                </div>
                <div className="space-y-1 text-sm">
                  <p className="font-medium">Student information</p>
                  <p className="text-muted-foreground">
                    {application.program} · {application.year_level}
                  </p>
                  <p className="text-muted-foreground">
                    Section {application.section} · Graduating{" "}
                    {application.graduation_year}
                  </p>
                  <p className="text-muted-foreground">
                    Skill level: {application.skill_level}
                  </p>
                </div>
                <div className="space-y-1 text-sm">
                  <p className="font-medium">Interests and tools</p>
                  <p className="text-muted-foreground">
                    Interests: {application.interest_areas.join(", ")}
                  </p>
                  <p className="text-muted-foreground">
                    Microsoft tools: {application.microsoft_tools.join(", ")}
                  </p>
                  <p className="text-muted-foreground">
                    Activities: {application.activities.join(", ")}
                  </p>
                </div>
                <div className="space-y-1 text-sm">
                  <p className="font-medium">Membership preferences</p>
                  <p className="text-muted-foreground">
                    Committees: {application.committees.join(", ")}
                  </p>
                  <p className="text-muted-foreground">
                    Availability: {application.availability.join(", ")}
                  </p>
                </div>
                {(application.github_username ||
                  application.portfolio_link ||
                  application.previous_community) && (
                  <div className="space-y-1 text-sm sm:col-span-2">
                    <p className="font-medium">Experience and links</p>
                    {application.github_username && (
                      <p className="text-muted-foreground">
                        GitHub: {application.github_username}
                      </p>
                    )}
                    {application.portfolio_link && (
                      <p className="break-all text-muted-foreground">
                        Portfolio: {application.portfolio_link}
                      </p>
                    )}
                    {application.previous_community && (
                      <p className="whitespace-pre-wrap text-muted-foreground">
                        Previous community: {application.previous_community}
                      </p>
                    )}
                  </div>
                )}
                <div className="space-y-1 text-sm sm:col-span-2">
                  <p className="font-medium">Why they want to join</p>
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {application.motivation}
                  </p>
                </div>
                <div className="space-y-1 text-sm sm:col-span-2">
                  <p className="font-medium">Learning goals</p>
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {application.learning_goals}
                  </p>
                </div>
                <div className="space-y-1 text-sm sm:col-span-2">
                  <p className="font-medium">Planned contribution</p>
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {application.contribution}
                  </p>
                </div>
                <div className="space-y-3 text-sm sm:col-span-2">
                  <div>
                    <p className="font-medium">Application documents</p>
                    <p className="text-muted-foreground">
                      Secure links expire after 10 minutes.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {applicationFiles.map((file) => {
                      const requestKey = `${application.submission_id}:${file.key}`
                      const signedUrl = documentUrls[requestKey]
                      return (
                        <div
                          key={file.key}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={Boolean(openingFileKey)}
                            onClick={() =>
                              void prepareApplicationFile(application, file)
                            }
                          >
                            {openingFileKey === requestKey
                              ? "Preparing link…"
                              : `Prepare ${file.label} link`}
                          </Button>
                          {signedUrl && (
                            <a
                              className="text-primary underline underline-offset-4"
                              href={signedUrl}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              Open {file.label}
                            </a>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        ))}
      </section>
    </PageShell>
  )
}

export default AdminUsersPage
