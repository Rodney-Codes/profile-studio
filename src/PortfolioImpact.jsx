import { Zap } from 'lucide-react'
import FormattedText from './FormattedText.jsx'
import { impactIcons } from './impactIcons'
import './portfolioImpact.css'
import { previewTarget } from './portfolioNavigation'

export default function PortfolioImpact({ about }) {
  return <section id="about" className="format2-section-impact scroll-mt-28 py-20 relative overflow-hidden">
    <div className="format2-section-grid absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:48px_48px] opacity-40" />
    <div className="max-w-6xl mx-auto px-6 relative z-10">
      <div className="text-center mb-16">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-100 border border-slate-200 mb-4">
          <Zap className="w-4 h-4 text-slate-600" aria-hidden="true" />
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">Impact Metrics</span>
        </div>
        <h2 {...previewTarget('about')} className="text-4xl md:text-5xl font-bold text-slate-900 mb-3 tracking-tight">Results that matter</h2>
        {about.subtitle && <p {...previewTarget('about/subtitle')} className="text-slate-500 text-lg max-w-2xl mx-auto whitespace-pre-line"><FormattedText value={about.subtitle} /></p>}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {about.cards.map(metric => {
          const { Icon, color, tint, ink } = impactIcons[metric.icon] ?? impactIcons.chart
          const target = `about/${metric.id}`
          return <article className="impact-card bg-white rounded-2xl p-6" key={metric.id}
            {...previewTarget(target)}
            style={{ '--impact-accent': color, '--impact-tint': tint, '--impact-ink': ink }}>
            <div className="impact-card-icon" {...previewTarget(`${target}/icon`)} aria-label="Card icon"><Icon size={24} aria-hidden="true" /></div>
            <div className="space-y-2">
              <p {...previewTarget(`${target}/value`)} className="impact-card-value text-5xl font-bold"><FormattedText value={metric.value} /></p>
              <h3 {...previewTarget(`${target}/title`)} className="impact-card-title text-slate-900 font-semibold text-lg"><FormattedText value={metric.title} /></h3>
              <p {...previewTarget(`${target}/body`)} className="impact-card-body text-slate-600 text-sm leading-relaxed"><FormattedText value={metric.description} /></p>
            </div>
          </article>
        })}
      </div>
    </div>
  </section>
}
