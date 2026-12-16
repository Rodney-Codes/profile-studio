import { useState } from 'react'
import { Grid2X2 } from 'lucide-react'
import FormattedText from './FormattedText.jsx'
import { logoLabel } from './portfolioLogos'
import './portfolioTechRibbon.css'
import { portfolioTarget, previewTarget } from './portfolioNavigation'

function RibbonLogo({ id, url, duplicate, onError }) {
  const label = logoLabel(url)
  const target = `skills/tech/logos/${id}`
  return <div className="logo-marquee-item" role="listitem"
    {...(duplicate ? portfolioTarget(target) : previewTarget(target))}>
    <div className="logo-wrapper">
      <img src={url} alt={duplicate ? '' : label} title={label} className="logo-image"
        loading="lazy" referrerPolicy="no-referrer" onError={onError} />
    </div>
  </div>
}

export default function PortfolioTechRibbon({ id, logos, heading, subtitle }) {
  const [failed, setFailed] = useState(() => new Map())
  const visible = logos.filter(logo => failed.get(logo.id) !== logo.url)

  const renderLogos = duplicate => visible.map(({ id, url }) => <RibbonLogo key={id} id={id} url={url} duplicate={duplicate}
    onError={() => setFailed(current => {
      if (current.get(id) === url) return current
      return new Map(current).set(id, url)
    })} />)

  return <section id={id} {...portfolioTarget(id)} className="format2-section-tech-stack scroll-mt-28 py-20 overflow-hidden" aria-label="Tool logos">
    <div {...portfolioTarget('skills/tech')} className="text-center mb-12 px-6">
      <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-100 border border-slate-200 mb-4">
        <Grid2X2 className="w-4 h-4 text-slate-600" aria-hidden="true" />
        <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">Tools</span>
      </div>
      {heading && <h2 {...previewTarget('skills/tech/heading')} className="text-3xl md:text-4xl font-bold text-slate-900 mb-3 tracking-tight">{heading}</h2>}
      {subtitle && <p {...previewTarget('skills/tech/subtitle')} className="text-slate-600 text-lg max-w-2xl mx-auto whitespace-pre-line"><FormattedText value={subtitle} /></p>}
    </div>
    {visible.length > 0 && <div className="tech-ribbon-viewport" {...portfolioTarget('skills/tech/logos')}>
      <div className="logo-marquee-track">
        <div className="logo-marquee-content" role="list" aria-label="Tool logos">
          {renderLogos(false)}
        </div>
        <div className="logo-marquee-content" aria-hidden="true">
          {renderLogos(true)}
        </div>
      </div>
    </div>}
  </section>
}
