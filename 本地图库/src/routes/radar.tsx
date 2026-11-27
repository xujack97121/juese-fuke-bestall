import { createFileRoute } from '@tanstack/react-router'
import { EmptyModule } from '@/components/layout/BestallHeader'
export const Route = createFileRoute('/radar')({ staticData: { title: '爆款雷达', layout: 'workbench' }, component: EmptyModule })
