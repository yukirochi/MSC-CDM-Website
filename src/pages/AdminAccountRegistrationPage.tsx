import { useState, type FormEvent } from "react"
import { ArrowRight, ShieldPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageShell } from "@/pages/PageShell"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

async function readApiResponse(
  response: Response,
  failureMessage: string
): Promise<Record<string, unknown>> {
  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error(`${failureMessage} (HTTP ${response.status}).`)
  }

  if (!response.ok || !isRecord(result)) {
    const message =
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : `${failureMessage} (HTTP ${response.status}).`
    throw new Error(message)
  }
  return result
}

function AdminAccountRegistrationPage() {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState("")
  const [successMessage, setSuccessMessage] = useState("")

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSubmitting(true)
    setErrorMessage("")
    setSuccessMessage("")
    const form = event.currentTarget
    const formData = new FormData(form)
    const password = formData.get("password")?.toString() ?? ""
    const confirmation = formData.get("confirmation")?.toString() ?? ""

    if (password !== confirmation) {
      setErrorMessage("Passwords do not match.")
      setIsSubmitting(false)
      return
    }

    try {
      const permitResponse = await fetch("/api/registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create-permit" }),
      })
      const permitResult = await readApiResponse(
        permitResponse,
        "Could not start the administrator request"
      )
      if (typeof permitResult.permit !== "string") {
        throw new Error("The registration service did not return a valid permit.")
      }

      const response = await fetch("/api/member-registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create-admin-account",
          fullName: formData.get("fullName"),
          studentId: formData.get("studentId"),
          email: formData.get("email"),
          password,
          privacyConsent: formData.get("privacyConsent") === "on",
          permit: permitResult.permit,
        }),
      })
      const result = await readApiResponse(
        response,
        "The administrator request could not be submitted"
      )
      if (result.pendingAdmin !== true) {
        throw new Error("The administrator request was not accepted.")
      }

      form.reset()
      setSuccessMessage(
        "Your request was submitted. Complete any email verification requested by Supabase. Administrator access remains disabled until the super account approves your request."
      )
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "The administrator account could not be created."
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <PageShell
      eyebrow="Administrator request"
      title="Request administrator account"
      description="Submit your details for super-account review."
      icon={ShieldPlus}
      bannerTheme="brand-light"
    >
      <Card className="mx-auto w-full max-w-xl gap-0 py-0 shadow-lg">
        <CardHeader className="px-6 pb-5 pt-7 sm:px-8 sm:pt-8">
          <CardTitle className="text-2xl">Request details</CardTitle>
          <CardDescription>
            Submitting this form does not grant access. Your request must be
            approved by the super account.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 pb-7 sm:px-8 sm:pb-8">
        <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-2">
                <Label htmlFor="admin-full-name">Full name</Label>
                <Input
                  id="admin-full-name"
                  name="fullName"
                  autoComplete="name"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="admin-student-id">Student ID</Label>
                <Input
                  id="admin-student-id"
                  name="studentId"
                  placeholder="00-00000"
                  pattern="[0-9]{2}-[0-9]{5}"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="admin-email">Email address</Label>
                <Input
                  id="admin-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="admin-password">Password</Label>
                <Input
                  id="admin-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="admin-confirmation">Confirm password</Label>
                <Input
                  id="admin-confirmation"
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </div>
              <div className="space-y-3 rounded-lg border border-amber-300/70 bg-amber-50/70 p-4 text-sm leading-6 text-amber-950">
                <p>
                  Read the{" "}
                  <a
                    href="/data-privacy-consent-notice.pdf"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium underline underline-offset-4"
                  >
                    Data Privacy Consent Notice
                  </a>{" "}
                  before submitting your personal information.
                </p>
                <label
                  htmlFor="admin-privacy-consent"
                  className="flex cursor-pointer items-start gap-3"
                >
                  <input
                    id="admin-privacy-consent"
                    type="checkbox"
                    name="privacyConsent"
                    required
                    className="mt-1 size-4 shrink-0 accent-primary"
                  />
                  <span>
                    I have read and agree to the Data Privacy Consent Notice
                    and consent to the collection and processing of my
                    information for this administrator request.
                  </span>
                </label>
              </div>
              {successMessage && (
                <p
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
                  role="status"
                >
                  {successMessage}
                </p>
              )}
              {errorMessage && (
                <p
                  className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                  role="alert"
                >
                  {errorMessage}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "Submitting…" : "Submit administrator request"}
                {!isSubmitting && <ArrowRight aria-hidden="true" />}
              </Button>
          </form>
        </CardContent>
      </Card>
    </PageShell>
  )
}

export default AdminAccountRegistrationPage
