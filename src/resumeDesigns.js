import { numberTemplates } from './numberTemplates'

export const defaultResumeDesign = 'classic'

export const resumeDesigns = numberTemplates({
  classic: {
    description: 'Compact, black and white',
    css: '',
  },
  modern: {
    description: 'Left aligned with blue accents',
    css: `
      body { color: #172033; font-family: Calibri, "Segoe UI", Arial, sans-serif; }
      body > header { border-left: 4pt solid #28528e; padding-left: 9pt; margin-bottom: 7pt; }
      body > header > h1 { text-align: left; font-size: 1.95em; font-variant: normal; letter-spacing: -0.3pt; color: #17345f; }
      body > header > .resume-contact { text-align: left; color: #42526b; }
      .heading-1 { margin-top: 0.7em; }
      .heading-1 > h1 { color: #17345f; font-variant: normal; }
      .heading-1:not(.style-compact) > h1 { font-size: 1.14em; }
      .heading-fields { color: #42526b; }
      .heading-block > hr { border-top-color: #bbcbe1 !important; }
      a { color: #214b87; }
    `,
  },
  editorial: {
    description: 'Serif type with a centered header',
    css: `
      body { color: #26221d; font-family: Georgia, "Times New Roman", serif; line-height: 1.2; }
      body > header { border-bottom: 2.5pt double #85796c; padding-bottom: 5pt; margin-bottom: 6pt; }
      body > header > h1 { font-size: 2em; font-weight: normal; font-variant: normal; letter-spacing: -0.3pt; }
      body > header > .resume-contact { color: #5a5249; }
      .heading-1 { margin-top: 0.8em; }
      .heading-1 > h1 { color: #3b3229; font-variant: normal; }
      .heading-1:not(.style-compact) > h1 { font-size: 1.2em; }
      .heading-1.style-default > hr { display: none !important; }
      .heading-2 > h2 { font-weight: normal; font-style: italic; }
      .heading-fields { color: #5a5249; }
      a { color: #493626; }
    `,
  },
})

export function resolveResumeDesign(id) {
  return Object.hasOwn(resumeDesigns, id) ? id : defaultResumeDesign
}
