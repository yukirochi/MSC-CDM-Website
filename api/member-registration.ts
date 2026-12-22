import type { SupabaseClient } from "@supabase/supabase-js"
import { randomUUID } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import {
  getAdminSupabaseConfiguration,
  requireAdminRole,
  requireAdminOrigin,
} from "./admin-auth.js"
import { verifySuperAccountAccessToken } from "./super-account-access.js"
import {
  authorizeMemberRegistration,
  createApplicationPermit,
  requireApplicationPermit,
  RequestError,
} from "./registration.js"

type VercelRequest = IncomingMessage & { body: unknown }
type VercelResponse = ServerResponse & {
  json: (body: unknown) => VercelResponse
  status: (statusCode: number) => VercelResponse
}

type SupabaseConfiguration = {
  url: string
  anonKey: string
  serviceRoleKey: string
  client: SupabaseClient
}

const storageBucket = "application-documents"
const maximumUploadBytes = 10 * 1024 * 1024
const userIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const allowedImageExtensions = "png|jpe?g|gif|webp|bmp|heic|avif"

function getSupabaseConfiguration(): SupabaseConfiguration {
  const anonKey = process.env.SUPABASE_ANON_KEY
  if (!anonKey) {
    throw new RequestError(
      "Supabase registration is not configured. Contact the site administrator.",
      503
    )
  }

  const { url, serviceRoleKey, client } = getAdminSupabaseConfiguration()
  return { url, anonKey, serviceRoleKey, client }
}

function requireSupabasePrivacyApproval() {
  if (process.env.SUPABASE_PRIVACY_NOTICE_APPROVED !== "true") {
    throw new RequestError(
      "Supabase registration is awaiting privacy notice approval.",
      503
    )
  }
}

async function requireApplicantAuthUser(
  userId: string,
  config: SupabaseConfiguration
) {
  const { data, error } = await config.client.auth.admin.getUserById(userId)
  if (error) {
    if (error.status === 404) {
      throw new RequestError("The applicant account was not found.", 404)
    }
    throw new RequestError("Could not verify the applicant account.", 502)
  }
  if (!data.user) {
    throw new RequestError("The applicant account was not found.", 404)
  }
}

function getBodyUserId(body: Record<string, unknown>): string {
  const userId = getText(body, "userId", 36)
  if (!userIdPattern.test(userId)) {
    throw new RequestError("The Supabase user ID is invalid.", 400)
  }
  return userId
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

function getRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

async function getResponsePayload(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

function getServiceError(payload: unknown): string | undefined {
  const record = getRecord(payload)
  const message =
    record?.msg ?? record?.message ?? record?.error_description ?? record?.error
  return typeof message === "string" && message.length <= 240
    ? message
    : undefined
}

function getSafeUnexpectedErrorDetails(error: unknown) {
  if (!(error instanceof Error)) {
    return { errorName: "UnknownError", errorMessage: "Unknown error" }
  }

  const errorMessage = error.message
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted URL]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted email]")
    .replace(/\b(?:Bearer\s+)?[A-Za-z0-9._~+/-]{32,}={0,2}\b/g, "[redacted]")
    .replace(/\b(password|secret|token|apikey)\s*[:=]\s*[^,\s]+/gi, "$1=[redacted]")
    .slice(0, 300)

  return { errorName: error.name, errorMessage }
}

function getOptionalText(
  body: Record<string, unknown>,
  key: string,
  maximumLength: number
): string {
  const value = body[key]
  if (value === undefined || value === null || value === "") return ""
  if (typeof value !== "string" || value.trim().length > maximumLength) {
    throw new RequestError(`The ${key} field is invalid.`, 400)
  }
  return value.trim()
}

function getStringList(
  body: Record<string, unknown>,
  key: string,
  maximumItems: number
): string[] {
  const value = body[key]
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string" && item.trim().length <= 200) ||
    value.length > maximumItems
  ) {
    throw new RequestError(`The ${key} selection is invalid.`, 400)
  }
  return value.map((item) => item.trim()).filter(Boolean)
}

function getHttpsUrl(
  body: Record<string, unknown>,
  key: string,
  required = false
): string {
  const value = required
    ? getText(body, key, 2000)
    : getOptionalText(body, key, 2000)
  if (!value) return ""
  try {
    if (new URL(value).protocol !== "https:") throw new Error()
  } catch {
    throw new RequestError(`The ${key} field must be a valid HTTPS URL.`, 400)
  }
  return value
}

