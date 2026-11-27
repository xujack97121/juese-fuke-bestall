import { createFileRoute } from '@tanstack/react-router'
import { EmptyModule } from '@/components/layout/BestallHeader'
export const Route = createFileRoute('/leads')({ staticData: { title: '获客线索', layout: 'workbench' }, component: EmptyModule })
