import { randomUUID } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { SupabaseClient } from "@supabase/supabase-js"
import {
  getAdminSupabaseConfiguration,
  requireAdmin,
  requireAdminOrigin,
} from "./admin-auth.js"
import { RequestError } from "./registration.js"

type VercelRequest = IncomingMessage & { body: unknown }
type VercelResponse = ServerResponse & {
  json: (body: unknown) => VercelResponse
  status: (statusCode: number) => VercelResponse
}

const sliderBucket = "slider_pics"
const maximumImageBytes = 10 * 1024 * 1024
const imageTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
}
const newSliderPathPattern =
  /^slider\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpe?g|png|webp|gif|avif)$/i

function getBody(request: VercelRequest): Record<string, unknown> {
  if (
    typeof request.body !== "object" ||
    request.body === null ||
    Array.isArray(request.body)
  ) {
    throw new RequestError("A JSON request body is required.", 400)
  }
  return request.body as Record<string, unknown>
}

function getText(
  body: Record<string, unknown>,
  key: string,
  maximumLength: number
): string {
  const value = body[key]
  if (typeof value !== "string" || !value.trim()) {
    throw new RequestError(`The ${key} field is required.`, 400)
  }
  const trimmed = value.trim()
  if (trimmed.length > maximumLength) {
    throw new RequestError(`The ${key} field is too long.`, 400)
  }
  return trimmed
}

function getSliderPaths(body: Record<string, unknown>): string[] {
  const value = body.storagePaths
  if (!Array.isArray(value)) {
    throw new RequestError("The slider image order is invalid.", 400)
  }
  const paths: string[] = []
  for (const path of value) {
    if (
      typeof path !== "string" ||
      path.length === 0 ||
      path.length > 512 ||
      path.startsWith("/") ||
      path.includes("\\") ||
      path.split("/").some((part) => part === "" || part === "." || part === "..")
    ) {
      throw new RequestError("The slider image order is invalid.", 400)
    }
    paths.push(path)
  }
  if (new Set(paths).size !== paths.length) {
    throw new RequestError("The slider image order contains duplicates.", 400)
  }
  if (paths.length === 0) {
    throw new RequestError("Publish at least one slider image.", 400)
  }
  return paths
}

async function createUploadUrl(
  body: Record<string, unknown>,
  client: SupabaseClient
) {
  const fileName = getText(body, "fileName", 200)
  const contentType = getText(body, "contentType", 100).toLowerCase()
  const size = body.size
  const extension = fileName.toLowerCase().split(".").pop() ?? ""
  if (
    nameHasPathSeparator(fileName) ||
    typeof size !== "number" ||
    !Number.isInteger(size) ||
    size <= 0 ||
    size > maximumImageBytes ||
    !imageTypes[extension] ||
    imageTypes[extension] !== contentType
  ) {
    throw new RequestError(
      "Choose a JPG, PNG, WebP, GIF, or AVIF image up to 10 MB.",
      400
    )
  }

  const path = `slider/${randomUUID()}.${extension}`
  const { data, error } = await client.storage
    .from(sliderBucket)
    .createSignedUploadUrl(path, { upsert: false })
  if (error) {
    throw new RequestError(
      `Could not prepare the slider image upload: ${error.message}`,
      502
    )
  }
  return { path, token: data.token }
}

function nameHasPathSeparator(value: string) {
  return value.includes("/") || value.includes("\\")
}

async function listSliderImages(client: SupabaseClient) {
  const { data, error } = await client
    .from("slider_images")
    .select("id,storage_path,display_order,is_active")
    .eq("is_active", true)
    .order("display_order", { ascending: true })
  if (error) {
    throw new RequestError(`Could not load slider images: ${error.message}`, 502)
  }
  return { images: data }
}

