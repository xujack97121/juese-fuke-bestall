import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet, useMatches } from '@tanstack/react-router'
import { AppHeader } from '@/components/layout/AppHeader'
import { BestallHeader } from '@/components/layout/BestallHeader'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { RecipeDock } from '@/components/layout/RecipeDock'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useLang } from '@/i18n'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
})

function RootLayout() {
  // 切换语言时以语言为 key 重新渲染界面
  const lang = useLang()
  const workbench = useMatches({ select: (matches) => matches.some(match => match.staticData.layout === 'workbench') })
  const library = useMatches({ select: matches => matches.some(match => ['/poses', '/costumes', '/portraits'].includes(match.routeId)) })
  return (
    <TooltipProvider key={lang}>
      <div className="bestall-shell"><BestallHeader />
      {workbench ? <Outlet /> : <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <AppHeader />
          <div className="bestall-workspace @container/main flex min-w-0 flex-1 flex-col pt-4 pb-10 md:pt-6">
            <div className={`mx-auto flex min-w-0 w-full flex-1 flex-col gap-4 md:gap-6 ${library ? '' : 'max-w-7xl'}`}>
              <Outlet />
            </div>
            <RecipeDock />
          </div>
        </SidebarInset>
      </SidebarProvider>}</div>
      <Toaster />
    </TooltipProvider>
  )
}
