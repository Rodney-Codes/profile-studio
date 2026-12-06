import { jsPDF } from 'jspdf'
import { resumeDocument } from './templates'
import { resumeMargins } from './resumeFormatSettings'

function scopedResumeStyles(source) {
  const styles = new CSSStyleSheet()
  styles.replaceSync(source.querySelector('style').textContent)
  const rules = Array.from(styles.cssRules).filter(rule => rule instanceof CSSStyleRule).map(rule => {
    const selector = rule.selectorText.replace(/(^|[,\s])(?:html|body)(?=[\s,>.+:#]|$)/g, '$1:scope')
    // Measure and draw with equivalent font metrics to keep words and dates from clipping.
    const css = rule.style.cssText.replace(/font-family:\s*([^;]+);/g, (_, family) => {
      if (/Courier/i.test(family)) return 'font-family: "Courier New", monospace;'
      if (!family.includes('sans-serif') && /serif|Georgia|Palatino|Times/i.test(family)) {
        return 'font-family: "Times New Roman", serif;'
      }
      return 'font-family: Arial, sans-serif;'
    })
    return `${selector} { ${css} }`
  })
  return `@scope (.folio-resume-pdf) { ${rules.join('\n')} }`
}

export async function createResumePdf(profile) {
  const source = new DOMParser().parseFromString(resumeDocument(profile), 'text/html')
  const resume = document.createElement('div')
  resume.className = 'folio-resume-pdf'
  const style = document.createElement('style')
  style.textContent = scopedResumeStyles(source)
  resume.append(...source.body.childNodes, style)

  const margin = resumeMargins(profile.formatting).map(inches => inches * 72)
  const pdf = new jsPDF({ unit: 'pt', format: 'letter', compress: true, putOnlyUsedFonts: true })
  const width = pdf.internal.pageSize.getWidth() - margin[1] - margin[3]
  const pageContentHeight = pdf.internal.pageSize.getHeight() - margin[0] - margin[2]
  const pointsPerPixel = 72 / 96
  const links = []
  await pdf.html(resume, {
    x: 0, y: 0, margin, width, windowWidth: width / pointsPerPixel, autoPaging: 'slice',
    html2canvas: {
      logging: false,
      backgroundColor: null,
      onclone(_, container) {
        const bounds = container.getBoundingClientRect()
        for (const anchor of container.querySelectorAll('a[href]')) {
          for (const rect of anchor.getClientRects()) {
            const top = (rect.top - bounds.top) * pointsPerPixel
            links.push({
              url: anchor.href,
              page: Math.floor(top / pageContentHeight) + 1,
              x: margin[3] + (rect.left - bounds.left) * pointsPerPixel,
              y: margin[0] + (top % pageContentHeight),
              width: rect.width * pointsPerPixel,
              height: Math.min(rect.height * pointsPerPixel, pageContentHeight - (top % pageContentHeight)),
            })
          }
        }
      },
    },
  })
  for (const link of links) {
    if (link.page > 0 && link.page <= pdf.getNumberOfPages() && link.width > 0 && link.height > 0) {
      pdf.setPage(link.page)
      pdf.link(link.x, link.y, link.width, link.height, { url: link.url })
    }
  }
  return pdf.output('blob')
}
