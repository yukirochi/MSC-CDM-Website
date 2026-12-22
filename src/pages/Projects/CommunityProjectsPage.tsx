import { useEffect, useState, type FormEvent } from "react"
import { FolderKanban, Pencil, Plus, Search, Star, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { getSupabaseClient } from "@/lib/supabase"
import { PageShell } from "@/pages/PageShell"

const PROJECT_THUMBNAIL_BUCKET = "project_thumbnails"

type ProjectRecord = {
  id: string
  member_id: string
  name: string
  description: string | null
  uploader_name: string | null
  project_link: string | null
  thumbnail_url: string | null
  thumbnail_object_id: string | null
  project_date: string
  status: string
  star: number
  is_active: boolean
}

type CommunityProject = {
  id: string
  memberId: string
  title: string
  description: string
  uploaderName: string
  projectLink: string | null
  thumbnailUrl: string | null
  thumbnailObjectId: string | null
  projectDate: string
  status: string
  star: number
  isActive: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isProjectRecord(value: unknown): value is ProjectRecord {
  if (!isRecord(value)) return false
  return (
    typeof value.id === "string" &&
    typeof value.member_id === "string" &&
    typeof value.name === "string" &&
    (typeof value.description === "string" || value.description === null) &&
    (typeof value.uploader_name === "string" ||
      value.uploader_name === null) &&
    (typeof value.project_link === "string" || value.project_link === null) &&
    (typeof value.thumbnail_url === "string" ||
      value.thumbnail_url === null) &&
    (typeof value.thumbnail_object_id === "string" ||
      value.thumbnail_object_id === null) &&
    typeof value.project_date === "string" &&
    typeof value.status === "string" &&
    typeof value.star === "number" &&
    Number.isFinite(value.star) &&
    value.star >= 0 &&
    typeof value.is_active === "boolean"
  )
}

function isProjectStarRecord(
  value: unknown
): value is { project_id: string } {
  return isRecord(value) && typeof value.project_id === "string"
}

function getPublicThumbnailUrl(value: string | null): string | null {
  const thumbnail = value?.trim()
  if (!thumbnail) return null

  try {
    const url = new URL(thumbnail)
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null
  } catch {
    const publicPath = `/storage/v1/object/public/${PROJECT_THUMBNAIL_BUCKET}/`
    const publicPathStart = thumbnail.indexOf(publicPath)
    const bucketPath = `${PROJECT_THUMBNAIL_BUCKET}/`
    const objectPath =
      publicPathStart >= 0
        ? thumbnail.slice(publicPathStart + publicPath.length)
        : thumbnail.startsWith(bucketPath)
          ? thumbnail.slice(bucketPath.length)
          : thumbnail

    return getSupabaseClient()
      .storage.from(PROJECT_THUMBNAIL_BUCKET)
      .getPublicUrl(objectPath.replace(/^\/+/, "")).data.publicUrl
  }
}

function toCommunityProject(project: ProjectRecord): CommunityProject {
  return {
    id: project.id,
    memberId: project.member_id,
    title: project.name,
    description: project.description ?? "",
    uploaderName: project.uploader_name ?? "Community member",
    projectLink: project.project_link,
    thumbnailUrl: getPublicThumbnailUrl(project.thumbnail_url),
    thumbnailObjectId: project.thumbnail_object_id,
    projectDate: project.project_date,
    status: project.status === "Finished" ? "Finished" : "In development",
    star: project.star,
    isActive: project.is_active,
  }
}

function isProjectStatus(value: string): boolean {
  return value === "In development" || value === "Finished"
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (!isRecord(error)) return "Something went wrong."

  const message =
    typeof error.message === "string" ? error.message : "Something went wrong."
  const code = typeof error.code === "string" ? ` [${error.code}]` : ""
  const details =
    typeof error.details === "string" ? ` Details: ${error.details}` : ""
  const hint = typeof error.hint === "string" ? ` Hint: ${error.hint}` : ""
  return `${message}${code}${details}${hint}`
}

function getTodayDate(): string {
  const today = new Date()
  const month = String(today.getMonth() + 1).padStart(2, "0")
  const day = String(today.getDate()).padStart(2, "0")
  return `${today.getFullYear()}-${month}-${day}`
}

function formatProjectDate(projectDate: string): string {
  const date = new Date(`${projectDate}T00:00:00`)
  if (Number.isNaN(date.getTime())) return projectDate
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date)
}

function getSafeProjectLink(value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null
  } catch {
    return null
  }
}

