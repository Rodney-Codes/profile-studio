import { Zap } from 'lucide-react'
import { impactIcons } from './impactIcons'
import { approachIconIds } from './portfolioApproach'

const supportedIcons = {
  ...impactIcons,
  database: { ...impactIcons.database, color: '#2563eb', tint: '#93c5fd', ink: '#1e40af' },
  server: { ...impactIcons.server, color: '#9333ea', tint: '#d8b4fe', ink: '#6b21a8' },
  bolt: { label: 'Lightning bolt', Icon: Zap, color: '#059669', tint: '#6ee7b7', ink: '#065f46' },
}

export const approachIcons = Object.fromEntries(approachIconIds.map(id => [id, supportedIcons[id]]))
