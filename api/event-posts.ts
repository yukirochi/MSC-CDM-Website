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

type PhotoInput = {
  fileName: string
  contentType: string
  caption: string | null
  extension: string
}

type CompletedPhoto = {
  storagePath: string
  caption: string | null
}

type EditablePostFields = {
  title: string
  caption: string | null
  event_date: string | null
  location: string | null
}

const postBucket = "post"
const imageTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
}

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

function getRequiredText(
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

function getOptionalText(
  body: Record<string, unknown>,
  key: string,
  maximumLength: number
): string | null {
  const value = body[key]
  if (value === undefined || value === null) return null
  if (typeof value !== "string") {
    throw new RequestError(`The ${key} field is invalid.`, 400)
  }
  const trimmed = value.trim()
  if (trimmed.length > maximumLength) {
    throw new RequestError(`The ${key} field is too long.`, 400)
  }
  return trimmed || null
}

function getEventDate(body: Record<string, unknown>): string | null {
  const value = getOptionalText(body, "eventDate", 10)
  if (value === null) return null
  const parsedDate = new Date(`${value}T00:00:00.000Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== value
  ) {
    throw new RequestError("The event date is invalid.", 400)
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function getPhotoInputs(body: Record<string, unknown>): PhotoInput[] {
  const value = body.photos
  if (!Array.isArray(value)) {
    throw new RequestError("The selected photos are invalid.", 400)
  }

  return value.map((photo) => {
    if (!isRecord(photo)) {
      throw new RequestError("A selected photo is invalid.", 400)
    }
    const fileName = getRequiredText(photo, "fileName", 200)
    const contentType = getRequiredText(photo, "contentType", 100).toLowerCase()
    const extension = fileName.toLowerCase().split(".").pop() ?? ""
    if (
      fileName.includes("/") ||
      fileName.includes("\\") ||
      !imageTypes[extension] ||
      imageTypes[extension] !== contentType
    ) {
      throw new RequestError(
        "Choose JPG, PNG, WebP, GIF, or AVIF image files.",
        400
      )
    }
    return {
      fileName,
      contentType,
      caption: getOptionalText(photo, "caption", 2000),
      extension,
    }
  })
}

function getPostId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value
    )
  ) {
    throw new RequestError("The post ID is invalid.", 400)
  }
  return value
}

function getCompletedPhotos(
  body: Record<string, unknown>,
  postId: string
): CompletedPhoto[] {
  const value = body.photos
  if (!Array.isArray(value)) {
    throw new RequestError("The uploaded photos are invalid.", 400)
  }

  const pathPattern = new RegExp(
    `^${postId}/[0-9]+_[0-9]+\\.(?:jpe?g|png|webp|gif|avif)$`,
    "i"
  )
  const paths = new Set<string>()
  return value.map((photo) => {
    if (!isRecord(photo)) {
      throw new RequestError("An uploaded photo is invalid.", 400)
    }
    const storagePath = getRequiredText(photo, "storagePath", 512)
    if (
      !pathPattern.test(storagePath) ||
      storagePath.includes("\\") ||
      storagePath.split("/").some((part) => part === "" || part === "." || part === "..") ||
      paths.has(storagePath)
    ) {
      throw new RequestError("An uploaded photo path is invalid.", 400)
    }
    paths.add(storagePath)
    return {
      storagePath,
      caption: getOptionalText(photo, "caption", 2000),
    }
  })
}

function getRequestedNewPhotoPaths(
  body: Record<string, unknown>,
  postId: string
): string[] {
  const paths = body.newStoragePaths
  if (!Array.isArray(paths)) {
    throw new RequestError("The new photo uploads are invalid.", 400)
  }
  return getCompletedPhotos(
    { photos: paths.map((storagePath) => ({ storagePath })) },
    postId
  ).map((photo) => photo.storagePath)
}

async function listPostStoragePaths(
  client: SupabaseClient,
  folder: string
): Promise<string[]> {
  const paths: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage
      .from(postBucket)
      .list(folder, { limit: 1000, offset })
    if (error) {
      throw new RequestError(
        `Could not inspect uploaded post photos: ${error.message}`,
        502
      )
    }

    for (const entry of data) {
      const path = `${folder}/${entry.name}`
      if (entry.id === null) {
        paths.push(...(await listPostStoragePaths(client, path)))
      } else {
        paths.push(path)
      }
    }
    if (data.length < 1000) break
  }
  return paths
}

async function removeStoragePaths(
  client: SupabaseClient,
  paths: string[]
): Promise<void> {
  for (let offset = 0; offset < paths.length; offset += 100) {
    const { error } = await client.storage
      .from(postBucket)
      .remove(paths.slice(offset, offset + 100))
    if (error) {
      throw new RequestError(
        `Could not remove post photos from storage: ${error.message}`,
        502
      )
    }
  }
}

async function cleanIncompletePost(
  client: SupabaseClient,
  postId: string
): Promise<string[]> {
  const failures: string[] = []
  try {
    await removeStoragePaths(client, await listPostStoragePaths(client, postId))
  } catch (error) {
    failures.push(
      error instanceof Error ? error.message : "Could not remove uploaded photos."
    )
  }

  const { error } = await client.from("event_posts").delete().eq("id", postId)
  if (error) failures.push(`Could not remove the incomplete post: ${error.message}`)
  return failures
}

async function beginPost(
  body: Record<string, unknown>,
  client: SupabaseClient,
  authorId: string
) {
  const title = getRequiredText(body, "title", 300)
  const caption = getOptionalText(body, "caption", 10000)
  const eventDate = getEventDate(body)
  const location = getOptionalText(body, "location", 500)
  const photos = getPhotoInputs(body)
  const requestedPostId = randomUUID()
  const createdAt = new Date().toISOString()
  const { data: createdPost, error: insertError } = await client
    .from("event_posts")
    .insert({
      id: requestedPostId,
      created_at: createdAt,
      updated_at: createdAt,
      title,
      caption,
      event_date: eventDate,
      location,
      is_published: false,
      author_id: authorId,
    })
    .select("id")
    .single()
  if (insertError || !createdPost) {
    const reason = insertError?.message ?? "The database returned no post ID."
    throw new RequestError(`Could not create the post: ${reason}`, 502)
  }
  const postId = createdPost.id

  try {
    const uploads = []
    for (let index = 0; index < photos.length; index += 1) {
      const photo = photos[index]
      const path = `${postId}/${Date.now()}_${index + 1}.${photo.extension}`
      const { data, error } = await client.storage
        .from(postBucket)
        .createSignedUploadUrl(path, { upsert: false })
      if (error) {
        throw new RequestError(
          `Could not prepare an upload for ${photo.fileName}: ${error.message}`,
          502
        )
      }
      uploads.push({ path, token: data.token })
    }
    return { postId, uploads }
  } catch (error) {
    const cleanupFailures = await cleanIncompletePost(client, postId)
    if (cleanupFailures.length > 0) {
      const reason =
        error instanceof Error ? error.message : "Could not prepare the post."
      throw new RequestError(
        `${reason} Cleanup also failed: ${cleanupFailures.join("; ")}`,
        502
      )
    }
    throw error
  }
}

async function verifyPostObject(
  client: SupabaseClient,
  postId: string,
  storagePath: string
) {
  const fileName = storagePath.slice(postId.length + 1)
  const { data, error } = await client.storage
    .from(postBucket)
    .list(postId, { limit: 1000, search: fileName })
  if (error) {
    throw new RequestError(
      `Could not verify an uploaded post photo: ${error.message}`,
      502
    )
  }
  if (!data.some((file) => file.name === fileName && file.id !== null)) {
    throw new RequestError("An uploaded post photo is missing from storage.", 400)
  }
}

function getEditablePostFields(
  body: Record<string, unknown>
): EditablePostFields {
  return {
    title: getRequiredText(body, "title", 300),
    caption: getOptionalText(body, "caption", 10000),
    event_date: getEventDate(body),
    location: getOptionalText(body, "location", 500),
  }
}

async function beginPostUpdate(
  body: Record<string, unknown>,
  client: SupabaseClient
) {
  const postId = getPostId(body.postId)
  const { data: post, error: postError } = await client
    .from("event_posts")
    .select("id")
    .eq("id", postId)
    .maybeSingle()
  if (postError) {
    throw new RequestError(`Could not find the post: ${postError.message}`, 502)
  }
  if (!post) throw new RequestError("The post was not found.", 404)

  const photos = getPhotoInputs(body)
  const uploads = []
  for (let index = 0; index < photos.length; index += 1) {
    const photo = photos[index]
    const path = `${postId}/${Date.now()}_${index + 1}.${photo.extension}`
    const { data, error } = await client.storage
      .from(postBucket)
      .createSignedUploadUrl(path, { upsert: false })
    if (error) {
      throw new RequestError(
        `Could not prepare an upload for ${photo.fileName}: ${error.message}`,
        502
      )
    }
    uploads.push({ path, token: data.token })
  }
  return { postId, uploads }
}

async function restorePostAfterFailedUpdate(
  client: SupabaseClient,
  postId: string,
  originalPost: EditablePostFields & { updated_at: string },
  originalPhotos: Array<{
    id: string
    created_at: string
    post_id: string
    storage_path: string
    caption: string | null
    display_order: number
  }>
): Promise<string[]> {
  const failures: string[] = []
  const { error: deletePhotosError } = await client
    .from("event_post_photos")
    .delete()
    .eq("post_id", postId)
  if (deletePhotosError) {
    failures.push(`Could not restore the post photos: ${deletePhotosError.message}`)
  } else if (originalPhotos.length > 0) {
    const { error } = await client
      .from("event_post_photos")
      .insert(originalPhotos)
    if (error) {
      failures.push(`Could not restore the original photos: ${error.message}`)
    }
  }

  const { error: restorePostError } = await client
    .from("event_posts")
    .update({
      ...originalPost,
    })
    .eq("id", postId)
  if (restorePostError) {
    failures.push(`Could not restore the original post: ${restorePostError.message}`)
  }
  return failures
}

async function completePostUpdate(
  body: Record<string, unknown>,
  client: SupabaseClient
) {
  const postId = getPostId(body.postId)
  const newStoragePaths = getRequestedNewPhotoPaths(body, postId)

  try {
    const fields = getEditablePostFields(body)
    const photos = getCompletedPhotos(body, postId)
    return await savePostUpdate(
      postId,
      fields,
      photos,
      newStoragePaths,
      client
    )
  } catch (error) {
    try {
      await removeStoragePaths(client, newStoragePaths)
    } catch (cleanupError) {
      const reason =
        error instanceof Error ? error.message : "Could not update the post."
      const cleanupReason =
        cleanupError instanceof Error
          ? cleanupError.message
          : "Could not remove newly uploaded post photos."
      throw new RequestError(
        `${reason} Upload cleanup also failed: ${cleanupReason}`,
        502
      )
    }
    throw error
  }
}

async function savePostUpdate(
  postId: string,
  fields: EditablePostFields,
  photos: CompletedPhoto[],
  newStoragePaths: string[],
  client: SupabaseClient
) {
  const { data: originalPost, error: postError } = await client
    .from("event_posts")
    .select("title,caption,event_date,location,updated_at,is_published")
    .eq("id", postId)
    .maybeSingle()
  if (postError) {
    throw new RequestError(`Could not find the post: ${postError.message}`, 502)
  }
  if (!originalPost) throw new RequestError("The post was not found.", 404)
  if (!originalPost.is_published) {
    throw new RequestError("Only published posts can be edited.", 409)
  }

  const { data: originalPhotos, error: photosError } = await client
    .from("event_post_photos")
    .select("id,created_at,post_id,storage_path,caption,display_order")
    .eq("post_id", postId)
    .order("display_order", { ascending: true })
  if (photosError) {
    throw new RequestError(`Could not load the post photos: ${photosError.message}`, 502)
  }

  const originalPhotoByPath = new Map(
    originalPhotos.map((photo) => [photo.storage_path, photo])
  )

  const retainedPaths = new Set(photos.map((photo) => photo.storagePath))
  const removedPaths = originalPhotos
    .filter((photo) => !retainedPaths.has(photo.storage_path))
    .map((photo) => photo.storage_path)
  const newPaths = photos
    .filter((photo) => !originalPhotoByPath.has(photo.storagePath))
    .map((photo) => photo.storagePath)
  const requestedNewPathSet = new Set(newStoragePaths)
  if (
    newStoragePaths.length !== newPaths.length ||
    newPaths.some((path) => !requestedNewPathSet.has(path)) ||
    newStoragePaths.some((path) => originalPhotoByPath.has(path))
  ) {
    throw new RequestError("The new photo upload list does not match the post.", 400)
  }
  for (const path of newPaths) {
    await verifyPostObject(client, postId, path)
  }
  const createdAt = new Date().toISOString()
  const updatedPhotos = photos.map((photo, displayOrder) => {
    const originalPhoto = originalPhotoByPath.get(photo.storagePath)
    return {
      id: originalPhoto?.id ?? randomUUID(),
      created_at: originalPhoto?.created_at ?? createdAt,
      post_id: postId,
      storage_path: photo.storagePath,
      caption: photo.caption,
      display_order: displayOrder,
    }
  })

  try {
    const { error: updatePostError } = await client
      .from("event_posts")
      .update({ ...fields, updated_at: createdAt })
      .eq("id", postId)
    if (updatePostError) {
      throw new RequestError(
        `Could not update the post: ${updatePostError.message}`,
        502
      )
    }

    const { error: deletePhotosError } = await client
      .from("event_post_photos")
      .delete()
      .eq("post_id", postId)
    if (deletePhotosError) {
      throw new RequestError(
        `Could not update the post photos: ${deletePhotosError.message}`,
        502
      )
    }

    if (updatedPhotos.length > 0) {
      const { error } = await client
        .from("event_post_photos")
        .insert(updatedPhotos)
      if (error) {
        throw new RequestError(
          `Could not save the updated post photos: ${error.message}`,
          502
        )
      }
    }
  } catch (error) {
    const rollbackFailures = await restorePostAfterFailedUpdate(
      client,
      postId,
      {
        title: originalPost.title,
        caption: originalPost.caption,
        event_date: originalPost.event_date,
        location: originalPost.location,
        updated_at: originalPost.updated_at,
      },
      originalPhotos
    )
    const reason =
      error instanceof Error ? error.message : "Could not update the post."
    if (rollbackFailures.length > 0) {
      throw new RequestError(
        `${reason} Rollback also failed: ${rollbackFailures.join("; ")}`,
        502
      )
    }
    throw error
  }

  let cleanupError = ""
  try {
    await removeStoragePaths(client, removedPaths)
  } catch (error) {
    cleanupError =
      error instanceof Error
        ? error.message
        : "Could not remove photos no longer used by this post."
  }
  return { updated: true, cleanupError }
}

async function abortPostUpdate(
  body: Record<string, unknown>,
  client: SupabaseClient
) {
  const postId = getPostId(body.postId)
  const photos = getCompletedPhotos(body, postId)
  await removeStoragePaths(
    client,
    photos.map((photo) => photo.storagePath)
  )
  return { aborted: true }
}

async function completePost(
  body: Record<string, unknown>,
  client: SupabaseClient,
  authorId: string
) {
  const postId = getPostId(body.postId)
  const photos = getCompletedPhotos(body, postId)
  const { data: post, error: postError } = await client
    .from("event_posts")
    .select("id,author_id,is_published")
    .eq("id", postId)
    .maybeSingle()
  if (postError) {
    throw new RequestError(`Could not verify the post: ${postError.message}`, 502)
  }
  if (!post) throw new RequestError("The post was not found.", 404)
  if (post.author_id !== authorId) {
    throw new RequestError("You cannot publish this post.", 403)
  }
  if (post.is_published) {
    throw new RequestError("This post has already been published.", 409)
  }

  try {
    for (const photo of photos) {
      await verifyPostObject(client, postId, photo.storagePath)
    }

    if (photos.length > 0) {
      const createdAt = new Date().toISOString()
      const { error } = await client.from("event_post_photos").insert(
        photos.map((photo, displayOrder) => ({
          id: randomUUID(),
          created_at: createdAt,
          post_id: postId,
          storage_path: photo.storagePath,
          caption: photo.caption,
          display_order: displayOrder,
        }))
      )
      if (error) {
        throw new RequestError(
          `Could not save post photos: ${error.message}`,
          502
        )
      }
    }

    const { data: publishedPost, error: publishError } = await client
      .from("event_posts")
      .update({ is_published: true, updated_at: new Date().toISOString() })
      .eq("id", postId)
      .eq("is_published", false)
      .select("id")
      .maybeSingle()
    if (publishError) {
      throw new RequestError(
        `Could not publish the post: ${publishError.message}`,
        502
      )
    }
    if (!publishedPost) {
      throw new RequestError("The post could not be published.", 409)
    }
    return { published: true }
  } catch (error) {
    const cleanupFailures = await cleanIncompletePost(client, postId)
    if (cleanupFailures.length > 0) {
      const reason =
        error instanceof Error ? error.message : "Could not publish the post."
      throw new RequestError(
        `${reason} Cleanup also failed: ${cleanupFailures.join("; ")}`,
        502
      )
    }
    throw error
  }
}

async function abortPost(
  body: Record<string, unknown>,
  client: SupabaseClient,
  authorId: string
) {
  const postId = getPostId(body.postId)
  const { data: post, error } = await client
    .from("event_posts")
    .select("author_id,is_published")
    .eq("id", postId)
    .maybeSingle()
  if (error) {
    throw new RequestError(`Could not verify the post: ${error.message}`, 502)
  }
  if (!post) return { aborted: true }
  if (post.author_id !== authorId) {
    throw new RequestError("You cannot remove this incomplete post.", 403)
  }
  if (post.is_published) {
    throw new RequestError("A published post cannot be rolled back.", 409)
  }

  const cleanupFailures = await cleanIncompletePost(client, postId)
  if (cleanupFailures.length > 0) {
    throw new RequestError(cleanupFailures.join("; "), 502)
  }
  return { aborted: true }
}

async function deletePost(body: Record<string, unknown>, client: SupabaseClient) {
  const postId = getPostId(body.postId)
  const { data: post, error: postError } = await client
    .from("event_posts")
    .select("id")
    .eq("id", postId)
    .maybeSingle()
  if (postError) {
    throw new RequestError(`Could not find the post: ${postError.message}`, 502)
  }
  if (!post) throw new RequestError("The post was not found.", 404)

  const { data: photos, error: photosError } = await client
    .from("event_post_photos")
    .select("storage_path")
    .eq("post_id", postId)
  if (photosError) {
    throw new RequestError(
      `Could not load the post photos: ${photosError.message}`,
      502
    )
  }
  const paths = photos.map((photo) => photo.storage_path)
  await removeStoragePaths(client, paths)

  const { error: deleteError } = await client
    .from("event_posts")
    .delete()
    .eq("id", postId)
  if (deleteError) {
    throw new RequestError(
      `Post photos were removed, but the post could not be deleted: ${deleteError.message}`,
      502
    )
  }
  return { deleted: true }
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
    const action = getRequiredText(body, "action", 50)
    const { client } = getAdminSupabaseConfiguration()
    const adminId = await requireAdmin(request, client)
    let result: unknown

    if (action === "begin-create") {
      result = await beginPost(body, client, adminId)
    } else if (action === "complete-create") {
      result = await completePost(body, client, adminId)
    } else if (action === "abort-create") {
      result = await abortPost(body, client, adminId)
    } else if (action === "begin-update") {
      result = await beginPostUpdate(body, client)
    } else if (action === "complete-update") {
      result = await completePostUpdate(body, client)
    } else if (action === "abort-update") {
      result = await abortPostUpdate(body, client)
    } else if (action === "delete-post") {
      result = await deletePost(body, client)
    } else {
      throw new RequestError("The event post action is invalid.", 400)
    }

    response.status(200).json(result)
  } catch (error) {
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    console.error(
      "Event post request failed.",
      error instanceof Error ? error.name : "UnknownError"
    )
    response.status(500).json({
      error: "The event post could not be updated. Please try again.",
    })
  }
}
