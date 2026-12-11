import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react"
import { ArrowDown, ArrowUp, GripVertical, ImagePlus, Send, Trash2 } from "lucide-react"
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
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { getSupabaseClient } from "@/lib/supabase"

type SliderImage = {
  id: string
  storage_path: string
  display_order: number
  is_active: true
}

type DraftImage = {
  key: string
  previewUrl: string
  storagePath?: string
  file?: File
}

type SliderAction =
  | "list-images"
  | "create-upload-url"
  | "publish-images"

const acceptedImageTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

async function sliderRequest(
  action: SliderAction,
  payload: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error) throw error
  if (!data.session) {
    throw new Error("Sign in with an administrator account to manage the slider.")
  }

  const response = await fetch("/api/slider-management", {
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
    throw new Error("The slider service returned an unreadable response.")
  }
  if (!response.ok) {
    const message =
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : `The request failed (HTTP ${response.status}).`
    throw new Error(message)
  }
  if (!isRecord(result)) {
    throw new Error("The slider service returned an invalid response.")
  }
  return result
}

function parseSliderImages(result: Record<string, unknown>): SliderImage[] {
  if (
    !Array.isArray(result.images) ||
    !result.images.every(
      (image) =>
        isRecord(image) &&
        typeof image.id === "string" &&
        typeof image.storage_path === "string" &&
        typeof image.display_order === "number" &&
        image.is_active === true
    )
  ) {
    throw new Error("The slider service returned invalid image records.")
  }
  return result.images
}

function makeDraftImages(images: SliderImage[]): DraftImage[] {
  const supabase = getSupabaseClient()
  return images.map((image) => ({
    key: image.id,
    storagePath: image.storage_path,
    previewUrl: supabase.storage
      .from("slider_pics")
      .getPublicUrl(image.storage_path).data.publicUrl,
  }))
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "The slider could not be updated."
}

function validateImage(file: File): string | null {
  const extension = file.name.toLowerCase().split(".").pop() ?? ""
  if (
    !acceptedImageTypes[extension] ||
    file.type.toLowerCase() !== acceptedImageTypes[extension]
  ) {
    return `${file.name} must be a JPG, PNG, WebP, GIF, or AVIF image.`
  }
  if (file.size === 0 || file.size > 10 * 1024 * 1024) {
    return `${file.name} must be 10 MB or smaller.`
  }
  return null
}

