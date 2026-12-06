import { strToU8, unzipSync, zipSync } from 'fflate'
import assets from 'virtual:portfolio-website-assets'
import { escapeHtml } from './resumeText'

async function loadWebsiteRuntime() {
  if (assets.sources) {
    return Object.fromEntries(Object.entries(assets.sources).map(([name, source]) => [name, strToU8(source)]))
  }
  const response = await fetch(assets.url)
  if (!response.ok) throw new Error('Could not load the website files. Refresh Folio Studio and try again.')
  return unzipSync(new Uint8Array(await response.arrayBuffer()))
}

export async function buildPortfolioWebsite(data, { pdf, driveUrl }) {
  const files = await loadWebsiteRuntime()
  let resumeLink
  if (pdf) {
    const bytes = new Uint8Array(await pdf.arrayBuffer())
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
      throw new Error('Choose a valid PDF file.')
    }
    files['resume.pdf'] = bytes
    resumeLink = { href: './resume.pdf', label: 'Download Resume PDF', download: true }
  } else if (driveUrl) {
    resumeLink = { href: driveUrl, label: 'Download Resume PDF' }
  }

  const publicContent = JSON.stringify({ data, resumeLink }).replace(/</g, '\\u003c')
  files['index.html'] = strToU8(`<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(data.name || 'Portfolio')}</title>
<script src="https://cdn.tailwindcss.com"></script>
<script>if (window.tailwind) tailwind.config = {darkMode: 'class', theme: {extend: {fontFamily: {sans: ['Inter', 'sans-serif'], mono: ['Fira Code', 'monospace']}}}};</script>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Fira+Code:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="./portfolio.css">
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<div id="app"></div>
<script id="portfolio-data" type="application/json">${publicContent}</script>
<script src="./portfolio.js"></script>
</body>
</html>`)
  return files
}

export function downloadPortfolioWebsite(files) {
  const url = URL.createObjectURL(new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'portfolio-website.zip'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
