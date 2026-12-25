const families = ['Arimo', 'Carlito', 'Gelasio', 'Tinos', 'Alegreya', 'Cousine']

const faces = families.flatMap(family => ['normal', 'italic'].flatMap(style => [400, 700].map(weight => ({
  family, style, weight, url: '/resume-fonts/' + family.toLowerCase() + '-' + weight + '-' + style + '.ttf',
}))))

export const resumeFontCss = faces.map(({ family, style, weight, url }) =>
  `@font-face { font-family: ${family}; font-style: ${style}; font-weight: ${weight}; src: url("${url}") format("truetype"); }`
).join('\n')

export function resumeFontFaces(usedFamilies) {
  return faces.filter(({ family }) => usedFamilies.has(family))
}
