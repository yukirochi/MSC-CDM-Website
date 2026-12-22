import { useEffect, useState, type FormEvent } from "react"
import { ArrowLeft, KeyRound } from "lucide-react"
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

function ResetPasswordPage({ onBackToLogin }: { onBackToLogin: () => void }) {
  const [isReady, setIsReady] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [message, setMessage] = useState("")
  const [errorMessage, setErrorMessage] = useState("")

  useEffect(() => {
    let active = true
    async function checkRecoverySession() {
      try {
        const { data, error } = await getSupabaseClient().auth.getSession()
        if (error) throw error
        if (active) {
          if (data.session) setIsReady(true)
          else {
            setErrorMessage(
              "This password reset link is invalid or has expired."
            )
          }
        }
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "The password reset link is invalid or expired."
          )
        }
      }
    }
    void checkRecoverySession()
    return () => {
      active = false
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSubmitting(true)
    setMessage("")
    setErrorMessage("")
    const formData = new FormData(event.currentTarget)
    const password = formData.get("password")?.toString() ?? ""
    const confirmation = formData.get("confirmation")?.toString() ?? ""

    if (password !== confirmation) {
      setErrorMessage("Passwords do not match.")
      setIsSubmitting(false)
      return
    }
    if (password.length < 8) {
      setErrorMessage("Your password must be at least 8 characters.")
      setIsSubmitting(false)
      return
    }

    try {
      const { error } = await getSupabaseClient().auth.updateUser({ password })
      if (error) throw error
      setMessage("Your password has been updated. You can now log in.")
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Could not update your password."
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <PageShell
      eyebrow="Account access"
      title="Choose a new password"
      description="Use the secure link from your email to update your password."
      icon={KeyRound}
      bannerTheme="brand-light"
    >
      <Card className="mx-auto w-full max-w-md gap-0 py-0 shadow-lg">
        <CardHeader className="px-6 pb-5 pt-7 sm:px-8 sm:pt-8">
          <CardTitle className="text-2xl">Set new password</CardTitle>
          <CardDescription>
            Choose a strong password with at least 8 characters.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 pb-7 sm:px-8 sm:pb-8">
          {!isReady && !errorMessage ? (
            <p className="text-sm text-muted-foreground" role="status">
              Checking your reset link…
            </p>
          ) : errorMessage && !isReady ? (
            <p
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              role="alert"
            >
              {errorMessage}
            </p>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-2">
                <Label htmlFor="reset-password">New password</Label>
                <Input
                  id="reset-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reset-confirmation">Confirm password</Label>
                <Input
                  id="reset-confirmation"
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </div>
              {message && (
                <p
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
                  role="status"
                >
                  {message}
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
                {isSubmitting ? "Updating…" : "Update password"}
              </Button>
            </form>
          )}
          <Button
            type="button"
            variant="ghost"
            className="mt-4 w-full"
            onClick={onBackToLogin}
          >
            <ArrowLeft aria-hidden="true" />
            Back to login
          </Button>
        </CardContent>
      </Card>
    </PageShell>
  )
}

export default ResetPasswordPage