async function verifySliderObject(
  path: string,
  client: SupabaseClient
) {
  const separator = path.lastIndexOf("/")
  const folder = separator < 0 ? "" : path.slice(0, separator)
  const name = path.slice(separator + 1)
  const { data, error } = await client.storage
    .from(sliderBucket)
    .list(folder, { limit: 100, search: name })
  if (error) {
    throw new RequestError(
      `Could not verify a slider image in storage: ${error.message}`,
      502
    )
  }
  if (!data.some((file) => file.name === name && file.id !== null)) {
    throw new RequestError("A selected slider image is missing from storage.", 400)
  }
}

async function listBucketObjects(
  client: SupabaseClient,
  folder = ""
): Promise<string[]> {
  const objects: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage
      .from(sliderBucket)
      .list(folder, { limit: 1000, offset })
    if (error) {
      throw new RequestError(
        `Could not inspect old slider files: ${error.message}`,
        502
      )
    }

    for (const entry of data) {
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.id === null) {
        objects.push(...(await listBucketObjects(client, path)))
      } else {
        objects.push(path)
      }
    }
    if (data.length < 1000) break
  }
  return objects
}

async function removeOldSliderObjects(
  client: SupabaseClient,
  keepPaths: Set<string>
) {
  const oldPaths = (await listBucketObjects(client)).filter(
    (path) => !keepPaths.has(path)
  )
  for (let offset = 0; offset < oldPaths.length; offset += 100) {
    const { error } = await client.storage
      .from(sliderBucket)
      .remove(oldPaths.slice(offset, offset + 100))
    if (error) {
      throw new RequestError(
        `Could not remove all old slider images: ${error.message}`,
        502
      )
    }
  }
}

async function publishSliderImages(
  body: Record<string, unknown>,
  client: SupabaseClient
) {
  const storagePaths = getSliderPaths(body)
  const { data: currentImages, error: currentError } = await client
    .from("slider_images")
    .select("storage_path")
    .eq("is_active", true)
  if (currentError) {
    throw new RequestError(
      `Could not verify the current slider images: ${currentError.message}`,
      502
    )
  }
  const existingPaths = new Set<string>()
  for (const image of currentImages) {
    if (typeof image.storage_path !== "string") {
      throw new RequestError("The published slider contains an invalid image path.", 502)
    }
    existingPaths.add(image.storage_path)
  }

  for (const path of storagePaths) {
    if (!existingPaths.has(path) && !newSliderPathPattern.test(path)) {
      throw new RequestError("A slider image path is not recognized.", 400)
    }
    await verifySliderObject(path, client)
  }

  const { error } = await client.rpc("publish_slider_images", {
    p_storage_paths: storagePaths,
  })
  if (error) {
    throw new RequestError(
      `Could not publish the slider images: ${error.message}`,
      502
    )
  }

  let cleanupError = ""
  try {
    await removeOldSliderObjects(client, new Set(storagePaths))
  } catch (error) {
    cleanupError =
      error instanceof Error
        ? error.message
        : "Could not remove all old slider images."
  }
  return { published: true, cleanupError }
}

export default async function handler(
  request: VercelRequest,
  response: VercelResponse
) {
  response.setHeader("Cache-Control", "no-store")
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST")
    response.status(405).json({ error: "Method not allowed." })
    return
  }

  try {
    requireAdminOrigin(request)
    const body = getBody(request)
    const action = getText(body, "action", 50)
    const { client } = getAdminSupabaseConfiguration()
    await requireAdmin(request, client)

    let result: unknown
    if (action === "create-upload-url") {
      result = await createUploadUrl(body, client)
    } else if (action === "list-images") {
      result = await listSliderImages(client)
    } else if (action === "publish-images") {
      result = await publishSliderImages(body, client)
    } else {
      throw new RequestError("The slider management action is invalid.", 400)
    }
    response.status(200).json(result)
  } catch (error) {
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    console.error(
      "Slider management request failed.",
      error instanceof Error ? error.name : "UnknownError"
    )
    response.status(500).json({
      error: "The slider could not be updated. Please try again.",
    })
  }
}
