export function numberTemplates(templates, prefix = 'Template') {
  return Object.fromEntries(Object.entries(templates).map(([id, template], index) => [
    id, { ...template, label: `${prefix} ${index + 1}` },
  ]))
}
