import CommunityProjectsPage from "@/pages/Projects/CommunityProjectsPage"

function ProjectsPage({
  isAuthenticated,
  onLoginClick,
}: {
  isAuthenticated: boolean
  onLoginClick: () => void
}) {
  return (
    <CommunityProjectsPage
      isAuthenticated={isAuthenticated}
      onLoginClick={onLoginClick}
    />
  )
}

export default ProjectsPage
