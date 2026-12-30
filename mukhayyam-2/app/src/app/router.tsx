import { Skeleton } from '../ui/fx/Skeleton'
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { createBrowserRouter, Navigate } from 'react-router'
import { useEmployee } from '../auth/AuthProvider'
import { LoginRoute } from '../pages/Login'
import { NotFound, RouteError } from '../pages/states'
import { hasPage, isManagerRole, isSiteRole, SITE_ROLES, type Role } from '../types'
import { AppShell } from './AppShell'
import { DailyWorkGate, FillGate, RequireAuth, RoleGate, SealsGate, PageGate, ReadingsGate } from './guards'

// Screens most phones never open load only when first opened, so the app starts faster.
const page = <T,>(load: () => Promise<T>, name: keyof T) =>
  lazy(() => load().then((m) => ({ default: m[name] as unknown as ComponentType })))
const DistributionEntryPage = page(() => import('../features/distribution/EntryPage'), 'DistributionEntryPage')
const DistributionHistoryPage = page(() => import('../features/distribution/HistoryPage'), 'DistributionHistoryPage')
const SheetPage = page(() => import('../features/distribution/SheetPage'), 'SheetPage')
const EntryPage = page(() => import('../features/generation/EntryPage'), 'EntryPage')
const HistoryPage = page(() => import('../features/generation/HistoryPage'), 'HistoryPage')
const ReportPage = page(() => import('../features/generation/ReportPage'), 'ReportPage')
const MaintenanceLogPage = page(() => import('../features/generation/MaintenanceLogPage'), 'MaintenanceLogPage')
const Account = page(() => import('../pages/Account'), 'Account')
const More = page(() => import('../pages/More'), 'More')
const Home = page(() => import('../pages/Home'), 'Home')
const SiteHistoryPage = page(() => import('../features/sheets/SiteHistoryPage'), 'SiteHistoryPage')
const SettingsPage = page(() => import('../features/settings/SettingsPage'), 'SettingsPage')
const TaskLinkPage = page(() => import('../features/tasks/LinkPage'), 'TaskLinkPage')
const DailyTasksPage = page(() => import('../features/tasks/DailyTasksPage'), 'DailyTasksPage')
const WatchesPage = page(() => import('../features/watches/WatchesPage'), 'WatchesPage')
const TasksPage = page(() => import('../features/tasks/TasksPage'), 'TasksPage')
const Guide = page(() => import('../pages/Guide'), 'Guide')
const SubscriberPage = page(() => import('../features/tasks/SubscriberPage'), 'SubscriberPage')
const SealWorkPage = page(() => import('../features/tasks/SealWorkPage'), 'SealWorkPage')
const MyTasksPage = page(() => import('../features/tasks/MyTasksPage'), 'MyTasksPage')
const MyAttendancePage = page(() => import('../features/attendance/MyAttendancePage'), 'MyAttendancePage')
const AttendancePage = page(() => import('../features/attendance/AttendancePage'), 'AttendancePage')
const ReportsPage = page(() => import('../features/reports/ReportsPage'), 'ReportsPage')
const SealIssuePage = page(() => import('../features/seals/IssuePage'), 'SealIssuePage')
const SealLogPage = page(() => import('../features/seals/LogPage'), 'SealLogPage')
const SealRecentPage = page(() => import('../features/seals/RecentPage'), 'SealRecentPage')
const SealUnrecordedPage = page(() => import('../features/seals/UnrecordedPage'), 'SealUnrecordedPage')
const ReadingsPage = page(() => import('../features/readings/ReadingsPage'), 'ReadingsPage')
const AttendanceScanPage = page(() => import('../features/attendance/ScanPage'), 'AttendanceScanPage')

const managers: Role[] = ['admin', 'manager']

const site = SITE_ROLES

/** The site sees its earlier reports; managers open on the latest report. */
function GenerationIndex() {
  const employee = useEmployee()
  // Whoever was given the page fills it like the site; managers open on the latest report.
  return isSiteRole(employee.role) || (!isManagerRole(employee.role) && hasPage(employee, 'generation')) ? <Lazy><HistoryPage /></Lazy> : <Lazy><ReportPage /></Lazy>
}

/** The site sees its earlier sheets; managers open on the latest sheet. */
function DistributionIndex() {
  const employee = useEmployee()
  return isSiteRole(employee.role) || (!isManagerRole(employee.role) && hasPage(employee, 'distribution')) ? <Lazy><DistributionHistoryPage /></Lazy> : <Lazy><SheetPage /></Lazy>
}

