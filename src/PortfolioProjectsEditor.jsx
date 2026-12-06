import { useState } from 'react'
import TextSource from './PortfolioTextSource'
import { resumeSources } from './resumeSources'
import { projectImageAt, projectImages } from './portfolioProjectData'
import { publicHttpUrl } from './publicHttpUrl'
import PortfolioCollectionConnections from './PortfolioCollectionConnections'
import { portfolioTarget } from './portfolioNavigation'

export default function PortfolioProjectsEditor({ profile, onChange, connections, setSource, selection }) {
  const settings = profile.portfolioProjects
  const links = settings.imageLinks
  const projects = connections.entries('projects')
  const images = projectImages(links)
  const [dragged, setDragged] = useState(null)

  function setLinks(imageLinks) {
    onChange({ ...settings, imageLinks })
  }

  function moveLink(id, target) {
    const from = links.findIndex(link => link.id === id)
    if (from < 0 || from === target) return
    const reordered = [...links]
    const [link] = reordered.splice(from, 1)
    reordered.splice(target, 0, link)
    setLinks(reordered)
  }

  return <details className="section-order portfolio-about-editor">
    <summary {...portfolioTarget('projects')}>Projects</summary>
    <div className="hero-editor-fields">
      <TextSource label="Projects subtitle" field={settings.subtitle} groups={resumeSources(profile.blocks)} target="projects/subtitle"
        multiline onChange={subtitle => onChange({ ...settings, subtitle })} />
      <details className="resume-block">
        <summary {...portfolioTarget('projects/connections')}>Project entries</summary>
        <PortfolioCollectionConnections kind="projects" profile={profile} connections={connections} setSource={setSource}
          selection={selection} onChange={onChange} />
      </details>
      <fieldset className="project-image-fields" {...portfolioTarget('projects/images')}>
        <legend>Project image links</legend>
        <p className="project-image-help">Add direct image URLs in portfolio project order. Drag the handles or use the arrow buttons to reorder.</p>
        {links.map((link, index) => {
          const invalid = Boolean(link.url.trim()) && !publicHttpUrl(link.url)
          return <div className="project-image-row" key={link.id}
            onDragOver={event => { if (dragged !== null) event.preventDefault() }}
            onDrop={event => {
              if (dragged === null) return
              event.preventDefault()
              moveLink(dragged, index)
              setDragged(null)
            }}>
            <span className="project-image-handle" draggable aria-hidden="true"
              onDragStart={event => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', link.id)
                setDragged(link.id)
              }} onDragEnd={() => setDragged(null)}>⠿</span>
            <label className="field" {...portfolioTarget(`projects/images/${link.id}`)}><span>Image link {index + 1}</span>
              <input type="url" value={link.url} placeholder="https://example.com/project.png"
                aria-invalid={invalid} onChange={event => setLinks(links.map(item =>
                  item.id === link.id ? { ...item, url: event.target.value } : item))} />
              {invalid && <small>Enter a public image URL starting with https:// or http://.</small>}
            </label>
            <button className="text-button" type="button" aria-label={`Move image link ${index + 1} up`}
              disabled={index === 0} onClick={() => moveLink(link.id, index - 1)}>↑</button>
            <button className="text-button" type="button" aria-label={`Move image link ${index + 1} down`}
              disabled={index === links.length - 1} onClick={() => moveLink(link.id, index + 1)}>↓</button>
            <button className="text-button" type="button" aria-label={`Remove image link ${index + 1}`}
              onClick={() => setLinks(links.filter(item => item.id !== link.id))}>×</button>
          </div>
        })}
        <button className="add-entry" type="button"
          onClick={() => setLinks([...links, { id: crypto.randomUUID(), url: '' }])}>+ Add image link</button>
        <div className="project-image-help" aria-live="polite">
          {!projects.length ? <p>No projects to show yet.</p>
            : !images.length ? <p>No valid image links. Your {projects.length === 1 ? 'project uses' : 'projects use'} a text-only layout.</p>
              : images.length < projects.length && <p>{images.length} image {images.length === 1 ? 'link' : 'links'} for {projects.length} projects. Images repeat from the first link.</p>}
        </div>
        {images.length > 0 && projects.length > 0 && <ol className="project-image-assignments">
          {projects.map((project, index) => {
            const image = projectImageAt(images, index)
            const number = links.findIndex(link => link.id === image.id) + 1
            return <li key={project.id}>{project.title} <small>Image link {number}{index >= images.length ? ' (reused)' : ''}</small></li>
          })}
        </ol>}
      </fieldset>
    </div>
  </details>
}
