import { useState, type FormEvent } from "react"
import { ArrowRight, Mail } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { DemoSuccess, PageShell, SectionTitle } from "@/pages/PageShell"

function ContactUsPage() {
  const [submitted, setSubmitted] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState("")

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSubmitting(true)
    setSubmitError("")
    const form = event.currentTarget
    const formData = new FormData(form)

    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.get("name"),
          email: formData.get("email"),
          subject: formData.get("subject"),
          message: formData.get("message"),
        }),
      })
      const result: unknown = await response.json()
      if (
        !response.ok ||
        typeof result !== "object" ||
        result === null ||
        !("saved" in result) ||
        result.saved !== true
      ) {
        const message =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Your message could not be saved."
        throw new Error(message)
      }
      setSubmitted(true)
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Your message could not be saved."
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <PageShell
      eyebrow="Get in touch"
      title="We’d love to hear from you"
      description="Have a question, idea, or collaboration in mind? Send the team a note."
      icon={Mail}
    >
      <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <SectionTitle title="Say hello" description="We’ll be glad to hear from you." />
          <Card className="border-border/70 shadow-none">
            <CardHeader>
              <div className="flex size-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <Mail aria-hidden="true" className="size-5" />
              </div>
              <CardTitle className="text-base">Community inbox</CardTitle>
              <CardDescription className="leading-6">
                You can directly message us at{" "}
                <a
                  className="break-all text-primary underline underline-offset-4"
                  href="mailto:microsoft.student.community.cdm@gmail.com"
                >
                  microsoft.student.community.cdm@gmail.com
                </a>
                {" "}or{" "}
                <a
                  className="break-all text-primary underline underline-offset-4"
                  href="mailto:msc-cdm@outlook.com"
                >
                  msc-cdm@outlook.com
                </a>
                .
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
        <Card className="gap-0 border-border/70 py-0 shadow-sm">
          <CardHeader className="border-b px-6 py-6">
            <CardTitle>Send a message</CardTitle>
            <CardDescription>
              Your message will be saved in the community feedback table.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-6 py-6">
            {submitted ? (
              <DemoSuccess
                title="Message sent"
                message="Thanks for getting in touch. Your feedback was saved."
              />
            ) : (
              <form className="space-y-4" onSubmit={handleSubmit}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="contact-name">Name</Label>
                    <Input id="contact-name" name="name" autoComplete="name" required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="contact-email">Email</Label>
                    <Input id="contact-email" name="email" type="email" autoComplete="email" required />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="contact-subject">Subject</Label>
                  <Input id="contact-subject" name="subject" required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="contact-message">Message</Label>
                  <Textarea id="contact-message" name="message" required />
                </div>
                {submitError && (
                  <p className="text-sm text-destructive" role="alert">
                    {submitError}
                  </p>
                )}
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "Sending…" : "Send message"}
                  <ArrowRight aria-hidden="true" />
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  )
}

export default ContactUsPage