function AttendanceIndex() { const me=useEmployee(); return isManagerRole(me.role)||hasPage(me,'attendance') ? <PageGate page="attendance"><Lazy><AttendancePage /></Lazy></PageGate> : <Lazy><MyAttendancePage /></Lazy> }

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Skeleton kind="list" />}>{children}</Suspense>
}

export const router = createBrowserRouter([
  { path: '/login', element: <LoginRoute />, errorElement: <RouteError /> },
  // The technician's page behind the link in the order: no sign-in.
  { path: '/t/:token', element: <Lazy><TaskLinkPage /></Lazy>, errorElement: <RouteError /> },
  // What the office QR sheet opens: no sign-in.
  { path: '/a/:code', element: <Lazy><AttendanceScanPage /></Lazy>, errorElement: <RouteError /> },
  {
    element: <RequireAuth />,
    errorElement: <RouteError />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <Lazy><Home /></Lazy> },
          { path: 'generation', element: <PageGate page="generation" roles={site}><GenerationIndex /></PageGate> },
          { path: 'generation/maintenance', element: <PageGate page="generation" roles={site}><Lazy><MaintenanceLogPage /></Lazy></PageGate> },
          { path: 'generation/:date', element: <PageGate page="generation" roles={site}><Lazy><ReportPage /></Lazy></PageGate> },
          { path: 'entry/:date', element: <FillGate page="generation"><Lazy><EntryPage /></Lazy></FillGate> },
          { path: 'distribution', element: <PageGate page="distribution" roles={site}><DistributionIndex /></PageGate> },
          { path: 'distribution/:date', element: <PageGate page="distribution" roles={site}><Lazy><SheetPage /></Lazy></PageGate> },
          { path: 'sheet', element: <FillGate page="distribution"><Lazy><DistributionEntryPage /></Lazy></FillGate> },
          { path: 'sheet/:date', element: <FillGate page="distribution"><Lazy><DistributionEntryPage /></Lazy></FillGate> },
          // Older links.
          { path: 'distribution/entry/:date', element: <FillGate page="distribution"><Lazy><DistributionEntryPage /></Lazy></FillGate> },
          { path: 'history', element: <RoleGate roles={site}><Lazy><SiteHistoryPage /></Lazy></RoleGate> },
          { path: 'tasks/daily', element: <DailyWorkGate><Lazy><DailyTasksPage /></Lazy></DailyWorkGate> },
          { path: 'watches', element: <PageGate page="watches"><Lazy><WatchesPage /></Lazy></PageGate> },
          { path: 'tasks', element: <PageGate page="tasks"><Lazy><TasksPage /></Lazy></PageGate> },
          { path: 'subscriber', element: <PageGate page="tasks"><Lazy><SubscriberPage /></Lazy></PageGate> },
          { path: 'tasks/seal-work', element: <PageGate page="seal-work"><Lazy><SealWorkPage /></Lazy></PageGate> },
          {
            path: 'attendance',
            element: <AttendanceIndex />,
          },
          { path: 'readings', element: <ReadingsGate><Lazy><ReadingsPage /></Lazy></ReadingsGate> },
          { path: 'seals', element: <SealsGate><Lazy><SealIssuePage /></Lazy></SealsGate> },
          { path: 'seals/recent', element: <SealsGate><Lazy><SealRecentPage /></Lazy></SealsGate> },
          { path: 'seals/unrecorded', element: <SealsGate><Lazy><SealUnrecordedPage /></Lazy></SealsGate> },
          { path: 'seals/log', element: <SealsGate><Lazy><SealLogPage /></Lazy></SealsGate> },
          { path: 'reports', element: <RoleGate roles={managers}><Lazy><ReportsPage /></Lazy></RoleGate> },
          { path: 'settings', element: <RoleGate roles={managers}><Lazy><SettingsPage /></Lazy></RoleGate> },
          { path: 'permissions', element: <Navigate to="/settings?tab=permissions" replace /> },
          { path: 'my-tasks', element: <RoleGate roles={['technician']}><Lazy><MyTasksPage /></Lazy></RoleGate> },
          { path: 'my-attendance', element: <Lazy><MyAttendancePage /></Lazy> },
          { path: 'account', element: <Lazy><Account /></Lazy> },
          { path: 'more', element: <Lazy><More /></Lazy> },
          { path: 'guide', element: <Lazy><Guide /></Lazy> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
])