function SliderManagerDialog({
  open,
  onOpenChange,
  onPublished,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPublished: () => void
}) {
  const [images, setImages] = useState<DraftImage[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isPublishing, setIsPublishing] = useState(false)
  const [draggedKey, setDraggedKey] = useState("")
  const [statusMessage, setStatusMessage] = useState("")
  const [warningMessage, setWarningMessage] = useState("")
  const [errorMessage, setErrorMessage] = useState("")
  const [uploadStatus, setUploadStatus] = useState("")
  const objectUrls = useRef(new Set<string>())

  useEffect(() => {
    let active = true
    const activeObjectUrls = objectUrls.current
    void sliderRequest("list-images")
      .then(parseSliderImages)
      .then(makeDraftImages)
      .then((loadedImages) => {
        if (active) setImages(loadedImages)
      })
      .catch((error: unknown) => {
        if (active) setErrorMessage(getErrorMessage(error))
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
      for (const url of activeObjectUrls) URL.revokeObjectURL(url)
      activeObjectUrls.clear()
    }
  }, [])

  function handleAddImages(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ""
    const invalidFile = files.map(validateImage).find(Boolean)
    if (invalidFile) {
      setErrorMessage(invalidFile)
      return
    }

    const newImages = files.map((file) => {
      const previewUrl = URL.createObjectURL(file)
      objectUrls.current.add(previewUrl)
      return {
        key: crypto.randomUUID(),
        previewUrl,
        file,
      }
    })
    setErrorMessage("")
    setStatusMessage("")
    setImages((current) => [...current, ...newImages])
  }

  function moveImage(sourceKey: string, targetKey: string) {
    setImages((current) => {
      const sourceIndex = current.findIndex((image) => image.key === sourceKey)
      const targetIndex = current.findIndex((image) => image.key === targetKey)
      if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
        return current
      }
      const reordered = [...current]
      const [movedImage] = reordered.splice(sourceIndex, 1)
      reordered.splice(targetIndex, 0, movedImage)
      return reordered
    })
  }

  function removeImage(image: DraftImage) {
    if (image.file) {
      URL.revokeObjectURL(image.previewUrl)
      objectUrls.current.delete(image.previewUrl)
    }
    setImages((current) => current.filter((item) => item.key !== image.key))
    setStatusMessage("")
    setWarningMessage("")
  }

  async function uploadImage(file: File): Promise<string> {
    const upload = await sliderRequest("create-upload-url", {
      fileName: file.name,
      contentType: file.type,
      size: file.size,
    })
    if (typeof upload.path !== "string" || typeof upload.token !== "string") {
      throw new Error("The slider service did not return a signed upload.")
    }

    const { error } = await getSupabaseClient()
      .storage.from("slider_pics")
      .uploadToSignedUrl(upload.path, upload.token, file, {
        contentType: file.type,
        upsert: false,
      })
    if (error) throw new Error(`Could not upload ${file.name}: ${error.message}`)
    return upload.path
  }

  async function publishSlider() {
    if (isPublishing || images.length === 0) return
    setIsPublishing(true)
    setErrorMessage("")
    setWarningMessage("")
    setStatusMessage("")
    const storagePaths: string[] = []

    try {
      for (let index = 0; index < images.length; index += 1) {
        const image = images[index]
        if (image.storagePath) {
          storagePaths.push(image.storagePath)
          continue
        }
        if (!image.file) {
          throw new Error("A slider image is missing its file.")
        }
        setUploadStatus(`Uploading photo ${index + 1} of ${images.length}…`)
        storagePaths.push(await uploadImage(image.file))
      }

      setUploadStatus("Publishing the new order and removing old photos…")
      const result = await sliderRequest("publish-images", { storagePaths })
      if (result.published !== true) {
        throw new Error("The slider service did not confirm publication.")
      }

      onPublished()
      setUploadStatus("")
      setStatusMessage("The lobby slider has been published.")
      for (const image of images) {
        if (image.file) {
          URL.revokeObjectURL(image.previewUrl)
          objectUrls.current.delete(image.previewUrl)
        }
      }
      if (typeof result.cleanupError === "string" && result.cleanupError) {
        setWarningMessage(result.cleanupError)
      }

      try {
        const currentImages = parseSliderImages(
          await sliderRequest("list-images")
        )
        setImages(makeDraftImages(currentImages))
      } catch (error) {
        setWarningMessage(
          `The slider was published, but its latest order could not be reloaded: ${getErrorMessage(error)}`
        )
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
      setUploadStatus("")
    } finally {
      setIsPublishing(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen || !isPublishing) onOpenChange(nextOpen)
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-6xl overflow-y-auto p-0">
        <DialogHeader className="border-b px-6 py-5 pr-14">
          <DialogTitle className="flex items-center gap-2">
            <ImagePlus aria-hidden="true" className="size-5" />
            Manage lobby slider
          </DialogTitle>
          <DialogDescription>
            Add photos, drag them into the order you want, then publish the
            complete slider.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-6 p-6">
        <Card>
          <CardHeader>
            <CardTitle>Slider photos</CardTitle>
            <CardDescription>
              Publishing replaces the live slider and removes every old object
              from the dedicated slider_pics bucket. Images must be JPG, PNG,
              WebP, GIF, or AVIF and no larger than 10 MB.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
              multiple
              disabled={isPublishing}
              onChange={handleAddImages}
              aria-label="Add slider photos"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                Drag photos to reorder them. Use the arrow buttons for precise
                ordering.
              </p>
              <Badge variant="outline">{images.length} photos</Badge>
            </div>
          </CardContent>
        </Card>

        {errorMessage && (
          <p
            className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            role="alert"
          >
            {errorMessage}
          </p>
        )}
        {warningMessage && (
          <p
            className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            role="alert"
          >
            {warningMessage}
          </p>
        )}
        {statusMessage && (
          <p
            className="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900"
            role="status"
          >
            {statusMessage}
          </p>
        )}
        {uploadStatus && (
          <p className="text-sm text-muted-foreground" role="status">
            {uploadStatus}
          </p>
        )}
        {isLoading ? (
          <p className="text-sm text-muted-foreground" role="status">
            Loading current slider photos…
          </p>
        ) : images.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Add at least one photo to publish the lobby slider.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {images.map((image, index) => (
              <Card
                key={image.key}
                draggable={!isPublishing}
                onDragStart={(event: DragEvent<HTMLDivElement>) => {
                  event.dataTransfer.effectAllowed = "move"
                  event.dataTransfer.setData("text/plain", image.key)
                  setDraggedKey(image.key)
                }}
                onDragOver={(event: DragEvent<HTMLDivElement>) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = "move"
                }}
                onDrop={(event: DragEvent<HTMLDivElement>) => {
                  event.preventDefault()
                  const sourceKey =
                    event.dataTransfer.getData("text/plain") || draggedKey
                  moveImage(sourceKey, image.key)
                  setDraggedKey("")
                }}
                onDragEnd={() => setDraggedKey("")}
                className={`overflow-hidden py-0 ${
                  draggedKey === image.key ? "opacity-50" : ""
                }`}
              >
                <CardContent className="p-0">
                  <img
                    src={image.previewUrl}
                    alt={`Slider photo ${index + 1}`}
                    className="aspect-[3/2] w-full bg-muted object-contain"
                  />
                  <div className="flex items-center gap-2 p-3">
                    <GripVertical
                      aria-hidden="true"
                      className="size-5 shrink-0 text-muted-foreground"
                    />
                    <p className="min-w-0 flex-1 truncate text-sm font-medium">
                      Photo {index + 1}
                      {image.file ? ` · ${image.file.name}` : ""}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`Move photo ${index + 1} up`}
                      disabled={isPublishing || index === 0}
                      onClick={() =>
                        moveImage(image.key, images[index - 1]?.key ?? "")
                      }
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`Move photo ${index + 1} down`}
                      disabled={isPublishing || index === images.length - 1}
                      onClick={() =>
                        moveImage(image.key, images[index + 1]?.key ?? "")
                      }
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`Remove photo ${index + 1}`}
                      disabled={isPublishing}
                      onClick={() => removeImage(image)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="button"
            size="lg"
            disabled={isLoading || isPublishing || images.length === 0}
            onClick={() => void publishSlider()}
          >
            <Send aria-hidden="true" />
            {isPublishing ? "Publishing…" : "Publish slider"}
          </Button>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default SliderManagerDialog
