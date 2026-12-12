import RegistrationPage from "@/pages/Registration"
import NewsPage from "@/pages/News"
import EventsPage from "@/pages/Events"
import ProjectsPage from "@/pages/Projects"
import MorePages from "@/pages/More"
import AuthPage from "@/pages/AuthPage"
import AdminUsersPage from "@/pages/AdminUsersPage"

function PagesRouter({
  page,
  isAuthenticated,
  onJoinClick,
  onLoginClick,
  onOpenUserManagement,
}: {
  page: string
  isAuthenticated: boolean
  onJoinClick: () => void
  onLoginClick: () => void
  onOpenUserManagement: () => void
}) {
  if (page === "Login" || page === "Profile") {
    return <AuthPage onOpenUserManagement={onOpenUserManagement} />
  }
  if (page === "Admin User Management") return <AdminUsersPage />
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
