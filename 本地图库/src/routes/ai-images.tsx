import { createFileRoute } from '@tanstack/react-router'
export const Route = createFileRoute('/ai-images')({ staticData: { title: 'AI生图', layout: 'workbench' }, component: ImageDrawPage })

function ImageDrawPage() {
  return <main aria-label="AI生图"><iframe title="Image Draw AI 工作台" src="/assets/imagedraw/index.html"
    style={{ display: 'block', width: '100%', height: 'calc(100dvh - var(--shell-top))', border: 0 }} /></main>
}
