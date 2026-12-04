import { lazy, Suspense } from 'react'
import { useRoutes } from 'react-router-dom'
import { DevPreviewLayout } from './DevPreviewLayout'
import { DevPreviewHome } from './DevPreviewHome'

const FinancePreview = lazy(() => import('./previews/FinancePreview'))
const ChoresPreview = lazy(() => import('./previews/ChoresPreview'))
const HouseholdPreview = lazy(() => import('./previews/HouseholdPreview'))

// React Router's lazy entry point; imported only inside the DEV route branch.
export function Component() {
  const content = useRoutes([{
    element: <DevPreviewLayout />,
    children: [
      { index: true, element: <DevPreviewHome /> },
      { path: 'finance/*', element: <FinancePreview /> },
      { path: 'chores/*', element: <ChoresPreview /> },
      { path: 'household/*', element: <HouseholdPreview /> },
      { path: '*', element: <h1 className="text-xl font-bold">Preview not found</h1> },
    ],
  }])
  return <Suspense fallback={<p role="status">Loading development preview…</p>}>{content}</Suspense>
}
