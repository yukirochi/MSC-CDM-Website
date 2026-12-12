import JoinCommunityPage from "@/pages/Registration/JoinCommunityPage"
import MembershipGuidelinesPage from "@/pages/Registration/MembershipGuidelinesPage"

function RegistrationPage({
  page,
  isAuthenticated,
  onJoinClick,
}: {
  page: string
  isAuthenticated: boolean
  onJoinClick: () => void
}) {
  if (page === "Join the Community") return <JoinCommunityPage />
  return (
    <MembershipGuidelinesPage
      onJoinClick={onJoinClick}
      isAuthenticated={isAuthenticated}
    />
  )
}

export default RegistrationPage
