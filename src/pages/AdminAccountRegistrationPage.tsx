import { useEffect, useState, type FormEvent } from "react"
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
import { getSupabaseClient } from "@/lib/supabase"
import { PageShell } from "@/pages/PageShell"

function AdminAccountRegistrationPage() {
  const [isAdmin, setIsAdmin] = useState(false)
  const [isCheckingAccess, setIsCheckingAccess] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState("")
  const [successMessage, setSuccessMessage] = useState("")

  useEffect(() => {
    let active = true
    async function checkAccess() {
      try {
        const supabase = getSupabaseClient()
        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!sessionData.session) return

        const { data, error } = await supabase
          .schema("users")
          .from("members")
          .select("role")
          .eq("id", sessionData.session.user.id)
          .maybeSingle()
        if (error) throw error
        if (active) {
          setIsAdmin(data?.role === "admin" || data?.role === "super_account")
        }
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Could not verify administrator access."
          )
        }
      } finally {
        if (active) setIsCheckingAccess(false)
      }
    }
    void checkAccess()
    return () => {
      active = false
    }
  }, [])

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
      const supabase = getSupabaseClient()
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession()
      if (sessionError) throw sessionError
      if (!sessionData.session) {
        throw new Error("Sign in with an administrator account.")
      }

      const response = await fetch("/api/member-registration", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify({
          action: "create-admin-account",
          fullName: formData.get("fullName"),
          studentId: formData.get("studentId"),
          email: formData.get("email"),
          password,
        }),
      })
      const result: unknown = await response.json()
      if (
        !response.ok ||
        typeof result !== "object" ||
        result === null ||
        !("pendingAdmin" in result) ||
        result.pendingAdmin !== true
      ) {
        const message =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "The administrator account could not be created."
        throw new Error(message)
      }

      form.reset()
      setSuccessMessage(
        "The administrator account is pending super-account approval."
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
      eyebrow="Restricted administrator tool"
      title="Create administrator account"
      description="Create a pending administrator profile for super-account approval."
      icon={ShieldPlus}
      bannerTheme="brand-light"
    >
      <Card className="mx-auto w-full max-w-xl gap-0 py-0 shadow-lg">
        <CardHeader className="px-6 pb-5 pt-7 sm:px-8 sm:pt-8">
          <CardTitle className="text-2xl">Administrator details</CardTitle>
          <CardDescription>
            The account will not have administrator access until it is approved.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 pb-7 sm:px-8 sm:pb-8">
          {isCheckingAccess ? (
            <p className="text-sm text-muted-foreground" role="status">
              Checking administrator access…
            </p>
          ) : !isAdmin ? (
            <p
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              role="alert"
            >
              Administrator access is required.
            </p>
          ) : (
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
                {isSubmitting ? "Creating…" : "Create pending administrator"}
                {!isSubmitting && <ArrowRight aria-hidden="true" />}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </PageShell>
  )
}

export default AdminAccountRegistrationPage
