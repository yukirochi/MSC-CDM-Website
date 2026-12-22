import { useState, type FormEvent } from "react"
import { ArrowLeft, ArrowRight, KeyRound } from "lucide-react"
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

function ForgotPasswordPage({ onBackToLogin }: { onBackToLogin: () => void }) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [message, setMessage] = useState("")
  const [errorMessage, setErrorMessage] = useState("")

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSubmitting(true)
    setMessage("")
    setErrorMessage("")
    const email =
      new FormData(event.currentTarget).get("email")?.toString().trim() ?? ""

    try {
      const { error } = await getSupabaseClient().auth.resetPasswordForEmail(
        email,
        { redirectTo: `${window.location.origin}/reset-password` }
      )
      if (error) throw error
      setMessage(
        "If an account exists for that email, a password reset link has been sent."
      )
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Could not send the password reset email."
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <PageShell
      eyebrow="Account access"
      title="Forgot your password?"
      description="Enter your registered email to receive a secure reset link."
      icon={KeyRound}
      bannerTheme="brand-light"
    >
      <Card className="mx-auto w-full max-w-md gap-0 py-0 shadow-lg">
        <CardHeader className="px-6 pb-5 pt-7 sm:px-8 sm:pt-8">
          <CardTitle className="text-2xl">Reset your password</CardTitle>
          <CardDescription>
            We will email you a link to choose a new password.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 pb-7 sm:px-8 sm:pb-8">
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <Label htmlFor="forgot-email">Email address</Label>
              <Input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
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
              {isSubmitting ? "Sending…" : "Send reset link"}
              {!isSubmitting && <ArrowRight aria-hidden="true" />}
            </Button>
          </form>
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

export default ForgotPasswordPage
