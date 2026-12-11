import {
  BadgeCheck,
  IdCard,
  LogOut,
  Mail,
  ShieldCheck,
  UserRound,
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
import { PageShell } from "@/pages/PageShell"

type ProfilePageProps = {
  member: {
    full_name: string
    email: string
    student_id: string
    role: "admin" | "member"
  }
  isSigningOut: boolean
  onSignOut: () => void
  onOpenUserManagement: () => void
}

function ProfilePage({
  member,
  isSigningOut,
  onSignOut,
  onOpenUserManagement,
}: ProfilePageProps) {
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
      description="Your signed-in profile is connected to your Microsoft Student Community membership record."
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
                  {member.role === "admin" ? "Admin" : "Member"}
                </Badge>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {member.role === "admin"
                  ? "Your administrator account can review membership applications."
                  : "Your account details are managed securely by Supabase Auth."}
              </p>
            </div>
            {member.role === "admin" && (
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
      </div>
    </PageShell>
  )
}

export default ProfilePage