function getSubmissionId(body: Record<string, unknown>): string {
  const submissionId = getText(body, "submissionId", 36)
  if (!userIdPattern.test(submissionId)) {
    throw new RequestError("The submission ID is invalid.", 400)
  }
  return submissionId
}

type StoragePaths = {
  cv: string
  ovrf: string
  letter: string
}

function getStoragePaths(
  value: unknown,
  userId: string
): StoragePaths {
  const files = getRecord(value)
  if (!files) {
    throw new RequestError("All required documents must be uploaded.", 400)
  }
  if (
    typeof files.cv !== "string" ||
    typeof files.ovrf !== "string" ||
    typeof files.letter !== "string"
  ) {
    throw new RequestError("All required documents must be uploaded.", 400)
  }

  const paths = {
    cv: files.cv,
    ovrf: files.ovrf,
    letter: files.letter,
  }
  const valid = [
    new RegExp(`^${userId}/cv_\\d+\\.pdf$`, "i").test(paths.cv),
    new RegExp(
      `^${userId}/ovrf_\\d+\\.(${allowedImageExtensions})$`,
      "i"
    ).test(paths.ovrf),
    new RegExp(
      `^${userId}/letter_\\d+\\.(pdf|${allowedImageExtensions})$`,
      "i"
    ).test(paths.letter),
  ]
  if (valid.some((pathValid) => !pathValid)) {
    throw new RequestError("The uploaded document paths are invalid.", 400)
  }
  return paths
}

function getPartialStoragePaths(
  value: unknown,
  userId: string
): string[] {
  const files = getRecord(value)
  if (!files) return []

  const patterns = {
    cv: new RegExp(`^${userId}/cv_\\d+\\.pdf$`, "i"),
    ovrf: new RegExp(
      `^${userId}/ovrf_\\d+\\.(${allowedImageExtensions})$`,
      "i"
    ),
    letter: new RegExp(
      `^${userId}/letter_\\d+\\.(pdf|${allowedImageExtensions})$`,
      "i"
    ),
  }
  const paths: string[] = []
  for (const kind of ["cv", "ovrf", "letter"] as const) {
    const path = files[kind]
    if (path === undefined) continue
    if (typeof path !== "string" || !patterns[kind].test(path)) {
      throw new RequestError("The uploaded document paths are invalid.", 400)
    }
    paths.push(path)
  }
  return paths
}

function validateUploadMetadata(
  kind: unknown,
  nameValue: unknown,
  mimeTypeValue: unknown,
  sizeValue: unknown
) {
  if (kind !== "cv" && kind !== "ovrf" && kind !== "letter") {
    throw new RequestError("The document type is invalid.", 400)
  }
  const name = getText({ name: nameValue }, "name", 160)
  const mimeType = getText({ mimeType: mimeTypeValue }, "mimeType", 120)
  if (
    name.includes("/") ||
    name.includes("\\") ||
    typeof sizeValue !== "number" ||
    !Number.isInteger(sizeValue) ||
    sizeValue <= 0 ||
    sizeValue > maximumUploadBytes
  ) {
    throw new RequestError("The selected file is invalid or too large.", 400)
  }

  const extension = name.toLowerCase().split(".").pop()
  if (!extension) {
    throw new RequestError("The selected file type is invalid.", 400)
  }
  const isPdf = extension === "pdf" &&
    (mimeType === "application/pdf" || mimeType === "application/octet-stream")
  const isImage =
    typeof extension === "string" &&
    new RegExp(`^(?:${allowedImageExtensions})$`, "i").test(extension) &&
    mimeType.startsWith("image/")
  if (
    (kind === "cv" && !isPdf) ||
    (kind === "ovrf" && !isImage) ||
    (kind === "letter" && !isPdf && !isImage)
  ) {
    throw new RequestError("The selected file type is not allowed.", 400)
  }
  return { kind, extension }
}

async function createUploadUrl(
  body: Record<string, unknown>,
  config: SupabaseConfiguration
) {
  requireSupabasePrivacyApproval()
  const userId = getBodyUserId(body)
  const submissionId = getSubmissionId(body)
  requireApplicationPermit(body, userId, submissionId)
  await requireApplicantAuthUser(userId, config)

  const { kind, extension } = validateUploadMetadata(
    body.kind,
    body.name,
    body.mimeType,
    body.size
  )
  const path = `${userId}/${kind}_${Date.now()}.${extension}`
  const { data, error } = await config.client.storage
    .from(storageBucket)
    .createSignedUploadUrl(path, { upsert: false })
  if (error) {
    throw new RequestError(
      `Could not prepare the private ${kind} upload: ${error.message}`,
      502
    )
  }
  return { path, token: data.token }
}

