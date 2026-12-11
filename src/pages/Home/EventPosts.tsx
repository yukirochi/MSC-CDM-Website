import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import {
  CalendarDays,
  ImagePlus,
  MapPin,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react"
import logo from "@/assets/logo/a373d43f-61d3-4ecb-b6ae-4bef2e3d252f-removebg-preview.png"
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

type EventPostPhoto = {
  id: string
  storage_path: string
  caption: string | null
  display_order: number
  publicUrl: string
}

type EventPost = {
  id: string
  created_at: string
  title: string
  caption: string | null
  event_date: string | null
  location: string | null
  event_post_photos: EventPostPhoto[]
}

type PhotoDraft = {
  key: string
  file?: File
  storagePath?: string
  caption: string
  previewUrl: string
}

type PostAction =
  | "begin-create"
  | "complete-create"
  | "abort-create"
  | "begin-update"
  | "complete-update"
  | "abort-update"
  | "delete-post"

const imageTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
}
const captionPreviewLength = 240

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

async function postRequest(
  action: PostAction,
  payload: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error) throw error
  if (!data.session) {
    throw new Error("Sign in with an administrator account to manage event posts.")
  }

  const response = await fetch("/api/event-posts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({ action, ...payload }),
  })
  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error("The event post service returned an unreadable response.")
  }
  if (!response.ok) {
    const message =
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : `The request failed (HTTP ${response.status}).`
    throw new Error(message)
  }
  if (!isRecord(result)) {
    throw new Error("The event post service returned an invalid response.")
  }
  return result
}

function formatPostDate(value: string) {
  const parsedDate = new Date(`${value}T00:00:00`)
  if (Number.isNaN(parsedDate.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
  }).format(parsedDate)
}

function formatRelativeDate(value: string) {
  const timestamp = Date.parse(value)
  if (Number.isNaN(timestamp)) return value

  const elapsedSeconds = Math.round((timestamp - Date.now()) / 1000)
  const intervals: Array<[number, Intl.RelativeTimeFormatUnit]> = [
    [60, "minute"],
    [60, "hour"],
    [24, "day"],
    [7, "week"],
    [4.35, "month"],
    [12, "year"],
  ]
  let amount = elapsedSeconds
  let unit: Intl.RelativeTimeFormatUnit = "second"
  for (const [size, nextUnit] of intervals) {
    if (Math.abs(amount) < size) break
    amount /= size
    unit = nextUnit
  }
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(
    Math.round(amount),
    unit
  )
}

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The event post could not be updated."
}

