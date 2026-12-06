import { createRoot } from 'react-dom/client'
import Format2 from './imported/format2/upstream/App'
import './imported/styles/portfolio-base.css'
import './imported/styles/format2-upstream.css'
import './imported/styles/format2-theme.css'

const { data, resumeLink } = JSON.parse(document.getElementById('portfolio-data').textContent)
createRoot(document.getElementById('app')).render(<Format2 data={data} resumeLink={resumeLink} />)