async function removeStorageFiles(
  paths: string[],
  config: SupabaseConfiguration
) {
  if (paths.length === 0) return
  const { error } = await config.client.storage
    .from(storageBucket)
    .remove(paths)
  if (error) {
    throw new RequestError(
      `Supabase Storage cleanup failed: ${error.message}`,
      502
    )
  }
}

async function verifyStorageFiles(
  paths: StoragePaths,
  userId: string,
  config: SupabaseConfiguration
) {
  for (const path of Object.values(paths)) {
    const fileName = path.slice(userId.length + 1)
    const { data, error } = await config.client.storage
      .from(storageBucket)
      .list(userId, { limit: 100, search: fileName })
    if (error) {
      throw new RequestError(
        `Could not verify uploaded documents in Supabase Storage: ${error.message}`,
        502
      )
    }
    if (!data.some((file) => file.name === fileName)) {
      throw new RequestError("A required document was not uploaded.", 400)
    }
  }
}

function getApplicationRecord(
  body: Record<string, unknown>,
  userId: string,
  submissionId: string,
  files: StoragePaths
) {
  if (body.privacyConsent !== true) {
    throw new RequestError("Privacy consent is required.", 400)
  }
  const fullName = getText(body, "fullName", 200)
  const personalEmail = getText(body, "personalEmail", 320).toLowerCase()
  const studentId = getText(body, "studentId", 8)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personalEmail)) {
    throw new RequestError("Enter a valid personal email address.", 400)
  }
  if (!/^\d{2}-\d{5}$/.test(studentId)) {
    throw new RequestError("Enter a valid student ID in 00-00000 format.", 400)
  }

  const dateOfBirth = getText(body, "dateOfBirth", 10)
  const parsedBirthDate = new Date(`${dateOfBirth}T00:00:00.000Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) ||
    Number.isNaN(parsedBirthDate.getTime()) ||
    parsedBirthDate.toISOString().slice(0, 10) !== dateOfBirth ||
    parsedBirthDate.getTime() > Date.now()
  ) {
    throw new RequestError("The date of birth is invalid.", 400)
  }

  const graduationYearText = getText(body, "graduationYear", 4)
  const graduationYear = Number(graduationYearText)
  if (
    !/^\d{4}$/.test(graduationYearText) ||
    graduationYear < new Date().getFullYear()
  ) {
    throw new RequestError("The expected graduation year is invalid.", 400)
  }

  const interestAreas = getStringList(body, "interestAreas", 20)
  const microsoftTools = getStringList(body, "microsoftTools", 20)
  const activities = getStringList(body, "activities", 20)
  const committees = getStringList(body, "committees", 20)
  const availability = getStringList(body, "availability", 20)
  const membershipAgreements = getStringList(body, "membershipAgreements", 10)
  if (
    !interestAreas.length ||
    !microsoftTools.length ||
    !activities.length ||
    !committees.length ||
    !availability.length ||
    !membershipAgreements.length
  ) {
    throw new RequestError("Complete all required selections.", 400)
  }

  const schoolEmail = getOptionalText(body, "schoolEmail", 320).toLowerCase()
  if (schoolEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(schoolEmail)) {
    throw new RequestError("Enter a valid school email address.", 400)
  }

  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date())
  const dateValues = Object.fromEntries(
    dateParts.map(({ type, value }) => [type, value])
  )

  return {
    submission_id: submissionId,
    user_id: userId,
    full_name: fullName,
    preferred_name: getOptionalText(body, "preferredName", 120),
    personal_email: personalEmail,
    school_email: schoolEmail,
    mobile_number: getText(body, "mobileNumber", 60),
    facebook_link: getHttpsUrl(body, "facebookLink", true),
    home_address: getText(body, "homeAddress", 1000),
    date_of_birth: dateOfBirth,
    emergency_contact: getOptionalText(body, "emergencyContact", 100),
    student_id: studentId,
    program: getText(body, "program", 120),
    year_level: getText(body, "yearLevel", 40),
    section: getText(body, "section", 80),
    section_other: getOptionalText(body, "sectionOther", 100),
    graduation_year: graduationYear,
    skill_level: getText(body, "skillLevel", 40),
    interest_areas: interestAreas,
    microsoft_tools: microsoftTools,
    github_username: getOptionalText(body, "githubUsername", 100),
    portfolio_link: getHttpsUrl(body, "portfolioLink"),
    previous_community: getOptionalText(body, "previousCommunity", 2000),
    motivation: getText(body, "whyJoin", 5000),
    learning_goals: getText(body, "learningGoals", 3000),
    contribution: getText(body, "contribution", 3000),
    activities,
    committees,
    availability,
    membership_agreements: membershipAgreements,
    cv_path: files.cv,
    ovrf_path: files.ovrf,
    letter_of_intent_path: files.letter,
    privacy_consent: true,
    signature: getText(body, "signature", 200),
    consent_date: `${dateValues.year}-${dateValues.month}-${dateValues.day}`,
  }
}

async function submitApplication(
  body: Record<string, unknown>,
  config: SupabaseConfiguration
) {
  requireSupabasePrivacyApproval()
  const userId = getBodyUserId(body)
  const submissionId = getSubmissionId(body)
  requireApplicationPermit(body, userId, submissionId)
  await requireApplicantAuthUser(userId, config)
  const files = getStoragePaths(body.files, userId)
  const record = getApplicationRecord(body, userId, submissionId, files)

  try {
    await verifyStorageFiles(files, userId, config)
  } catch (error) {
    try {
      await removeStorageFiles(Object.values(files), config)
    } catch (cleanupError) {
      console.error("Supabase upload verification cleanup failed.", {
        errorName:
          cleanupError instanceof Error ? cleanupError.name : "UnknownError",
      })
    }
    throw error
  }

  const { data, error } = await config.client
    .schema("users")
    .from("registration_applications")
    .insert(record)
    .select("id, submission_id")
    .single()
  if (error) {
    try {
      await removeStorageFiles(Object.values(files), config)
    } catch (cleanupError) {
      console.error("Supabase application insert cleanup failed.", {
        errorName:
          cleanupError instanceof Error ? cleanupError.name : "UnknownError",
      })
      throw new RequestError(
        "The application could not be saved and uploaded files could not be cleaned up. Contact the site administrator.",
        502
      )
    }
    throw new RequestError(
      `The Supabase application could not be saved: ${error.message}`,
      502
    )
  }
  return { applicationId: data.id, submissionId: data.submission_id }
}

function getAuthUserId(payload: unknown): string {
  const payloadRecord = getRecord(payload)
  const user = getRecord(payloadRecord?.user) ?? payloadRecord
  const id = user?.id
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) {
    throw new RequestError("Supabase did not return a valid account ID.", 502)
  }
  if (Array.isArray(user?.identities) && user.identities.length === 0) {
    throw new RequestError(
      "An account with this email may already exist.",
      409
    )
  }
  return id
}

async function deleteSupabaseUser(
  userId: string,
  config: SupabaseConfiguration
) {
  const { error } = await config.client.auth.admin.deleteUser(userId)
  if (error) {
    throw new RequestError(
      "The temporary Supabase account could not be removed.",
      502
    )
  }
}

async function rollbackApplicant(
  body: Record<string, unknown>,
  config: SupabaseConfiguration
) {
  const userId = getBodyUserId(body)
  const submissionId = getSubmissionId(body)
  requireApplicationPermit(body, userId, submissionId)
  const storagePaths = getPartialStoragePaths(body.files, userId)
  const failures: string[] = []

  const { data: removedApplication, error: removalError } = await config.client
    .schema("users")
    .from("registration_applications")
    .delete()
    .eq("submission_id", submissionId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("submission_id")
    .maybeSingle()
  if (removalError) {
    throw new RequestError(
      "Could not safely roll back the registration application.",
      502
    )
  }
  if (!removedApplication) {
    const { data: existingApplication, error: lookupError } = await config.client
      .schema("users")
      .from("registration_applications")
      .select("status")
      .eq("submission_id", submissionId)
      .eq("user_id", userId)
      .maybeSingle()
    if (lookupError) {
      throw new RequestError(
        "Could not verify the registration application status.",
        502
      )
    }
    if (existingApplication?.status === "approved") {
      throw new RequestError(
        "This application was approved before cleanup could finish. Contact the site administrator.",
        409
      )
    }
  }

  try {
    await removeStorageFiles(storagePaths, config)
  } catch {
    failures.push("uploaded files")
  }

  try {
    await deleteSupabaseUser(userId, config)
  } catch {
    failures.push("authentication account")
  }

  if (failures.length) {
    throw new RequestError(
      `Could not remove the temporary ${failures.join(", ")}.`,
      502
    )
  }
  return { deleted: true }
}

async function createApplicantAccount(
  body: Record<string, unknown>,
  config: SupabaseConfiguration
) {
  requireSupabasePrivacyApproval()

  getText(body, "full_name", 200)
  const email = getText(body, "email", 320).toLowerCase()
  const studentId = getText(body, "student_id", 8)
  const submissionId = getSubmissionId(body)
  const password = body.password
  if (typeof password !== "string" || password.length === 0) {
    throw new RequestError("The password field is required.", 400)
  }
  if (password.length > 128) {
    throw new RequestError("Password is too long.", 400)
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestError("Enter a valid email address.", 400)
  }
  if (!/^\d{2}-\d{5}$/.test(studentId)) {
    throw new RequestError("Enter a valid student ID in 00-00000 format.", 400)
  }
  if (password.length < 8) {
    throw new RequestError("Password must be at least 8 characters.", 400)
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new RequestError("Password must be no longer than 72 bytes.", 400)
  }

  const signupResponse = await fetch(`${config.url}/auth/v1/signup`, {
    method: "POST",
    headers: {
      apikey: config.anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  })
  const signupPayload = await getResponsePayload(signupResponse)
  if (!signupResponse.ok) {
    throw new RequestError(
      getServiceError(signupPayload) ??
        "Supabase Auth rejected the account registration.",
      signupResponse.status < 500 ? signupResponse.status : 502
    )
  }

  const userId = getAuthUserId(signupPayload)
  return {
    userId,
    applicationPermit: createApplicationPermit(userId, submissionId),
  }
}

async function createPendingAdminAccount(
  body: Record<string, unknown>,
  config: SupabaseConfiguration
) {
  const fullName = getText(body, "fullName", 200)
  const email = getText(body, "email", 320).toLowerCase()
  const studentId = getText(body, "studentId", 8)
  const password = body.password
  if (typeof password !== "string" || password.length === 0) {
    throw new RequestError("The password field is required.", 400)
  }
  if (password.length > 128) {
    throw new RequestError("Password is too long.", 400)
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestError("Enter a valid email address.", 400)
  }
  if (!/^\d{2}-\d{5}$/.test(studentId)) {
    throw new RequestError("Enter a valid student ID in 00-00000 format.", 400)
  }
  if (password.length < 8) {
    throw new RequestError("Password must be at least 8 characters.", 400)
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new RequestError("Password must be no longer than 72 bytes.", 400)
  }

  const { data: authData, error: authError } =
    await config.client.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
  if (authError || !authData.user) {
    throw new RequestError(
      authError?.message ??
        "Supabase Auth could not create the administrator account.",
      authError?.status && authError.status < 500 ? authError.status : 502
    )
  }

  const userId = authData.user.id
  const { error: memberError } = await config.client
    .schema("users")
    .from("members")
    .insert({
      id: userId,
      full_name: fullName,
      student_id: studentId,
      email,
      role: "pending_admin",
    })
  if (memberError) {
    try {
      await deleteSupabaseUser(userId, config)
    } catch {
      throw new RequestError(
        `The account was created, but its member profile could not be saved: ${memberError.message}`,
        502
      )
    }
    throw new RequestError(
      `Could not save the administrator profile: ${memberError.message}`,
      502
    )
  }

  return { pendingAdmin: true }
}

async function listPendingApplications(
  config: SupabaseConfiguration,
  adminUserId: string
) {
  const { data, error } = await config.client
    .schema("users")
    .from("registration_applications")
    .select(
      "submission_id,user_id,full_name,preferred_name,personal_email,school_email,mobile_number,student_id,program,year_level,section,graduation_year,skill_level,interest_areas,microsoft_tools,github_username,portfolio_link,previous_community,motivation,learning_goals,contribution,activities,committees,availability,status"
    )
    .eq("status", "pending")
    .neq("user_id", adminUserId)
    .order("consent_date", { ascending: false })
  if (error) {
    throw new RequestError(
      `Could not load registration applications: ${error.message}`,
      502
    )
  }
  return { applications: data }
}

async function listMembers(
  config: SupabaseConfiguration,
  canManageAdmins: boolean
) {
  const { data: applications, error: applicationsError } =
    await config.client
      .schema("users")
      .from("registration_applications")
      .select("user_id,program,year_level")
      .eq("status", "approved")
  if (applicationsError) {
    throw new RequestError(
      `Could not load approved member details: ${applicationsError.message}`,
      502
    )
  }

  let membersQuery = config.client
    .schema("users")
    .from("members")
    .select("id,full_name,email,role")
    .in("role", ["member", "admin"])
    .order("full_name", { ascending: true })
  if (!canManageAdmins) {
    membersQuery = membersQuery.eq("role", "member")
  }
  const { data: members, error: membersError } = await membersQuery
  if (membersError) {
    throw new RequestError(
      `Could not load members: ${membersError.message}`,
      502
    )
  }

  const detailsByUserId = new Map(
    applications.map((application) => [
      application.user_id,
      {
        course:
          typeof application.program === "string" ? application.program : "",
        year:
          typeof application.year_level === "string"
            ? application.year_level
            : "",
      },
    ])
  )

  return {
    canManageAdmins,
    members: members.map((member) => {
      const details = detailsByUserId.get(member.id)
      return {
        id: member.id,
        full_name: member.full_name,
        email: member.email,
        role: member.role,
        course: details?.course ?? "",
        year: details?.year ?? "",
      }
    }),
  }
}

async function changeMemberRole(
  body: Record<string, unknown>,
  config: SupabaseConfiguration,
  canManageAdmins: boolean,
  targetRole: "admin" | "member"
) {
  if (!canManageAdmins) {
    throw new RequestError(
      "Only a super account can change administrator roles.",
      403
    )
  }
  const memberId = getBodyUserId(body)
  if (targetRole === "member") {
    const { error } = await config.client.rpc("demote_admin_to_member", {
      p_member_id: memberId,
    })
    if (error) {
      if (error.code === "P0002") {
        throw new RequestError(
          "This administrator was not found or is no longer an administrator.",
          409
        )
      }
      throw new RequestError(
        `Could not change this member role: ${error.message}`,
        502
      )
    }
    return { changed: true }
  }

  const { data: application, error: applicationError } = await config.client
    .schema("users")
    .from("registration_applications")
    .select("user_id")
    .eq("user_id", memberId)
    .eq("status", "approved")
    .maybeSingle()
  if (applicationError) {
    throw new RequestError(
      `Could not verify the member: ${applicationError.message}`,
      502
    )
  }
  if (!application) {
    throw new RequestError("The approved member was not found.", 404)
  }

  const { data: member, error } = await config.client
    .schema("users")
    .from("members")
    .update({ role: targetRole })
    .eq("id", memberId)
    .eq("role", targetRole === "admin" ? "member" : "admin")
    .select("id")
    .maybeSingle()
  if (error) {
    throw new RequestError(
      `Could not change this member role: ${error.message}`,
      502
    )
  }
  if (!member) {
    throw new RequestError(
      "This member was not found or already has the requested role.",
      409
    )
  }
  return { changed: true }
}

async function listPendingAdmins(config: SupabaseConfiguration) {
  const { data, error } = await config.client
    .schema("users")
    .from("members")
    .select("id,full_name,student_id,email,role,created_at")
    .eq("role", "pending_admin")
    .order("created_at", { ascending: false })
  if (error) {
    throw new RequestError(
      `Could not load pending administrator accounts: ${error.message}`,
      502
    )
  }
  return { pendingAdmins: data }
}

async function listAdmins(config: SupabaseConfiguration) {
  const { data, error } = await config.client
    .schema("users")
    .from("members")
    .select("id,full_name,student_id,email,created_at")
    .eq("role", "admin")
    .order("full_name", { ascending: true })
  if (error) {
    throw new RequestError(
      `Could not load administrator accounts: ${error.message}`,
      502
    )
  }
  return { admins: data }
}

async function approvePendingAdmin(
  body: Record<string, unknown>,
  config: SupabaseConfiguration
) {
  const memberId = getBodyUserId(body)
  const { error } = await config.client.rpc("approve_pending_admin", {
    p_member_id: memberId,
  })
  if (error) {
    if (error.code === "P0002") {
      throw new RequestError(
        "The pending administrator account was not found.",
        404
      )
    }
    throw new RequestError(
      `Could not approve this administrator account: ${error.message}`,
      502
    )
  }
  return { approved: true }
}

async function deleteMemberAccount(
  memberId: string,
  config: SupabaseConfiguration
) {
  const { data: targetMember, error: targetError } = await config.client
    .schema("users")
    .from("members")
    .select("role")
    .eq("id", memberId)
    .maybeSingle()
  if (targetError) {
    throw new RequestError(
      `Could not verify the account: ${targetError.message}`,
      502
    )
  }
  if (!targetMember) {
    throw new RequestError("The member account was not found.", 404)
  }
  if (targetMember.role !== "member") {
    throw new RequestError(
      "Only a regular member account can be deleted.",
      403
    )
  }

  const { data: projects, error: projectsError } = await config.client
    .from("projects")
    .select("id,thumbnail_object_id")
    .eq("member_id", memberId)
  if (projectsError) {
    throw new RequestError(
      `Could not load the account projects: ${projectsError.message}`,
      502
    )
  }

  const objectPaths = projects
    .map((project) => project.thumbnail_object_id)
    .filter(
      (path): path is string =>
        typeof path === "string" && path.trim().length > 0
    )
  if (objectPaths.length > 0) {
    const { error: storageError } = await config.client.storage
      .from("project_thumbnails")
      .remove(objectPaths)
    if (storageError) {
      throw new RequestError(
        `Could not remove the account project thumbnails: ${storageError.message}`,
        502
      )
    }
  }

  const { error: projectDeleteError } = await config.client
    .from("projects")
    .delete()
    .eq("member_id", memberId)
  if (projectDeleteError) {
    throw new RequestError(
      `Could not delete the account projects: ${projectDeleteError.message}`,
      502
    )
  }

  const { error: authDeleteError } =
    await config.client.auth.admin.deleteUser(memberId)
  if (authDeleteError) {
    throw new RequestError(
      `Could not delete the account: ${authDeleteError.message}`,
      502
    )
  }

  const { error: memberDeleteError } = await config.client
    .schema("users")
    .from("members")
    .delete()
    .eq("id", memberId)
  if (memberDeleteError) {
    throw new RequestError(
      `The authentication account was deleted, but its member row could not be removed: ${memberDeleteError.message}`,
      502
    )
  }

  return { deleted: true }
}

async function deleteOwnMemberAccount(
  request: VercelRequest,
  config: SupabaseConfiguration
) {
  const authorization = request.headers.authorization
  const accessToken =
    typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length).trim()
      : ""
  if (!accessToken) {
    throw new RequestError("Sign in to delete your account.", 401)
  }

  const { data, error } = await config.client.auth.getUser(accessToken)
  if (error || !data.user) {
    throw new RequestError("Your session is invalid. Please sign in again.", 401)
  }
  return deleteMemberAccount(data.user.id, config)
}

async function createApplicationFileUrl(
  body: Record<string, unknown>,
  config: SupabaseConfiguration,
  adminUserId: string
) {
  const submissionId = getSubmissionId(body)
  const fileKey = getText(body, "fileKey", 20)
  if (fileKey !== "cv" && fileKey !== "ovrf" && fileKey !== "letter") {
    throw new RequestError("The application document is invalid.", 400)
  }

  const { data: application, error: applicationError } = await config.client
    .schema("users")
    .from("registration_applications")
    .select("user_id,cv_path,ovrf_path,letter_of_intent_path")
    .eq("submission_id", submissionId)
    .eq("status", "pending")
    .maybeSingle()
  if (applicationError) {
    throw new RequestError(
      `Could not load the application documents: ${applicationError.message}`,
      502
    )
  }
  if (!application || application.user_id === adminUserId) {
    throw new RequestError("The pending application was not found.", 404)
  }

  const userId = getBodyUserId({ userId: application.user_id })
  const files = getStoragePaths(
    {
      cv: application.cv_path,
      ovrf: application.ovrf_path,
      letter: application.letter_of_intent_path,
    },
    userId
  )
  const { data, error } = await config.client.storage
    .from(storageBucket)
    .createSignedUrl(files[fileKey], 10 * 60)
  if (error) {
    throw new RequestError(
      `Could not create a secure link for the ${fileKey} document: ${error.message}`,
      502
    )
  }
  return { signedUrl: data.signedUrl, expiresInSeconds: 10 * 60 }
}

async function approveApplication(
  body: Record<string, unknown>,
  config: SupabaseConfiguration
) {
  const submissionId = getSubmissionId(body)
  const { error } = await config.client.rpc(
    "approve_registration_application",
    { p_submission_id: submissionId }
  )
  if (error) {
    if (error.code === "P0002") {
      throw new RequestError(
        "This application is no longer pending or could not be found.",
        409
      )
    }
    throw new RequestError(
      `Could not approve this application: ${error.message}`,
      502
    )
  }
  return { approved: true }
}

export default async function handler(
  request: VercelRequest,
  response: VercelResponse
) {
  const requestId = randomUUID()
  let action = "parse-request"
  response.setHeader("X-Request-Id", requestId)
  response.setHeader("Cache-Control", "no-store")
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST")
    response.status(405).json({ error: "Method not allowed." })
    return
  }

  try {
    const body = getBody(request)
    action =
      typeof body.action === "string" ? body.action.slice(0, 50) : "unknown"
    const isAdminAction =
      body.action === "list-applications" ||
      body.action === "list-members" ||
      body.action === "create-admin-account" ||
      body.action === "list-pending-admins" ||
      body.action === "list-admins" ||
      body.action === "approve-pending-admin" ||
      body.action === "promote-member" ||
      body.action === "demote-member" ||
      body.action === "approve-application" ||
      body.action === "create-application-file-url"
    let config: SupabaseConfiguration
    if (isAdminAction) {
      requireAdminOrigin(request)
      config = getSupabaseConfiguration()
      const admin = await requireAdminRole(request, config.client)
      const adminUserId = admin.id
      const superAccountToken = body.superAccountToken
      const hasSuperAccountAccess =
        admin.role === "super_account" ||
        verifySuperAccountAccessToken(superAccountToken, adminUserId)
      let result: unknown
      if (body.action === "list-applications") {
        result = await listPendingApplications(config, adminUserId)
      } else if (body.action === "create-admin-account") {
        result = await createPendingAdminAccount(body, config)
      } else if (body.action === "list-members") {
        result = await listMembers(config, hasSuperAccountAccess)
      } else if (body.action === "list-pending-admins") {
        if (!hasSuperAccountAccess) {
          throw new RequestError(
            "Super account access is required.",
            403
          )
        }
        result = await listPendingAdmins(config)
      } else if (body.action === "list-admins") {
        if (!hasSuperAccountAccess) {
          throw new RequestError(
            "Super account access is required.",
            403
          )
        }
        result = await listAdmins(config)
      } else if (body.action === "approve-pending-admin") {
        if (!hasSuperAccountAccess) {
          throw new RequestError(
            "Super account access is required.",
            403
          )
        }
        result = await approvePendingAdmin(body, config)
      } else if (body.action === "promote-member") {
        result = await changeMemberRole(
          body,
          config,
          hasSuperAccountAccess,
          "admin"
        )
      } else if (body.action === "demote-member") {
        result = await changeMemberRole(
          body,
          config,
          hasSuperAccountAccess,
          "member"
        )
      } else if (body.action === "approve-application") {
        result = await approveApplication(body, config)
      } else {
        result = await createApplicationFileUrl(body, config, adminUserId)
      }
      response.status(200).json(result)
      return
    }

    if (body.action === "delete-own-account") {
      requireAdminOrigin(request)
      config = getSupabaseConfiguration()
      const result = await deleteOwnMemberAccount(request, config)
      response.status(200).json(result)
      return
    }

    authorizeMemberRegistration(request, body)
    config = getSupabaseConfiguration()

    let result: unknown
    if (body.action === "create-applicant-account") {
      result = await createApplicantAccount(body, config)
    } else if (body.action === "create-upload-url") {
      result = await createUploadUrl(body, config)
    } else if (body.action === "submit-application") {
      result = await submitApplication(body, config)
    } else if (body.action === "rollback") {
      result = await rollbackApplicant(body, config)
    } else {
      throw new RequestError("The member registration action is invalid.", 400)
    }
    response.status(200).json(result)
  } catch (error) {
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    console.error(
      "Supabase member registration failed unexpectedly.",
      {
        requestId,
        action,
        ...getSafeUnexpectedErrorDetails(error),
      }
    )
    response.status(500).json({
      error: "The Supabase registration request could not be completed. Please try again later.",
    })
  }
}
