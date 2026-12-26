import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import type { Project } from '@/data/portfolio'
import { Pill } from './Pill'

export function ProjectCard({ project }: { project: Project }) {
  return (
    <div className="rounded-2xl bg-card p-5 space-y-3 transition-shadow hover:shadow-md">
      <h3 className="font-semibold text-card-foreground">{project.title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {project.description}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {project.tags.map((tag) => (
          <Pill key={tag} variant="tag">
            {tag}
          </Pill>
        ))}
        {project.href && (
          <Link
            to={project.href}
            className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline"
          >
            Try it
            <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
    </div>
  )
}
