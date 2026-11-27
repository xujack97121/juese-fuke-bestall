import { createFileRoute } from '@tanstack/react-router'
import { EmptyModule } from '@/components/layout/BestallHeader'
export const Route = createFileRoute('/ai-images')({ staticData: { title: 'AI生图', layout: 'workbench' }, component: EmptyModule })