function EventPosts({ isAdmin }: { isAdmin: boolean }) {
  const [posts, setPosts] = useState<EventPost[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState("")
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [title, setTitle] = useState("")
  const [caption, setCaption] = useState("")
  const [eventDate, setEventDate] = useState("")
  const [location, setLocation] = useState("")
  const [photos, setPhotos] = useState<PhotoDraft[]>([])
  const [formError, setFormError] = useState("")
  const [formStatus, setFormStatus] = useState("")
  const [deletingPostId, setDeletingPostId] = useState("")
  const [editingPostId, setEditingPostId] = useState("")
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(
    () => new Set()
  )
  const objectUrls = useRef(new Set<string>())

  useEffect(() => {
    const activeObjectUrls = objectUrls.current
    return () => {
      for (const url of activeObjectUrls) URL.revokeObjectURL(url)
      activeObjectUrls.clear()
    }
  }, [])

  async function loadPosts() {
    setIsLoading(true)
    setLoadError("")
    try {
      const supabase = getSupabaseClient()
      const { data, error } = await supabase
        .from("event_posts")
        .select(
          `
            id,
            created_at,
            title,
            caption,
            event_date,
            location,
            event_post_photos (
              id,
              storage_path,
              caption,
              display_order
            )
          `
        )
        .eq("is_published", true)
        .order("created_at", { ascending: false })
        .order("display_order", {
          ascending: true,
          referencedTable: "event_post_photos",
        })
      if (error) throw error

      const loadedPosts = data.map((post) => ({
        ...post,
        event_post_photos: [...(post.event_post_photos ?? [])]
          .sort((left, right) => left.display_order - right.display_order)
          .map((photo) => ({
            ...photo,
            publicUrl: supabase.storage
              .from("post")
              .getPublicUrl(photo.storage_path).data.publicUrl,
          })),
      }))
      setPosts(loadedPosts)
    } catch (error) {
      setLoadError(getErrorMessage(error))
      setPosts([])
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    void loadPosts()
  }, [])

  function handlePhotoSelection(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ""
    const invalidFile = files.find((file) => {
      const extension = file.name.toLowerCase().split(".").pop() ?? ""
      return imageTypes[extension] !== file.type.toLowerCase()
    })
    if (invalidFile) {
      setFormError(
        `${invalidFile.name} is not a supported image. Use JPG, PNG, WebP, GIF, or AVIF.`
      )
      return
    }

    const newPhotos = files.map((file) => {
      const previewUrl = URL.createObjectURL(file)
      objectUrls.current.add(previewUrl)
      return {
        key: crypto.randomUUID(),
        file,
        caption: "",
        previewUrl,
      }
    })
    setFormError("")
    setPhotos((current) => [...current, ...newPhotos])
  }

  function removePhoto(photo: PhotoDraft) {
    if (objectUrls.current.has(photo.previewUrl)) {
      URL.revokeObjectURL(photo.previewUrl)
      objectUrls.current.delete(photo.previewUrl)
    }
    setPhotos((current) => current.filter((item) => item.key !== photo.key))
  }

  function clearDraft() {
    for (const photo of photos) {
      if (objectUrls.current.has(photo.previewUrl)) {
        URL.revokeObjectURL(photo.previewUrl)
        objectUrls.current.delete(photo.previewUrl)
      }
    }
    setPhotos([])
    setTitle("")
    setCaption("")
    setEventDate("")
    setLocation("")
    setFormError("")
  }

  function openCreatePost() {
    clearDraft()
    setEditingPostId("")
    setFormStatus("")
    setIsCreateOpen(true)
  }

  function openEditPost(post: EventPost) {
    clearDraft()
    setEditingPostId(post.id)
    setTitle(post.title)
    setCaption(post.caption ?? "")
    setEventDate(post.event_date ?? "")
    setLocation(post.location ?? "")
    setPhotos(
      post.event_post_photos.map((photo) => ({
        key: photo.id,
        storagePath: photo.storage_path,
        caption: photo.caption ?? "",
        previewUrl: photo.publicUrl,
      }))
    )
    setFormError("")
    setFormStatus("")
    setIsCreateOpen(true)
  }

  async function submitPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSaving) return
    setIsSaving(true)
    setFormError("")
    setFormStatus("")

    const isEditing = Boolean(editingPostId)
    const newPhotos = photos.filter((photo) => photo.file)
    let postId = editingPostId
    let completed = false
    let completionStarted = false
    let uploadPaths: string[] = []
    try {
      if (!isEditing && newPhotos.length !== photos.length) {
        throw new Error("A selected photo is missing its file.")
      }
      const photoMetadata = newPhotos.map((photo) => {
        if (!photo.file) throw new Error("A selected photo is missing its file.")
        return {
          fileName: photo.file.name,
          contentType: photo.file.type,
          caption: photo.caption,
        }
      })
      const beginResult = isEditing
        ? await postRequest("begin-update", {
            postId,
            photos: photoMetadata,
          })
        : await postRequest("begin-create", {
            title,
            caption,
            eventDate: eventDate || null,
            location,
            photos: photoMetadata,
          })
      if (typeof beginResult.postId === "string") {
        postId = beginResult.postId
      }
      if (!postId || !Array.isArray(beginResult.uploads)) {
        throw new Error("The event post service returned invalid upload details.")
      }

      const uploads: Array<{ path: string; token: string }> = []
      for (const upload of beginResult.uploads) {
        if (
          !isRecord(upload) ||
          typeof upload.path !== "string" ||
          typeof upload.token !== "string"
        ) {
          throw new Error("The event post service returned invalid upload details.")
        }
        uploads.push({ path: upload.path, token: upload.token })
      }
      if (uploads.length !== newPhotos.length) {
        throw new Error("The event post service returned invalid upload details.")
      }
      uploadPaths = uploads.map((upload) => upload.path)

      const supabase = getSupabaseClient()
      const uploadedPathsByKey = new Map<string, string>()
      for (let index = 0; index < newPhotos.length; index += 1) {
        const photo = newPhotos[index]
        const file = photo.file
        if (!file) throw new Error("A selected photo is missing its file.")
        const upload = uploads[index]
        const { error } = await supabase.storage
          .from("post")
          .uploadToSignedUrl(upload.path, upload.token, file, {
            contentType: file.type,
            upsert: false,
          })
        if (error) {
          throw new Error(`Could not upload ${file.name}: ${error.message}`)
        }
        uploadedPathsByKey.set(photo.key, upload.path)
      }

      const completedPhotos = photos.map((photo) => {
        const storagePath =
          photo.storagePath ?? uploadedPathsByKey.get(photo.key)
        if (!storagePath) {
          throw new Error("A post photo is missing its storage path.")
        }
        return { storagePath, caption: photo.caption }
      })
      completionStarted = true
      const completeResult = await postRequest(
        isEditing ? "complete-update" : "complete-create",
        {
          postId,
          title,
          caption,
          eventDate: eventDate || null,
          location,
          photos: completedPhotos,
          newStoragePaths: isEditing ? uploadPaths : [],
        }
      )
      if (
        (isEditing && completeResult.updated !== true) ||
        (!isEditing && completeResult.published !== true)
      ) {
        throw new Error("The event post service did not confirm the changes.")
      }
      completed = true
      clearDraft()
      setEditingPostId("")
      const cleanupError =
        typeof completeResult.cleanupError === "string"
          ? completeResult.cleanupError
          : ""
      if (isEditing && !cleanupError) setIsCreateOpen(false)
      setFormStatus(
        isEditing
          ? cleanupError
            ? `Post changes were saved, but photo cleanup needs attention: ${cleanupError}`
            : "Your post changes have been saved."
          : cleanupError
            ? `Your post was published, but photo cleanup needs attention: ${cleanupError}`
            : "Your event post has been published."
      )
      await loadPosts()
    } catch (error) {
      let message = getErrorMessage(error)
      if (postId && !completed && (!isEditing || !completionStarted)) {
        try {
          if (isEditing) {
            await postRequest("abort-update", {
              postId,
              photos: uploadPaths.map((storagePath) => ({ storagePath })),
            })
          } else {
            await postRequest("abort-create", { postId })
          }
        } catch (cleanupError) {
          message = `${message} Cleanup also failed: ${getErrorMessage(cleanupError)}`
        }
      }
      setFormError(message)
    } finally {
      setIsSaving(false)
    }
  }

  async function handleDelete(postId: string) {
    if (
      deletingPostId ||
      !window.confirm("Delete this post and its photos? This cannot be undone.")
    ) {
      return
    }
    setDeletingPostId(postId)
    setLoadError("")
    try {
      await postRequest("delete-post", { postId })
      setPosts((current) => current.filter((post) => post.id !== postId))
    } catch (error) {
      setLoadError(getErrorMessage(error))
    } finally {
      setDeletingPostId("")
    }
  }

  function toggleCaption(postId: string) {
    setExpandedCaptions((current) => {
      const next = new Set(current)
      if (next.has(postId)) next.delete(postId)
      else next.add(postId)
      return next
    })
  }

  return (
    <section aria-labelledby="event-posts-title" className="mt-16">
      <div className="mx-auto max-w-5xl">
        <div className="mb-5 text-center">
          <h2
            id="event-posts-title"
            className="text-2xl font-semibold tracking-tight sm:text-3xl"
          >
            Community updates
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Events and moments from the MSC CDM community.
          </p>
        </div>

        {isAdmin && (
          <Card className="mb-5 gap-0 rounded-xl border-border/70 py-0 shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted">
                  <img src={logo} alt="" className="size-9 object-contain" />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 flex-1 justify-start rounded-full bg-muted/50 px-4 text-muted-foreground hover:bg-muted"
                  onClick={openCreatePost}
                >
                  Share an event update…
                </Button>
              </div>
              <div className="mt-4 border-t pt-3">
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full justify-center text-muted-foreground"
                  onClick={openCreatePost}
                >
                  <ImagePlus aria-hidden="true" className="text-emerald-600" />
                  Create post
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {loadError && (
          <p className="mb-4 text-sm text-destructive" role="alert">
            Could not load or update event posts: {loadError}
          </p>
        )}
        {isLoading ? (
          <Card className="rounded-xl shadow-sm">
            <CardContent className="py-8 text-center text-sm text-muted-foreground" role="status">
              Loading community posts…
            </CardContent>
          </Card>
        ) : posts.length === 0 ? (
          <Card className="rounded-xl shadow-sm">
            <CardContent className="py-10 text-center">
              <p className="font-medium">No posts yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Community event updates will show up here.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-5">
            {posts.map((post) => (
              <Card
                key={post.id}
                className="gap-0 overflow-hidden rounded-xl border-border/70 py-0 shadow-sm"
              >
                <CardHeader className="flex grid-cols-[1fr_auto] grid-rows-1 flex-row items-center gap-3 px-4 pt-4 pb-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
                      <img src={logo} alt="" className="size-9 object-contain" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="truncate text-sm font-semibold">
                        Microsoft Student Community CDM
                      </CardTitle>
                      <CardDescription className="mt-1 flex items-center gap-1 text-xs">
                        <time dateTime={post.created_at}>
                          {formatRelativeDate(post.created_at)}
                        </time>
                        <span aria-hidden="true">·</span>                      
                      </CardDescription>
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${post.title}`}
                        title="Edit post"
                        onClick={() => openEditPost(post)}
                      >
                        <Pencil aria-hidden="true" className="text-muted-foreground" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${post.title}`}
                        title="Delete post"
                        disabled={Boolean(deletingPostId)}
                        onClick={() => void handleDelete(post.id)}
                      >
                        <Trash2
                          aria-hidden="true"
                          className={deletingPostId === post.id ? "text-destructive animate-pulse" : "text-muted-foreground"}
                        />
                      </Button>
                    </div>
                  )}
                </CardHeader>

                <CardContent className="px-4 pt-4 pb-0">
                  <h3 className="text-lg font-semibold leading-snug">{post.title}</h3>
                  {post.caption && (
                    <div className="mt-2">
                      <p className="whitespace-pre-wrap text-sm leading-6">
                        {post.caption.length > captionPreviewLength &&
                        !expandedCaptions.has(post.id)
                          ? `${post.caption.slice(0, captionPreviewLength).trimEnd()}…`
                          : post.caption}
                        {post.caption.length > captionPreviewLength && (
                          <Button
                            type="button"
                            variant="link"
                            size="sm"
                            className="ml-1 inline h-auto p-0 align-baseline font-semibold"
                            aria-expanded={expandedCaptions.has(post.id)}
                            onClick={() => toggleCaption(post.id)}
                          >
                            {expandedCaptions.has(post.id) ? "See less" : "See more"}
                          </Button>
                        )}
                      </p>
                    </div>
                  )}
                  {(post.event_date || post.location) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {post.event_date && (
                        <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1">
                          <CalendarDays aria-hidden="true" className="size-3.5" />
                          {formatPostDate(post.event_date)}
                        </Badge>
                      )}
                      {post.location && (
                        <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1">
                          <MapPin aria-hidden="true" className="size-3.5" />
                          {post.location}
                        </Badge>
                      )}
                    </div>
                  )}
                </CardContent>

                {post.event_post_photos.length > 0 && (
                  <div
                    className={`mt-4 grid gap-0.5 overflow-hidden bg-muted ${
                      post.event_post_photos.length === 1
                        ? "grid-cols-1"
                        : "grid-cols-2"
                    }`}
                  >
                    {post.event_post_photos.map((photo, index) => (
                      <figure
                        key={photo.id}
                        className={
                          post.event_post_photos.length === 3 && index === 0
                            ? "col-span-2"
                            : ""
                        }
                      >
                        <img
                          src={photo.publicUrl}
                          alt={photo.caption || `${post.title} photo ${index + 1}`}
                          className={`w-full bg-muted object-cover ${
                            post.event_post_photos.length === 1
                              ? "aspect-[4/3] max-h-[36rem] object-contain"
                              : post.event_post_photos.length === 3 && index === 0
                                ? "aspect-[2/1]"
                                : "aspect-square"
                          }`}
                        />
                        {photo.caption && (
                          <figcaption className="bg-card px-3 py-2 text-sm text-muted-foreground">
                            {photo.caption}
                          </figcaption>
                        )}
                      </figure>
                    ))}
                  </div>
                )}

              </Card>
            ))}
          </div>
        )}
      </div>

      {isAdmin && (
        <Dialog
          open={isCreateOpen}
          onOpenChange={(open) => {
            if (!isSaving) setIsCreateOpen(open)
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-2xl">
            <DialogHeader className="border-b px-6 py-5">
              <DialogTitle>{editingPostId ? "Edit post" : "Create post"}</DialogTitle>
              <DialogDescription>
                {editingPostId
                  ? "Update the event details, photos, and captions."
                  : "Share an event update with the community."}
              </DialogDescription>
            </DialogHeader>
            <form
              className="grid gap-4 px-6 py-5"
              onSubmit={(event) => void submitPost(event)}
            >
              <div className="grid gap-2">
                <Label htmlFor="event-post-title">Title</Label>
                <Input
                  id="event-post-title"
                  required
                  maxLength={300}
                  value={title}
                  onChange={(event) => setTitle(event.currentTarget.value)}
                  placeholder="What is this post about?"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="event-post-caption">Description</Label>
                <Textarea
                  id="event-post-caption"
                  maxLength={10000}
                  value={caption}
                  onChange={(event) => setCaption(event.currentTarget.value)}
                  placeholder="Write something about the event…"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="event-post-date">Event date</Label>
                  <Input
                    id="event-post-date"
                    type="date"
                    value={eventDate}
                    onChange={(event) => setEventDate(event.currentTarget.value)}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="event-post-location">Location</Label>
                  <Input
                    id="event-post-location"
                    maxLength={500}
                    value={location}
                    onChange={(event) => setLocation(event.currentTarget.value)}
                    placeholder="Event location"
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="event-post-photos">Photos</Label>
                <Input
                  id="event-post-photos"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  multiple
                  onChange={handlePhotoSelection}
                  className="h-auto py-2"
                />
                <p className="text-xs text-muted-foreground">
                  Add as many JPG, PNG, WebP, GIF, or AVIF photos as needed.
                </p>
              </div>
              {photos.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {photos.map((photo) => (
                    <Card key={photo.key} className="gap-3 rounded-lg p-3 shadow-none">
                      <img
                        src={photo.previewUrl}
                        alt={
                          photo.file
                            ? `Preview of ${photo.file.name}`
                            : photo.caption || "Existing post photo"
                        }
                        className="aspect-[4/3] w-full rounded-md bg-muted object-cover"
                      />
                      <div className="grid gap-2">
                        <Label htmlFor={`photo-caption-${photo.key}`}>
                          Photo caption
                        </Label>
                        <Input
                          id={`photo-caption-${photo.key}`}
                          maxLength={2000}
                          value={photo.caption}
                          onChange={(event) =>
                            setPhotos((current) =>
                              current.map((item) =>
                                item.key === photo.key
                                  ? { ...item, caption: event.currentTarget.value }
                                  : item
                              )
                            )
                          }
                          placeholder="Optional caption"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="justify-start text-destructive"
                        onClick={() => removePhoto(photo)}
                      >
                        <Trash2 aria-hidden="true" />
                        Remove photo
                      </Button>
                    </Card>
                  ))}
                </div>
              )}
              {formError && (
                <p className="text-sm text-destructive" role="alert">
                  {formError}
                </p>
              )}
              {formStatus && (
                <p className="text-sm text-muted-foreground" role="status">
                  {formStatus}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSaving}
                  onClick={() => setIsCreateOpen(false)}
                >
                  Close
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving
                    ? editingPostId
                      ? "Saving…"
                      : "Publishing…"
                    : editingPostId
                      ? "Save changes"
                      : "Publish post"}
                  {!isSaving && (
                    editingPostId ? (
                      <Pencil aria-hidden="true" />
                    ) : (
                      <Plus aria-hidden="true" />
                    )
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}

export default EventPosts