function getThumbnailObjectPath(thumbnailUrl: string | null): string | null {
  if (!thumbnailUrl) return null

  const publicPath = `/storage/v1/object/public/${PROJECT_THUMBNAIL_BUCKET}/`
  const bucketPath = `${PROJECT_THUMBNAIL_BUCKET}/`
  let objectPath = thumbnailUrl
  try {
    const url = new URL(thumbnailUrl)
    const pathStart = url.pathname.indexOf(publicPath)
    if (pathStart === -1) return null
    objectPath = url.pathname.slice(pathStart + publicPath.length)
  } catch {
    if (objectPath.startsWith(bucketPath)) {
      objectPath = objectPath.slice(bucketPath.length)
    }
  }

  try {
    objectPath = decodeURIComponent(objectPath)
  } catch {
    return null
  }
  if (!objectPath || objectPath.split("/").some((part) => part === "." || part === "..")) {
    return null
  }
  return objectPath
}

function CommunityProjectsPage({
  isAuthenticated,
  onLoginClick,
}: {
  isAuthenticated: boolean
  onLoginClick: () => void
}) {
  const [query, setQuery] = useState("")
  const [communityProjects, setCommunityProjects] = useState<CommunityProject[]>([])
  const [isLoadingProjects, setIsLoadingProjects] = useState(true)
  const [projectLoadError, setProjectLoadError] = useState("")
  const [selectedProject, setSelectedProject] =
    useState<CommunityProject | null>(null)
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submissionError, setSubmissionError] = useState("")
  const [submittedProject, setSubmittedProject] = useState("")
  const [editingProject, setEditingProject] = useState<CommunityProject | null>(null)
  const [currentMemberId, setCurrentMemberId] = useState("")
  const [isAdmin, setIsAdmin] = useState(false)
  const [memberProfileError, setMemberProfileError] = useState("")
  const [projectToDelete, setProjectToDelete] =
    useState<CommunityProject | null>(null)
  const [deletingProjectId, setDeletingProjectId] = useState("")
  const [deleteError, setDeleteError] = useState("")
  const [deleteMessage, setDeleteMessage] = useState("")
  const [deleteWarning, setDeleteWarning] = useState("")
  const [starredProjectIds, setStarredProjectIds] = useState<Set<string>>(
    () => new Set()
  )
  const [starringProjectId, setStarringProjectId] = useState("")
  const [starError, setStarError] = useState("")

  useEffect(() => {
    let active = true

    async function loadProjects() {
      try {
        const { data, error } = await getSupabaseClient()
          .schema("public")
          .from("projects")
          .select(
            "id, member_id, name, description, uploader_name, project_link, thumbnail_url, thumbnail_object_id, project_date, status, star, is_active"
          )
          .order("created_at", { ascending: false })
        if (error) throw error
        if (!Array.isArray(data) || !data.every(isProjectRecord)) {
          throw new Error("The project service returned invalid project data.")
        }
        if (active) setCommunityProjects(data.map(toCommunityProject))
      } catch (error) {
        if (active) setProjectLoadError(getErrorMessage(error))
      } finally {
        if (active) setIsLoadingProjects(false)
      }
    }

    void loadProjects()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true

    async function loadMemberProfile() {
      try {
        const supabase = getSupabaseClient()
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!session) return

        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser()
        if (authError) throw authError
        if (!user) return

        const { data: member, error: memberError } = await supabase
          .schema("users")
          .from("members")
          .select("id, full_name, role")
          .eq("id", user.id)
          .maybeSingle()
        if (memberError) throw memberError
        if (
          !member ||
          typeof member.id !== "string" ||
          typeof member.full_name !== "string" ||
          (member.role !== "admin" &&
            member.role !== "super_account" &&
            member.role !== "member")
        ) {
          throw new Error("No member profile is linked to this account.")
        }
        if (active) {
          setCurrentMemberId(member.id)
          setIsAdmin(
            member.role === "admin" || member.role === "super_account"
          )
        }
      } catch (error) {
        if (active) setMemberProfileError(getErrorMessage(error))
      }
    }

    void loadMemberProfile()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!currentMemberId) return
    let active = true

    async function loadMemberStars() {
      try {
        const { data, error } = await getSupabaseClient()
          .schema("public")
          .from("project_stars")
          .select("project_id")
          .eq("member_id", currentMemberId)
        if (error) throw error
        if (
          !Array.isArray(data) ||
          !data.every(isProjectStarRecord)
        ) {
          throw new Error("The project star service returned invalid data.")
        }
        if (active) {
          setStarredProjectIds(new Set(data.map((row) => row.project_id)))
        }
      } catch (error) {
        if (active) {
          setStarError(`Could not load your project stars: ${getErrorMessage(error)}`)
        }
      }
    }

    void loadMemberStars()
    return () => {
      active = false
    }
  }, [currentMemberId])

  const visibleProjects = communityProjects.filter((project) => {
    const searchText = `${project.title} ${project.description}`
    const canManageProject =
      project.memberId === currentMemberId || isAdmin
    return (
      (project.isActive || canManageProject) &&
      searchText.toLowerCase().includes(query.toLowerCase())
    )
  })

  async function handleProjectSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmissionError("")
    setSubmittedProject("")
    setIsSubmitting(true)

    const form = event.currentTarget
    const formData = new FormData(form)
    const name = String(formData.get("name")).trim()
    const description = String(formData.get("description")).trim()
    const projectLink = String(formData.get("project_link")).trim()
    const projectDate = String(formData.get("project_date"))
    const projectStatus = String(formData.get("status"))
    const isActive = formData.get("is_active") === "on"
    const thumbnailValue = formData.get("thumbnail")
    const thumbnail =
      thumbnailValue instanceof File && thumbnailValue.size > 0
        ? thumbnailValue
        : null
    let supabase: ReturnType<typeof getSupabaseClient> | undefined
    let uploadedObjectPath: string | undefined
    let submissionStep = "Validating project details"

    try {
      if (!name) throw new Error("Enter a project name.")
      if (!projectDate) throw new Error("Choose a project date.")
      if (!isProjectStatus(projectStatus)) {
        throw new Error("Choose a valid project status.")
      }
      if (!editingProject && !thumbnail) {
        throw new Error("Choose a thumbnail image before uploading your project.")
      }

      submissionStep = "Checking your signed-in account"
      supabase = getSupabaseClient()
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser()
      if (authError) throw authError
      if (!user) throw new Error("Sign in with a member account to upload a project.")

      submissionStep = "Checking your community member profile"
      const { data: member, error: memberError } = await supabase
        .schema("users")
        .from("members")
        .select("id, full_name")
        .eq("id", user.id)
        .maybeSingle()
      if (memberError) throw memberError
      if (
        !member ||
        typeof member.id !== "string" ||
        typeof member.full_name !== "string" ||
        !member.full_name.trim()
      ) {
        throw new Error("Your account is not linked to a community member profile.")
      }
      const uploaderName = member.full_name.trim()
      if (thumbnail && !thumbnail.type.startsWith("image/")) {
        throw new Error("Choose a valid image file for the project thumbnail.")
      }
      if (editingProject && editingProject.memberId !== member.id) {
        throw new Error("You can only edit a project you uploaded.")
      }

      let thumbnailUrl: string | null = editingProject?.thumbnailUrl ?? null
      let thumbnailObjectId: string | null =
        editingProject?.thumbnailObjectId ?? null
      if (thumbnail) {
        submissionStep = "Uploading the project thumbnail"
        const safeFileName =
          thumbnail.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "thumbnail"
        uploadedObjectPath = `${member.id}/${crypto.randomUUID()}-${safeFileName}`
        const { data: uploadedObject, error: uploadError } = await supabase.storage
          .from(PROJECT_THUMBNAIL_BUCKET)
          .upload(uploadedObjectPath, thumbnail, {
            contentType: thumbnail.type,
            upsert: false,
          })
        if (uploadError) throw uploadError
        uploadedObjectPath = uploadedObject.path
        thumbnailUrl = supabase.storage
          .from(PROJECT_THUMBNAIL_BUCKET)
          .getPublicUrl(uploadedObjectPath).data.publicUrl
        thumbnailObjectId =
          typeof uploadedObject.id === "string" ? uploadedObject.id : null
        if (!thumbnailUrl) {
          throw new Error("Storage did not provide a public thumbnail URL.")
        }
      }

      submissionStep = "Saving the project record"
      const projectFields =
        "id, member_id, name, description, uploader_name, project_link, thumbnail_url, thumbnail_object_id, project_date, status, star, is_active"
      const { data, error: insertError } = editingProject
        ? await supabase
            .schema("public")
            .from("projects")
            .update({
              name,
              description: description || null,
              uploader_name: uploaderName,
              project_link: projectLink || null,
              project_date: projectDate,
              status: projectStatus,
              is_active: isActive,
              thumbnail_url: thumbnailUrl,
              thumbnail_object_id: thumbnailObjectId,
            })
            .eq("id", editingProject.id)
            .eq("member_id", member.id)
            .select(projectFields)
            .single()
        : await supabase
            .schema("public")
            .from("projects")
            .insert({
              member_id: member.id,
              name,
              description: description || null,
              uploader_name: uploaderName,
              project_link: projectLink || null,
              project_date: projectDate,
              status: projectStatus,
              is_active: isActive,
              thumbnail_url: thumbnailUrl,
              thumbnail_object_id: thumbnailObjectId,
            })
            .select(projectFields)
            .single()

      if (insertError) {
        if (uploadedObjectPath) {
          const { error: cleanupError } = await supabase.storage
            .from(PROJECT_THUMBNAIL_BUCKET)
            .remove([uploadedObjectPath])
          if (cleanupError) {
            console.error(
              "Could not remove the uploaded thumbnail after project insertion failed.",
              cleanupError.message
            )
          }
        }
        if (
          editingProject &&
          isRecord(insertError) &&
          insertError.code === "PGRST116"
        ) {
          throw new Error(
            "Supabase updated no project row. Check that the projects_member_update_own policy is enabled and that its USING and WITH CHECK conditions match member_id to auth.uid()."
          )
        }
        throw insertError
      }
      if (!isProjectRecord(data)) {
        throw new Error("The project was saved, but the response was invalid. Refresh the page to see it.")
      }

      const savedProject = toCommunityProject(data)
      let thumbnailCleanupError = ""
      if (editingProject && thumbnail && uploadedObjectPath) {
        const oldObjectPath = getThumbnailObjectPath(editingProject.thumbnailUrl)
        if (
          oldObjectPath?.startsWith(`${member.id}/`) &&
          oldObjectPath !== uploadedObjectPath
        ) {
          const { error: removeError } = await supabase.storage
            .from(PROJECT_THUMBNAIL_BUCKET)
            .remove([oldObjectPath])
          if (removeError) {
            thumbnailCleanupError = removeError.message
            console.error(
              "The project was updated, but its previous thumbnail could not be removed.",
              removeError.message
            )
          }
        }
      }
      setCommunityProjects((currentProjects) =>
        editingProject
          ? currentProjects.map((project) =>
              project.id === savedProject.id ? savedProject : project
            )
          : [savedProject, ...currentProjects]
      )
      setQuery("")
      setSubmittedProject(
        thumbnailCleanupError
          ? `${savedProject.title} was updated, but the old thumbnail could not be removed from Storage: ${thumbnailCleanupError}`
          : editingProject
            ? `${savedProject.title} was updated successfully.`
            : `${savedProject.title} was uploaded successfully.`
      )
      setEditingProject(null)
      setUploadDialogOpen(false)
      form.reset()
    } catch (error) {
      setSubmissionError(`${submissionStep}: ${getErrorMessage(error)}`)
    } finally {
      setIsSubmitting(false)
    }
  }

  async function deleteProject() {
    const project = projectToDelete
    if (!project) return

    setDeletingProjectId(project.id)
    setDeleteError("")
    setDeleteWarning("")

    try {
      const supabase = getSupabaseClient()
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser()
      if (authError) throw authError
      if (!user) throw new Error("Sign in to delete a project.")

      const { data: member, error: memberError } = await supabase
        .schema("users")
        .from("members")
        .select("id, role")
        .eq("id", user.id)
        .maybeSingle()
      if (memberError) throw memberError
      if (
        !member ||
        typeof member.id !== "string" ||
        (member.role !== "admin" &&
          member.role !== "super_account" &&
          member.role !== "member")
      ) {
        throw new Error("Your account is not linked to a community member profile.")
      }

      const isOwner = member.id === project.memberId
      const isMemberAdmin =
        member.role === "admin" || member.role === "super_account"
      if (!isOwner && !isMemberAdmin) {
        throw new Error("You can only delete a project you uploaded.")
      }

      const { data, error } = await supabase
        .schema("public")
        .from("projects")
        .delete()
        .eq("id", project.id)
        .eq("member_id", project.memberId)
        .select("id")
        .maybeSingle()
      if (error) throw error
      if (!data) {
        throw new Error(
          "No project was deleted. Check the public.projects DELETE policy for owners and admins."
        )
      }

      setCommunityProjects((currentProjects) =>
        currentProjects.filter((item) => item.id !== project.id)
      )
      setProjectToDelete(null)
      setDeleteMessage(`${project.title} was deleted.`)

      const objectPath = getThumbnailObjectPath(project.thumbnailUrl)
      if (objectPath) {
        const canRemoveThumbnail =
          isMemberAdmin || objectPath.startsWith(`${member.id}/`)
        if (!canRemoveThumbnail) {
          setDeleteWarning(
            "The project was deleted, but its thumbnail was kept because it is not in your Storage folder."
          )
        } else {
          const { error: removeError } = await supabase.storage
            .from(PROJECT_THUMBNAIL_BUCKET)
            .remove([objectPath])
          if (removeError) {
            console.error(
              "The project was deleted, but its thumbnail could not be removed.",
              removeError.message
            )
            setDeleteWarning(
              `The project was deleted, but its thumbnail could not be removed from Storage: ${getErrorMessage(removeError)}`
            )
          }
        }
      } else if (project.thumbnailObjectId) {
        setDeleteWarning(
          "The project was deleted, but its thumbnail object ID had no usable Storage path, so the file may remain in the bucket."
        )
      }
    } catch (error) {
      setDeleteError(getErrorMessage(error))
    } finally {
      setDeletingProjectId("")
    }
  }

  async function toggleProjectStar(project: CommunityProject) {
    if (!currentMemberId) {
      setStarError("Sign in with a community member account to star projects.")
      return
    }

    const wasStarred = starredProjectIds.has(project.id)
    setStarringProjectId(project.id)
    setStarError("")

    try {
      const supabase = getSupabaseClient()
      if (wasStarred) {
        const { error } = await supabase
          .schema("public")
          .from("project_stars")
          .delete()
          .eq("project_id", project.id)
          .eq("member_id", currentMemberId)
        if (error) throw error
        setStarredProjectIds((current) => {
          const next = new Set(current)
          next.delete(project.id)
          return next
        })
      } else {
        const { error } = await supabase
          .schema("public")
          .from("project_stars")
          .insert({ project_id: project.id, member_id: currentMemberId })
        if (
          error &&
          (!isRecord(error) || error.code !== "23505")
        ) {
          throw error
        }
        setStarredProjectIds((current) => new Set(current).add(project.id))
      }

      try {
        const { data, error } = await supabase
          .schema("public")
          .from("projects")
          .select("star")
          .eq("id", project.id)
          .maybeSingle()
        if (error) throw error
        if (!data || typeof data.star !== "number") {
          throw new Error("The project star count was not returned.")
        }
        setCommunityProjects((currentProjects) =>
          currentProjects.map((item) =>
            item.id === project.id ? { ...item, star: data.star } : item
          )
        )
      } catch (error) {
        setStarError(
          `Your star was saved, but the count could not be refreshed: ${getErrorMessage(error)}`
        )
      }
    } catch (error) {
      setStarError(getErrorMessage(error))
    } finally {
      setStarringProjectId("")
    }
  }

  return (
    <PageShell
      eyebrow="Projects"
      title="Community Projects"
      description="See what members are building, or share your own."
      icon={FolderKanban}
    >
      {projectLoadError && (
        <p
          className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          Could not load community projects: {projectLoadError}
        </p>
      )}
      {memberProfileError && (
        <p
          className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          Could not verify your member profile; editing is unavailable:{" "}
          {memberProfileError}
        </p>
      )}
      {submittedProject && (
        <p role="status" className="mb-4 text-sm text-emerald-700">
          {submittedProject}
        </p>
      )}
      {deleteMessage && (
        <p role="status" className="mb-4 text-sm text-emerald-700">
          {deleteMessage}
        </p>
      )}
      {deleteWarning && (
        <p role="alert" className="mb-4 text-sm text-amber-800">
          {deleteWarning}
        </p>
      )}
      {starError && (
        <p
          className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          {starError}
        </p>
      )}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-md flex-1">
          <Search
            aria-hidden="true"
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search projects"
            className="pl-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search projects"
          />
        </div>
        <Button
          type="button"
          onClick={() => {
            if (!isAuthenticated) {
              onLoginClick()
              return
            }
            setSubmissionError("")
            setEditingProject(null)
            setUploadDialogOpen(true)
          }}
        >
          <Plus aria-hidden="true" />
          Upload project
        </Button>
      </div>
      <Dialog
        open={uploadDialogOpen}
        onOpenChange={(open) => {
          setUploadDialogOpen(open)
          if (open) setSubmissionError("")
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editingProject ? "Edit your project" : "Share your project"}
            </DialogTitle>
            <DialogDescription>
              {editingProject
                ? "Update the details for your project."
                : "Sign in with your community member account to submit a project. Add an image thumbnail if you have one."}
            </DialogDescription>
          </DialogHeader>
          {submissionError && (
            <p
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
              role="alert"
            >
              {submissionError}
            </p>
          )}
          <form
            key={editingProject?.id ?? "new-project"}
            className="space-y-5"
            onSubmit={(event) => void handleProjectSubmit(event)}
          >
            <div className="space-y-2">
              <Label htmlFor="project-name">Project name</Label>
              <Input
                id="project-name"
                name="name"
                placeholder="What are you building?"
                defaultValue={editingProject?.title ?? ""}
                required
                maxLength={160}
                disabled={isSubmitting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="project-description">
                Project description{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id="project-description"
                name="description"
                placeholder="What problem does it solve? Who would you like to collaborate with?"
                defaultValue={editingProject?.description ?? ""}
                maxLength={5000}
                disabled={isSubmitting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="project-status">Status</Label>
              <select
                id="project-status"
                name="status"
                defaultValue={editingProject?.status ?? "In development"}
                required
                disabled={isSubmitting}
                className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="In development">In development</option>
                <option value="Finished">Finished</option>
              </select>
            </div>
            <label
              htmlFor="project-is-active"
              className="flex items-start gap-3 rounded-lg border p-3"
            >
              <input
                id="project-is-active"
                name="is_active"
                type="checkbox"
                defaultChecked={editingProject?.isActive ?? true}
                disabled={isSubmitting}
                className="mt-1 size-4 accent-primary"
              />
              <span>
                <span className="block text-sm font-medium">Active</span>
                <span className="block text-xs text-muted-foreground">
                  Active projects are visible to the community. Uncheck to
                  hide this project.
                </span>
              </span>
            </label>
            <div className="space-y-2">
              <Label htmlFor="project-link">
                Project link{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="project-link"
                name="project_link"
                type="url"
                placeholder="https://"
                defaultValue={editingProject?.projectLink ?? ""}
                disabled={isSubmitting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="project-date">Project date</Label>
              <Input
                id="project-date"
                name="project_date"
                type="date"
                defaultValue={
                  editingProject?.projectDate ?? getTodayDate()
                }
                required
                disabled={isSubmitting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="project-thumbnail">
                Thumbnail{" "}
                <span className="font-normal text-muted-foreground">
                  {editingProject ? "(optional)" : "(required)"}
                </span>
              </Label>
              <Input
                id="project-thumbnail"
                name="thumbnail"
                type="file"
                accept="image/*"
                required={!editingProject}
                disabled={isSubmitting}
              />
              {editingProject && (
                <p className="text-xs text-muted-foreground">
                  If you select a replacement, the old thumbnail will be
                  removed from Storage after the project is updated.
                </p>
              )}
            </div>
            <Button
              type="submit"
              className="w-full sm:w-auto"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? editingProject
                  ? "Saving…"
                  : "Uploading…"
                : editingProject
                  ? "Save changes"
                  : "Upload project"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(projectToDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingProjectId) setProjectToDelete(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete project?</DialogTitle>
            <DialogDescription>
              {projectToDelete
                ? `This will permanently delete “${projectToDelete.title}” and remove its thumbnail from Storage.`
                : "This project will be permanently deleted."}
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
              role="alert"
            >
              {deleteError}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={Boolean(deletingProjectId)}
              onClick={() => setProjectToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={Boolean(deletingProjectId)}
              onClick={() => void deleteProject()}
            >
              {deletingProjectId ? "Deleting…" : "Delete project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(selectedProject)}
        onOpenChange={(open) => {
          if (!open) setSelectedProject(null)
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-3xl">
          {selectedProject && (
            <>
              {selectedProject.thumbnailUrl && (
                <img
                  src={selectedProject.thumbnailUrl}
                  alt={`Thumbnail for ${selectedProject.title}`}
                  className="max-h-[55vh] w-full bg-muted object-contain"
                />
              )}
              <div className="space-y-5 p-6 sm:p-8">
                <DialogHeader>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline">{selectedProject.status}</Badge>
                    <Badge
                      variant={selectedProject.isActive ? "secondary" : "outline"}
                    >
                      {selectedProject.isActive ? "Active" : "Not active"}
                    </Badge>
                  </div>
                  <DialogTitle className="pt-2 text-2xl">
                    {selectedProject.title}
                  </DialogTitle>
                  <DialogDescription>
                    By {selectedProject.uploaderName} ·{" "}
                    {formatProjectDate(selectedProject.projectDate)}
                  </DialogDescription>
                </DialogHeader>
                {selectedProject.description && (
                  <p className="whitespace-pre-wrap text-sm leading-7 text-foreground">
                    {selectedProject.description}
                  </p>
                )}
                {getSafeProjectLink(selectedProject.projectLink) && (
                  <a
                    className="inline-flex text-sm font-medium text-blue-700 hover:underline"
                    href={
                      getSafeProjectLink(selectedProject.projectLink) ??
                      undefined
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open project link
                  </a>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {isLoadingProjects ? (
        <p className="text-sm text-muted-foreground" role="status">
          Loading community projects…
        </p>
      ) : visibleProjects.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleProjects.map((project) => (
            <Card
              key={project.id}
              className="relative gap-0 overflow-hidden border-border/70 p-0 shadow-none"
            >
              <button
                type="button"
                aria-label={`View details for ${project.title}`}
                className="absolute inset-0 z-10 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                onClick={() => setSelectedProject(project)}
              />
              {project.thumbnailUrl && (
                <img
                  src={project.thumbnailUrl}
                  alt={`Thumbnail for ${project.title}`}
                  className="aspect-video w-full object-cover"
                />
              )}
              <CardHeader className="py-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <CardTitle className="text-lg">{project.title}</CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                      By {project.uploaderName} ·{" "}
                      {formatProjectDate(project.projectDate)}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Badge variant="outline">{project.status}</Badge>
                    <Badge variant={project.isActive ? "secondary" : "outline"}>
                      {project.isActive ? "Active" : "Not active"}
                    </Badge>
                  </div>
                </div>
                {project.description && (
                  <CardDescription className="leading-6">
                    {project.description}
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent
                className="relative z-20 cursor-pointer border-t pt-4 pb-5"
                onClick={(event) => {
                  if (
                    event.target instanceof Element &&
                    event.target.closest("button, a")
                  ) {
                    return
                  }
                  setSelectedProject(project)
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {getSafeProjectLink(project.projectLink) ? (
                      <a
                        className="text-xs font-medium text-blue-700 hover:underline"
                        href={getSafeProjectLink(project.projectLink) ?? undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        View project
                      </a>
                    ) : (
                      <span className="text-xs font-medium text-blue-700">
                        Student project
                      </span>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant={
                        starredProjectIds.has(project.id) ? "secondary" : "outline"
                      }
                      aria-label={
                        starredProjectIds.has(project.id)
                          ? `Remove your star from ${project.title}. ${project.star} stars`
                          : `Star ${project.title}. ${project.star} stars`
                      }
                      aria-pressed={starredProjectIds.has(project.id)}
                      title={
                        !currentMemberId
                          ? "Sign in to star this project"
                          : project.isActive
                            ? "Star or unstar this project"
                            : "Reactivate this project to receive stars"
                      }
                      disabled={
                        !currentMemberId ||
                        !project.isActive ||
                        Boolean(starringProjectId)
                      }
                      onClick={() => void toggleProjectStar(project)}
                    >
                      <Star
                        aria-hidden="true"
                        className={
                          starredProjectIds.has(project.id) ? "fill-current" : ""
                        }
                      />
                      {project.star.toLocaleString()}
                    </Button>
                  </div>
                  {(project.memberId === currentMemberId || isAdmin) && (
                    <div className="flex items-center gap-2">
                      {project.memberId === currentMemberId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSubmissionError("")
                            setEditingProject(project)
                            setUploadDialogOpen(true)
                          }}
                        >
                          <Pencil aria-hidden="true" />
                          Edit
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setDeleteError("")
                          setDeleteWarning("")
                          setProjectToDelete(project)
                        }}
                      >
                        <Trash2 aria-hidden="true" />
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : projectLoadError ? null : (
        <Card className="items-center border-dashed py-10 text-center shadow-none">
          <CardContent>
            <Search aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" />
            <p className="font-medium">
              {query ? "No projects found" : "No active community projects"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {query
                ? "Try a different keyword."
                : "Be the first to share an active project with the community."}
            </p>
          </CardContent>
        </Card>
      )}
    </PageShell>
  )
}

export default CommunityProjectsPage
