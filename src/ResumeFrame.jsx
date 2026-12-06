import { useLayoutEffect, useRef } from 'react'
import { resumeDocument } from './templates'

const frameShell = '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body></body></html>'

export default function ResumeFrame({ profile }) {
  const iframe = useRef(null)

  function updatePreview() {
    const target = iframe.current?.contentDocument
    const scrollRoot = target?.scrollingElement
    if (!scrollRoot || !target.body) return

    const next = new DOMParser().parseFromString(resumeDocument(profile), 'text/html')
    const { scrollTop, scrollLeft } = scrollRoot

    if (target.head.innerHTML !== next.head.innerHTML) {
      target.head.replaceChildren(...next.head.childNodes)
    }
    if (target.body.innerHTML !== next.body.innerHTML) {
      target.body.replaceChildren(...next.body.childNodes)
    }

    // Update the existing document so editing never navigates the frame.
    scrollRoot.scrollTo({ top: scrollTop, left: scrollLeft, behavior: 'instant' })
  }

  useLayoutEffect(updatePreview, [profile])

  return <iframe ref={iframe} className="template-frame resume-frame" title="Resume preview"
    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    srcDoc={frameShell} onLoad={updatePreview} />
}
