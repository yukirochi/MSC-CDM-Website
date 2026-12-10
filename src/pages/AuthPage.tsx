import { useState, type FormEvent } from "react"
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

function AuthPage() {
  const [message, setMessage] = useState("")

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage("Login is a design preview. Authentication is not connected yet.")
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
                <CardTitle className="text-sm">A home for makers</CardTitle>
                <CardDescription className="mt-1 text-slate-600">
                  Discover what students are building together.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="px-5">
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white/70 p-3">
                <div className="flex size-10 items-center justify-center rounded-full bg-blue-100 font-semibold text-blue-950">
                  AM
                </div>
                <div>
                  <p className="text-sm font-medium">Alex Morgan</p>
                  <p className="text-xs text-slate-600">
                    Sample member profile
                  </p>
                </div>
                <Badge className="ml-auto border-slate-200 bg-white/80 text-slate-700 hover:bg-white/80">
                  Preview
                </Badge>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      <Card className="mx-auto w-full max-w-md gap-0 py-0 shadow-lg shadow-slate-200/50">
        <CardHeader className="gap-2 px-6 pb-5 pt-7 sm:px-8 sm:pt-8">
          <CardTitle className="pt-2 text-2xl">Welcome back</CardTitle>
          <CardDescription>
            Enter your details to sign in to your account.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 pb-7 sm:px-8 sm:pb-8">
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
              <div className="flex items-center justify-between">
                <Label htmlFor="auth-password">Password</Label>
                <span className="text-xs text-muted-foreground">
                  Forgot password?
                </span>
              </div>
              <Input
                id="auth-password"
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="At least 8 characters"
                minLength={8}
                required
              />
            </div>
            {message && (
              <p
                className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm leading-5 text-blue-900"
                role="status"
                aria-live="polite"
              >
                {message}
              </p>
            )}
            <Button type="submit" className="w-full">
              Log in
              <ArrowRight aria-hidden="true" />
            </Button>
          </form>

          <p className="mt-5 text-center text-xs leading-5 text-muted-foreground">
            Design preview only — authentication is not connected yet.
          </p>
        </CardContent>
      </Card>
    </main>
  )
}

export default AuthPage
