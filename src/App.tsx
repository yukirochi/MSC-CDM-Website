import { Fragment, useEffect, useState } from "react"
import {
  ChevronDown,
  Menu as MenuIcon,
  X as CloseIcon,
} from "lucide-react"
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarTrigger,
} from "@/components/ui/menubar"
import { Button } from "@/components/ui/button"
import logo from "@/assets/logo/a373d43f-61d3-4ecb-b6ae-4bef2e3d252f-removebg-preview.png"
import { getSupabaseClient } from "@/lib/supabase"
import HomePage from "@/pages/Home"
import PagesRouter from "@/pages"

const navigationGroups = [
  {
    label: "Registration",
    items: ["Join the Community", "Membership Guidelines"],
  },
  { label: "Events", items: ["Upcoming Events", "Event Calendar"] },
  { label: "Projects", items: ["Community Projects"] },
  {
    label: "More",
    items: [
      "About the Community",
      "Our Team",
      "Frequently Asked Questions",
      "Contact Us",
    ],
  },
]
type NavigationPage = (typeof navigationGroups)[number]["items"][number]
type AppPage =
  | "Home"
  | "Login"
  | "Forgot Password"
  | "Reset Password"
  | "Profile"
  | "Admin User Management"
  | "Hidden Admin Account Registration"
  | "Latest News"
  | "Announcements"
  | NavigationPage

const pageRoutes: Array<[AppPage, string]> = [
  ["Home", "/"],
  ["Login", "/login"],
  ["Forgot Password", "/forgot-password"],
  ["Reset Password", "/reset-password"],
  ["Profile", "/profile"],
  ["Admin User Management", "/admin/users"],
  [
    "Hidden Admin Account Registration",
    "/internal/admin-registration-7d29fb62c8c1",
  ],
  ["Join the Community", "/registration/join-the-community"],
  ["Membership Guidelines", "/registration/membership-guidelines"],
  ["Upcoming Events", "/events/upcoming-events"],
  ["Event Calendar", "/events/event-calendar"],
  ["Community Projects", "/projects/community-projects"],
  ["About the Community", "/more/about-the-community"],
  ["Our Team", "/more/our-team"],
  ["Frequently Asked Questions", "/more/frequently-asked-questions"],
  ["Contact Us", "/more/contact-us"],
  ["Latest News", "/news/latest-news"],
  ["Announcements", "/news/announcements"],
]

function getPageFromPath(pathname: string): AppPage {
  const normalizedPath = pathname.replace(/\/+$/, "").toLowerCase() || "/"
  return (
    pageRoutes.find(([, route]) => route === normalizedPath)?.[0] ??
    (normalizedPath === "/projects/upload-project" ? "Community Projects" : "Home")
  )
}

export function MenubarDemo({
  onNavigate,
  isAuthenticated,
  isHomePage,
}: {
  onNavigate: (page: AppPage) => void
  isAuthenticated: boolean
  isHomePage: boolean
}) {
  return (
    <Menubar className="w-auto max-w-full lg:mr-16">
      {!isHomePage && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onNavigate("Home")}
        >
          Announcements
        </Button>
      )}
      {navigationGroups
        .filter((group) => !isAuthenticated || group.label !== "Registration")
        .map((group) => (
        <Fragment key={group.label}>
          {group.label === "More" && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onNavigate(isAuthenticated ? "Profile" : "Login")}
            >
              {isAuthenticated ? "Profile" : "Login"}
            </Button>
          )}
          <MenubarMenu>
            <MenubarTrigger>{group.label}</MenubarTrigger>
            <MenubarContent>
              {group.items.map((item) => (
                <MenubarItem key={item} onSelect={() => onNavigate(item)}>
                  {item}
                </MenubarItem>
              ))}
            </MenubarContent>
          </MenubarMenu>
        </Fragment>
      ))}
    </Menubar>
  )
}

