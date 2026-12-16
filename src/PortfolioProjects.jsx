import { useState } from 'react'
import { Terminal } from 'lucide-react'
import FormattedText from './FormattedText.jsx'
import { renderBody } from './resumeText'
import { portfolioTarget, previewTarget } from './portfolioNavigation'

function ProjectCard({ project }) {
  const [failedUrl, setFailedUrl] = useState('')
  const hasImage = project.imageUrl && project.imageUrl !== failedUrl
  const tech = [...new Set(project.company.split(',').map(item => item.trim()).filter(Boolean))]
  const target = `projects/${project.id}`

  return <article className="group w-full bg-white border border-slate-200 rounded-2xl hover:rounded-[2rem] shadow-sm hover:shadow-xl hover:border-blue-200 overflow-hidden transition-all duration-300">
    <div {...portfolioTarget(target)} className={`flex flex-col sm:flex-row h-full ${hasImage ? 'sm:min-h-[260px]' : ''}`}>
      {hasImage && <div {...previewTarget(`projects/images/${project.imageId}`)} className="w-full sm:w-[40%] min-h-[160px] sm:self-stretch bg-slate-900 relative overflow-hidden">
        <img src={project.imageUrl} alt={project.title} loading="lazy" referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover" onError={() => setFailedUrl(project.imageUrl)} />
      </div>}
      <div className={`w-full p-5 flex flex-col justify-between gap-4 ${hasImage ? 'sm:w-[60%]' : ''}`}>
        <div>
          <div className="flex items-center gap-2 mb-3">
            <div className="p-1.5 bg-blue-50 rounded-lg border border-blue-100">
              <Terminal className="w-4 h-4 text-blue-600" aria-hidden="true" />
            </div>
            <span className="text-xs font-semibold text-blue-600 uppercase tracking-wide">Projects</span>
            {project.dates && <span {...previewTarget(`${target}/dates`)} className="text-xs text-slate-500">{project.dates}</span>}
          </div>
          <h3 {...previewTarget(`${target}/title`)} className="text-lg font-bold text-slate-900 mb-2.5 leading-tight">
            {project.repoUrl
              ? <a {...portfolioTarget(`${target}/url`)} href={project.repoUrl} target="_blank" rel="noreferrer" className="hover:underline">{project.title}</a>
              : project.title}
          </h3>
          <div {...previewTarget(`${target}/body`)} className="project-resume-body space-y-1.5 text-slate-600 text-xs leading-relaxed"
            dangerouslySetInnerHTML={{ __html: renderBody(project) }} />
        </div>
        {tech.length > 0 && <div {...previewTarget(`${target}/company`)} className="flex flex-wrap gap-1.5">
          {tech.map(tool => <span key={tool} className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded text-[10px] font-medium text-slate-700">{tool}</span>)}
        </div>}
      </div>
    </div>
  </article>
}

export default function PortfolioProjects({ section }) {
  return <section id="projects" className="scroll-mt-28 py-24 bg-white border-t border-slate-100">
    <div className="max-w-7xl mx-auto px-6">
      <div className="mb-12">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-100 border border-slate-200 mb-4">
          <Terminal className="w-4 h-4 text-slate-600" aria-hidden="true" />
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">Portfolio</span>
        </div>
        <h2 {...previewTarget('projects')} className="text-4xl font-bold text-slate-900 mb-2 tracking-tight">Featured Projects</h2>
        {section.subtitle && <p {...previewTarget('projects/subtitle')} className="text-slate-500 font-light text-lg whitespace-pre-line"><FormattedText value={section.subtitle} /></p>}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {section.projects.map(project => <ProjectCard key={project.id} project={project} />)}
      </div>
    </div>
  </section>
}
