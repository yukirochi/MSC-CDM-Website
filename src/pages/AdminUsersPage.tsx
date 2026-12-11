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

async function sendAdminRequest(
  action:
    | "list-applications"
    | "approve-application"
    | "create-application-file-url",
  submissionId?: string,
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
    body: JSON.stringify({ action, submissionId, fileKey }),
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

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Could not complete the user management request."
}

function AdminUsersPage() {
  const [applications, setApplications] = useState<RegistrationApplication[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [approvingId, setApprovingId] = useState("")
  const [openingFileKey, setOpeningFileKey] = useState("")
  const [documentUrls, setDocumentUrls] = useState<Record<string, string>>({})
  const [errorMessage, setErrorMessage] = useState("")
  const [statusMessage, setStatusMessage] = useState("")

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
      setStatusMessage(`${application.full_name} was accepted as a member.`)
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setApprovingId("")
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

        {isLoading ? (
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
        )}
      </section>
    </PageShell>
  )
}

export default AdminUsersPage