function App() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null)
  const [page, setPage] = useState<AppPage>(() =>
    getPageFromPath(window.location.pathname)
  )
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [authUserId, setAuthUserId] = useState("")
  const [isAdmin, setIsAdmin] = useState(false)

  function navigateToPage(nextPage: AppPage) {
    const route = pageRoutes.find(([pageName]) => pageName === nextPage)?.[1]
    if (route && window.location.pathname !== route) {
      window.history.pushState(null, "", route)
    }
    setPage(nextPage)
  }

  useEffect(() => {
    function handlePopState() {
      setPage(getPageFromPath(window.location.pathname))
    }

    window.addEventListener("popstate", handlePopState)
    return () => window.removeEventListener("popstate", handlePopState)
  }, [])

  useEffect(() => {
    if (
      !import.meta.env.VITE_SUPABASE_URL ||
      !import.meta.env.VITE_SUPABASE_ANON_KEY
    ) {
      return
    }

    let active = true
    let supabase: ReturnType<typeof getSupabaseClient>
    try {
      supabase = getSupabaseClient()
    } catch (error) {
      console.error(
        "Could not initialize the navigation session.",
        error instanceof Error ? error.message : "Unknown error"
      )
      return
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsAuthenticated(Boolean(session))
      setAuthUserId(session?.user.id ?? "")
    })

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (error) throw error
        if (active) {
          setIsAuthenticated(Boolean(data.session))
          setAuthUserId(data.session?.user.id ?? "")
        }
      })
      .catch((error: unknown) => {
        if (active) {
          console.error(
            "Could not restore the navigation session.",
            error instanceof Error ? error.message : "Unknown error"
          )
        }
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    setIsAdmin(false)
    if (!authUserId) return

    let active = true
    async function restoreAdminRole() {
      try {
        const { data, error } = await getSupabaseClient()
          .schema("users")
          .from("members")
          .select("role")
          .eq("id", authUserId)
          .maybeSingle()
        if (error) throw error
        if (active) {
          setIsAdmin(
            data?.role === "admin" || data?.role === "super_account"
          )
        }
      } catch (error) {
        if (active) {
          console.error(
            "Could not restore the administrator role.",
            error instanceof Error ? error.message : "Unknown error"
          )
        }
      }
    }

    void restoreAdminRole()
    return () => {
      active = false
    }
  }, [authUserId])

  return (
    <div className="min-h-screen bg-white p-4 sm:p-6">
      <header className="flex w-full items-center justify-between gap-2 lg:pl-16">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <a
            href="/"
            aria-label="Home"
            className="shrink-0"
            onClick={(event) => {
              event.preventDefault()
              navigateToPage("Home")
            }}
          >
            <img
              src={logo}
              alt="Home"
              className="size-12 object-contain sm:size-14 lg:size-16"
            />
          </a>
          <div className="min-w-0 font-poppins">
            <span className="block text-xs font-semibold leading-tight sm:text-sm lg:text-base lg:whitespace-nowrap">
              Microsoft Student Community
            </span>
            <span className="block text-[0.65rem] leading-tight sm:text-xs lg:text-sm">
              CDM
            </span>
          </div>
        </div>
        <div className="relative lg:hidden">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-controls="mobile-navigation"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? (
              <CloseIcon aria-hidden="true" size={20} />
            ) : (
              <MenuIcon aria-hidden="true" size={20} />
            )}
          </Button>
          {menuOpen && (
            <nav
              id="mobile-navigation"
              aria-label="Mobile navigation"
              className="absolute right-0 top-full z-50 mt-2 flex w-[min(18rem,calc(100vw-3rem))] flex-col rounded-xl border border-border bg-background p-2 text-foreground shadow-lg"
            >
              <Button
                type="button"
                variant="ghost"
                className="h-auto w-full justify-start rounded-lg px-3 py-3 text-left"
                onClick={() => {
                  navigateToPage("Home")
                  setMenuOpen(false)
                }}
              >
                Home
              </Button>
              {page !== "Home" && (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto w-full justify-start rounded-lg px-3 py-3 text-left"
                  onClick={() => {
                    navigateToPage("Home")
                    setMenuOpen(false)
                  }}
                >
                  Announcements
                </Button>
              )}
              {navigationGroups
                .filter(
                  ({ label }) => !isAuthenticated || label !== "Registration"
                )
                .map(({ label, items }) => {
                const isExpanded = expandedGroup === label
                const submenuId = `mobile-navigation-${label.toLowerCase()}`

                return (
                  <div key={label}>
                    {label === "More" && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-auto w-full justify-start rounded-lg px-3 py-3 text-left"
                        onClick={() => {
                          navigateToPage(isAuthenticated ? "Profile" : "Login")
                          setMenuOpen(false)
                        }}
                      >
                        {isAuthenticated ? "Profile" : "Login"}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      aria-expanded={isExpanded}
                      aria-controls={submenuId}
                      onClick={() =>
                        setExpandedGroup(isExpanded ? null : label)
                      }
                      className="h-auto w-full justify-between rounded-lg px-3 py-3 text-left"
                    >
                      {label}
                      <ChevronDown
                        aria-hidden="true"
                        className={`size-4 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                      />
                    </Button>
                    {isExpanded && (
                      <div
                        id={submenuId}
                        className="ml-3 flex flex-col border-l border-border pl-2"
                      >
                        {items.map((item) => (
                          <Button
                            key={item}
                            type="button"
                            variant="ghost"
                            className="h-auto w-full justify-start rounded-lg px-3 py-2.5 text-left text-muted-foreground"
                            onClick={() => {
                              navigateToPage(item)
                              setMenuOpen(false)
                              setExpandedGroup(null)
                            }}
                          >
                            {item}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </nav>
          )}
        </div>
        <div className="hidden w-full lg:block lg:w-auto">
          <MenubarDemo
            onNavigate={navigateToPage}
            isAuthenticated={isAuthenticated}
            isHomePage={page === "Home"}
          />
        </div>
      </header>
      {page === "Home" ? (
        <HomePage
          onJoinClick={() => navigateToPage("Join the Community")}
          isAdmin={isAdmin}
          isAuthenticated={isAuthenticated}
        />
      ) : (
        <PagesRouter
          page={page}
          isAuthenticated={isAuthenticated}
          onJoinClick={() => navigateToPage("Join the Community")}
          onLoginClick={() => navigateToPage("Login")}
          onForgotPasswordClick={() => navigateToPage("Forgot Password")}
          onOpenUserManagement={() =>
            navigateToPage("Admin User Management")
          }
        />
      )}
    </div>
  )
}

export default App
