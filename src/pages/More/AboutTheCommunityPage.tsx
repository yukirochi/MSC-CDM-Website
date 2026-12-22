import { BookOpen, Info, Lightbulb, UsersRound } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { PageShell } from "@/pages/PageShell"

const values = [
  {
    title: "Build & Learn",
    description: "Provide practical, hands-on opportunities to develop technical skills through projects, initiatives, and collaborative learning.",
    icon: BookOpen,
  },
  {
    title: "Industry & Leadership",
    description: "Offer industry exposure and relevant tools while giving members real opportunities to initiate, organize, and run programs.",
    icon: Lightbulb,
  },
  {
    title: "Mentorship & Inclusion",
    description: "Foster mutual support where newcomers and experts learn together, upholding equal opportunity and respect for every CdM student.",
    icon: UsersRound,
  },
]

function AboutTheCommunityPage() {
  return (
    <PageShell
      eyebrow="About"
      title="About Microsoft Student Community – CdM"
      description="A practical, welcoming space for Colegio de Montalban students to explore, build, and grow in technology."
      icon={Info}
    >
      <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <h2 className="mb-5 text-xl font-semibold tracking-tight">
            Our Vision
          </h2>
          <p className="max-w-2xl leading-7 text-muted-foreground">
            More than a club—MSC-CdM is a training ground for the next generation of developers, innovators, and technology leaders. We aim to equip students with relevant skills, industry exposure, and access to tools that prepare them for a fast-changing digital world, all in an environment guided by fairness and respect.
          </p>
          <p className="mt-4 max-w-2xl leading-7 text-muted-foreground">
          </p>
        </div>
        <Card className="border-blue-100 bg-blue-50/60 shadow-none">
          <CardHeader>
            <Badge variant="secondary" className="w-fit">Our mission</Badge>
            <CardTitle className="text-2xl leading-8">
              Give every Colegio de Montalban student a practical, hands-on space to build technical skills, collaborate on ideas, and lead initiatives regardless of background or experience.
            </CardTitle>
          </CardHeader>
        </Card>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {values.map(({ title, description, icon: Icon }) => (
          <Card key={title} className="border-border/70 shadow-none">
            <CardHeader>
              <div className="mb-2 flex size-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <Icon aria-hidden="true" className="size-5" />
              </div>
              <CardTitle>{title}</CardTitle>
              <CardDescription className="leading-6">{description}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </PageShell>
  )
}

export default AboutTheCommunityPage
