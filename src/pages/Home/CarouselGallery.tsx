import { useEffect, useState } from "react"
import { Settings2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Carousel,
  type CarouselApi,
  CarouselContent,
  CarouselItem,
} from "@/components/ui/carousel"
import { getSupabaseClient } from "@/lib/supabase"

type SliderImage = {
  id: string
  storage_path: string
  display_order: number
  publicUrl: string
}

function CarouselGallery({
  isAdmin,
  onManageClick,
}: {
  isAdmin: boolean
  onManageClick: () => void
}) {
  const [api, setApi] = useState<CarouselApi>()
  const [current, setCurrent] = useState(0)
  const [images, setImages] = useState<SliderImage[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState("")

  useEffect(() => {
    let active = true

    async function loadSliderImages() {
      try {
        const supabase = getSupabaseClient()
        const { data, error } = await supabase
          .from("slider_images")
          .select("id,storage_path,display_order")
          .eq("is_active", true)
          .order("display_order", { ascending: true })
        if (error) throw error

        const publishedImages = data.map((image) => ({
          ...image,
          publicUrl: supabase.storage
            .from("slider_pics")
            .getPublicUrl(image.storage_path).data.publicUrl,
        }))
        if (active) setImages(publishedImages)
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Could not load the published slider images."
          )
        }
      } finally {
        if (active) setIsLoading(false)
      }
    }

    void loadSliderImages()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!api) return

    const updateCurrent = () =>
      setCurrent(Math.min(api.selectedScrollSnap(), images.length - 1))
    updateCurrent()
    api.on("select", updateCurrent)
    api.on("reInit", updateCurrent)

    return () => {
      api.off("select", updateCurrent)
      api.off("reInit", updateCurrent)
    }
  }, [api, images.length])

  return (
    <div className="relative w-full max-w-7xl">
      {isAdmin && (
        <Button
          type="button"
          variant="outline"
          className="absolute right-5 top-5 z-20 bg-background/95 shadow-sm"
          onClick={onManageClick}
        >
          <Settings2 aria-hidden="true" />
          Manage slider
        </Button>
      )}
      {isLoading || errorMessage || images.length === 0 ? (
        <Card className="overflow-hidden py-0">
          <CardContent className="flex aspect-[3/2] items-center justify-center bg-muted px-16 text-center sm:aspect-[2.35/1]">
            <p
              className="max-w-xl text-sm text-muted-foreground"
              role={errorMessage ? "alert" : "status"}
            >
              {isLoading
                ? "Loading community photos…"
                : errorMessage
                  ? `Could not load slider photos: ${errorMessage}`
                  : "No community photos have been published yet."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Carousel className="w-full" opts={{ loop: true }} setApi={setApi}>
          <CarouselContent>
            {images.map((image, index) => (
              <CarouselItem key={image.id}>
                <div className="p-1">
                  <Card className="overflow-hidden py-0">
                    <CardContent className="flex aspect-[3/2] items-center justify-center overflow-hidden bg-muted p-0 sm:aspect-[2.35/1]">
                      <img
                        src={image.publicUrl}
                        alt={`Community gallery image ${index + 1}`}
                        className="h-full w-full object-contain"
                      />
                    </CardContent>
                  </Card>
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>
          {images.length > 1 && (
            <div
              role="group"
              aria-label="Carousel navigation"
              className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0"
            >
              {images.map((image, index) => (
                <button
                  key={image.id}
                  type="button"
                  aria-label={`Go to image ${index + 1}`}
                  aria-pressed={current === index}
                  onClick={() => api?.scrollTo(index)}
                  className="flex size-6 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={`size-2.5 rounded-full border border-background transition-colors ${
                      current === index
                        ? "bg-primary"
                        : "bg-background/70 hover:bg-background"
                    }`}
                  />
                </button>
              ))}
            </div>
          )}
        </Carousel>
      )}
    </div>
  )
}

export default CarouselGallery
