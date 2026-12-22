import { useEffect, useState, type FormEvent } from "react"
import { ArrowRight, Sparkles } from "lucide-react"
import { Badge } from "@/components/ui/badge"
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
import ProfilePage from "@/pages/ProfilePage"

type MemberProfile = {
  full_name: string
  email: string
  student_id: string
  role: "admin" | "super_account" | "member"
}

async function loadAuthenticatedMember(userId: string): Promise<MemberProfile> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase
    .schema("users")
    .from("members")
    .select("full_name, email, student_id, role")
    .eq("id", userId)
    .maybeSingle()

  if (error) {
    throw new Error(`Could not load your member profile: ${error.message}`)
  }
  if (data?.role === "pending_admin") {
    throw new Error(
      "Your administrator account is awaiting super-account approval."
    )
  }
  if (
    !data ||
    typeof data.full_name !== "string" ||
    typeof data.email !== "string" ||
    typeof data.student_id !== "string" ||
    (data.role !== "admin" &&
      data.role !== "super_account" &&
      data.role !== "member")
  ) {
    throw new Error("No complete member profile is linked to this account.")
  }

  return {
    full_name: data.full_name,
    email: data.email,
    student_id: data.student_id,
    role: data.role,
  }
}

async function loadMemberOrSignOut(userId: string): Promise<MemberProfile> {
  try {
    return await loadAuthenticatedMember(userId)
  } catch (error) {
    const { error: signOutError } = await getSupabaseClient().auth.signOut()
    if (signOutError) {
      throw new Error(
        `${error instanceof Error ? error.message : "Could not load your member profile."} The incomplete session could not be cleared.`
      )
    }
    throw error
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Login could not be completed."
}

function getInitials(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function AuthPage({
  onOpenUserManagement,
  onForgotPassword,
}: {
  onOpenUserManagement: () => void
  onForgotPassword: () => void
}) {
  const [member, setMember] = useState<MemberProfile | null>(null)
  const [message, setMessage] = useState("")
  const [isCheckingSession, setIsCheckingSession] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    let active = true

    async function restoreSession() {
      try {
        const { data, error } = await getSupabaseClient().auth.getSession()
        if (error) throw error
        if (data.session) {
          const profile = await loadMemberOrSignOut(data.session.user.id)
          if (active) setMember(profile)
        }
      } catch (error) {
        if (active) setMessage(getErrorMessage(error))
      } finally {
        if (active) setIsCheckingSession(false)
      }
    }

    void restoreSession()
    return () => {
      active = false
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage("")
    setIsSubmitting(true)

    const formData = new FormData(event.currentTarget)
    const email = formData.get("email")?.toString().trim().toLowerCase() ?? ""
    const password = formData.get("password")?.toString() ?? ""

    try {
      const { data, error } = await getSupabaseClient().auth.signInWithPassword({
        email,
        password,
      })
      if (error) throw error
      if (!data.user) throw new Error("Supabase did not return an account.")

      const profile = await loadMemberOrSignOut(data.user.id)
      setMember(profile)
      setMessage("")
    } catch (error) {
      setMessage(getErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleSignOut() {
    setMessage("")
    setIsSubmitting(true)
    try {
      const { error } = await getSupabaseClient().auth.signOut()
      if (error) throw error
      setMember(null)
      setMessage("You have been signed out.")
    } catch (error) {
      setMessage(getErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (member && !isCheckingSession) {
    return (
      <ProfilePage
        member={member}
        isSigningOut={isSubmitting}
        onSignOut={handleSignOut}
        onOpenUserManagement={onOpenUserManagement}
      />
    )
  }

  return (
    <main className="mx-auto grid w-full max-w-6xl gap-8 px-4 pb-16 pt-8 sm:px-6 lg:grid-cols-[1fr_0.9fr] lg:items-center lg:gap-16 lg:px-8 lg:py-16">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-sky-100 via-white to-orange-100 px-6 py-10 text-slate-900 ring-1 ring-slate-200 sm:px-10 sm:py-12">
        <div
          aria-hidden="true"
          className="absolute -right-20 -top-24 size-72 rounded-full bg-orange-400/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-28 -left-20 size-64 rounded-full bg-sky-400/25 blur-3xl"
        />
        <div className="relative">
          <Badge className="border-slate-900/10 bg-white/70 text-blue-900 hover:bg-white/70">
            Microsoft Student Community · CDM
          </Badge>
          <h1 className="mt-6 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl">
            Your campus community starts here.
          </h1>
          <p className="mt-4 max-w-lg leading-7 text-slate-700">
            Sign in to stay connected with student projects, events, and the
            MSC community.
          </p>

          <Card className="mt-10 max-w-md gap-4 border-slate-200/70 bg-white/65 py-5 text-slate-900 shadow-none">
            <CardHeader className="grid-cols-[auto_1fr] items-center gap-3 px-5">
              <div className="flex size-10 items-center justify-center rounded-full bg-blue-400/20 text-blue-800">
                <Sparkles aria-hidden="true" className="size-5" />
              </div>
              <div>
                <CardTitle className="text-sm">Member access</CardTitle>
                <CardDescription className="mt-1 text-slate-600">
                  Your profile is loaded from the members record after login.
                </CardDescription>
              </div>
            </CardHeader>
            {member && (
              <CardContent className="px-5">
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white/70 p-3">
                  <div className="flex size-10 items-center justify-center rounded-full bg-blue-100 font-semibold text-blue-950">
                    {getInitials(member.full_name)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {member.full_name}
                    </p>
                    <p className="text-xs text-slate-600">
                      Student ID: {member.student_id}
                    </p>
                  </div>
                  <Badge className="ml-auto border-slate-200 bg-white/80 text-slate-700 hover:bg-white/80">
                    Member
                  </Badge>
                </div>
              </CardContent>
            )}
          </Card>
        </div>
      </section>

      <Card className="mx-auto w-full max-w-md gap-0 py-0 shadow-lg shadow-slate-200/50">
        <CardHeader className="gap-2 px-6 pb-5 pt-7 sm:px-8 sm:pt-8">
          <CardTitle className="pt-2 text-2xl">
            {member ? "You’re signed in" : "Welcome back"}
          </CardTitle>
          <CardDescription>
            {member
              ? "Your account is connected to its Supabase member profile."
              : "Enter your registered email and password to sign in."}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 pb-7 sm:px-8 sm:pb-8">
          {isCheckingSession ? (
            <p className="text-sm text-muted-foreground" role="status">
              Checking your session…
            </p>
          ) : member ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm">
                <p className="font-medium">{member.full_name}</p>
                <p className="mt-1 text-muted-foreground">{member.email}</p>
                <p className="text-muted-foreground">
                  Student ID: {member.student_id}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={isSubmitting}
                onClick={handleSignOut}
              >
                {isSubmitting ? "Signing out…" : "Sign out"}
              </Button>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-2">
                <Label htmlFor="auth-email">Email address</Label>
                <Input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="auth-password">Password</Label>
                <Input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Your password"
                  required
                />
              </div>
              {message && (
                <p
                  className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm leading-5 text-destructive"
                  role="alert"
                  aria-live="polite"
                >
                  {message}
                </p>
              )}
              <Button
                type="submit"
                className="w-full"
                disabled={isSubmitting}
              >
                {isSubmitting ? "Signing in…" : "Log in"}
                {!isSubmitting && <ArrowRight aria-hidden="true" />}
              </Button>
              <Button
                type="button"
                variant="link"
                className="h-auto w-full p-0 text-sm"
                onClick={onForgotPassword}
              >
                Forgot password?
              </Button>
            </form>
          )}
          {!isCheckingSession && member && message && (
            <p
              className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm leading-5 text-blue-900"
              role="status"
              aria-live="polite"
            >
              {message}
            </p>
          )}
        </CardContent>
      </Card>
    </main>
  )
}

export default AuthPage
