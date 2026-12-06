// Translate old saved logo URLs to their current vendor URLs as drafts load.
const legacyLogoBase = 'https://rodney-codes.github.io/personal-info/'

const officialLogos = [
  ['mysql.png', 'MySQL', 'https://www.mysql.com/common/logos/logo-mysql-170x115.png'],
  ['postgresql.png', 'PostgreSQL', 'https://www.postgresql.org/media/img/about/press/elephant.png'],
  ['mongodb.png', 'MongoDB', 'https://www.mongodb.com/favicon.ico'],
  ['python.png', 'Python', 'https://www.python.org/static/community_logos/python-logo-generic.svg'],
  ['tableau.png', 'Tableau', 'https://www.tableau.com/sites/default/files/pages/tableau_cmyk_2015.png'],
  ['powerbi.png', 'Power BI', 'https://raw.githubusercontent.com/microsoft/PowerBI-Icons/main/SVG/Power-BI.svg'],
  ['metabase.png', 'Metabase', 'https://www.metabase.com/images/favicon.svg'],
  ['google_sheets.png', 'Google Sheets', 'https://ssl.gstatic.com/docs/spreadsheets/favicon3.ico'],
  ['github.png', 'GitHub', 'https://github.githubassets.com/favicons/favicon.svg'],
  // ChartDB references this CDN image as its site icon.
  ['chartdb.png', 'ChartDB', 'https://framerusercontent.com/images/SSN4pchODCTPuA94fNGU6D6o.png'],
  ['claude.png', 'Claude AI', 'https://claude.com/icon.svg'],
  ['excel.png', 'Microsoft Excel', 'https://res-1.cdn.office.net/files/fabric-cdn-prod_20230815.002/assets/brand-icons/product/svg/excel_48x1.svg'],
  ['pandas.png', 'Pandas', 'https://pandas.pydata.org/static/img/pandas_mark.svg'],
  ['redash.png', 'Redash', 'https://redash.io/assets/images/elements/redash-logo.svg'],
]

const defaultNames = new Map(officialLogos.map(([, name, url]) => [url, name]))
const legacyUrls = new Map(officialLogos.flatMap(([file, , url]) => [[file, url], [legacyLogoBase + file, url]]))

export function logoUrl(value) {
  const text = value.trim()
  try {
    const url = new URL(text)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? text : ''
  } catch {
    return ''
  }
}

export function logoLabel(value) {
  if (defaultNames.has(value)) return defaultNames.get(value)
  const url = new URL(value)
  return url.pathname === '/' ? url.hostname : `${url.hostname}${url.pathname}`
}

export function loadPortfolioLogos(saved) {
  if (!Array.isArray(saved)) return []
  return saved.flatMap(item => {
    if (typeof item?.id !== 'string' || typeof item.url !== 'string') return []
    const url = legacyUrls.get(item.url.trim()) ?? logoUrl(item.url)
    return url ? [{ id: item.id, url }] : []
  })
}
