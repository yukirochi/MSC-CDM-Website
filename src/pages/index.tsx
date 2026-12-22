import RegistrationPage from "@/pages/Registration"
import NewsPage from "@/pages/News"
import EventsPage from "@/pages/Events"
import ProjectsPage from "@/pages/Projects"
import MorePages from "@/pages/More"
import AuthPage from "@/pages/AuthPage"
import AdminUsersPage from "@/pages/AdminUsersPage"
import ForgotPasswordPage from "@/pages/ForgotPasswordPage"
import ResetPasswordPage from "@/pages/ResetPasswordPage"
import AdminAccountRegistrationPage from "@/pages/AdminAccountRegistrationPage"

function PagesRouter({
  page,
  isAuthenticated,
  onJoinClick,
  onLoginClick,
  onForgotPasswordClick,
  onOpenUserManagement,
}: {
  page: string
  isAuthenticated: boolean
  onJoinClick: () => void
  onLoginClick: () => void
  onForgotPasswordClick: () => void
  onOpenUserManagement: () => void
}) {
  if (page === "Login" || page === "Profile") {
    return (
      <AuthPage
        onOpenUserManagement={onOpenUserManagement}
        onForgotPassword={onForgotPasswordClick}
      />
    )
  }
  if (page === "Forgot Password") {
    return <ForgotPasswordPage onBackToLogin={onLoginClick} />
  }
  if (page === "Reset Password") {
    return <ResetPasswordPage onBackToLogin={onLoginClick} />
  }
  if (page === "Admin User Management") return <AdminUsersPage />
  if (page === "Hidden Admin Account Registration") {
    return <AdminAccountRegistrationPage />
  }
  if (page === "Join the Community" || page === "Membership Guidelines") {
    return (
      <RegistrationPage
        page={page}
        isAuthenticated={isAuthenticated}
        onJoinClick={onJoinClick}
      />
    )
  }
  if (page === "Latest News" || page === "Announcements") {
    return <NewsPage page={page} />
  }
  if (page === "Upcoming Events" || page === "Event Calendar") {
    return <EventsPage page={page} />
  }
  if (page === "Community Projects") {
    return (
      <ProjectsPage
        isAuthenticated={isAuthenticated}
        onLoginClick={onLoginClick}
      />
    )
  }
  return <MorePages page={page} />
}

export default PagesRouter
