export type Role =
  | 'admin'
  | 'manager'
  | 'generation_operator'
  | 'distribution_supervisor'
  | 'technician'
  | 'staff'

export interface Employee {
  id: string
  fullName: string
  phone: string | null
  role: Role
  isActive: boolean
  tracksAttendance: boolean
  /** Has a phone + PIN login (real mode; demo accounts always do). */
  hasLogin?: boolean
  /** Office hours for attendance (full day or بطالة). */
  scheduleId?: number | null
  /** What they do (نائب المدير، محاسبة، فني...); shown instead of the system role when set. */
  jobTitle?: string | null
  /** Country code their WhatsApp is registered with. */
  waCode?: 970 | 972
  /** May use the two seals pages (the manager and the admin always may). */
  canSeals?: boolean
  /** Pages the manager opened for this person to look at (generation, distribution, tasks, attendance). */
  pages?: string[]
  /** The name of this technician's sheet in the seals usage file. */
  sealsSheet?: string | null
  /** Deleted by the branch manager: out of every list, waiting in the trash. */
  deletedAt?: string | null
}

/** The seals pages: managers, and anyone the admin gave the permission. */
export const usesSeals = (e: Pick<Employee, 'role' | 'canSeals'>) => e.role === 'admin' || e.role === 'manager' || !!e.canSeals

/** The job title when there is one, else the system role. */
export const titleOf = (e: Pick<Employee, 'jobTitle' | 'role'>) => e.jobTitle || roleLabel[e.role]

export const roleLabel: Record<Role, string> = {
  admin: 'مسؤول النظام',
  manager: 'المدير',
  generation_operator: 'موظف موقع التوليد',
  distribution_supervisor: 'موظف موقع التوليد (التوزيع)',
  technician: 'فني',
  staff: 'موظف',
}

export const isManagerRole = (role: Role) => role === 'admin' || role === 'manager'

/**
 * The people at the generation site. They fill both daily forms (generation report and
 * distribution sheet) and see nothing else. The two role names are kept for older records.
 */
export const SITE_ROLES: Role[] = ['generation_operator', 'distribution_supervisor']
export const isSiteRole = (role: Role) => SITE_ROLES.includes(role)

/** The pages a manager can open for someone to look at, in the order shown. */
export const GRANTABLE_PAGES = [
  { key: 'generation', label: 'التوليد', to: '/generation' },
  { key: 'distribution', label: 'التوزيع', to: '/distribution' },
  { key: 'tasks', label: 'المهام', to: '/tasks' },
  { key: 'seal-work', label: 'كشف أعمال الأختام', to: '/tasks/seal-work' },
  { key: 'attendance', label: 'الحضور', to: '/attendance' },
  { key: 'watches', label: 'الساعات', to: '/watches' },
  { key: 'readings', label: 'القراءات', to: '/readings' },
  { key: 'readings-admin', label: 'مسؤول القراءات', to: '/readings' },
] as const
export type PageKey = (typeof GRANTABLE_PAGES)[number]['key']

/**
 * What a person may do inside the tasks page. Everyone with the page can do all of it; the manager closes a part
 * for someone in «الصلاحيات» (the closed part is kept as «tasks-no-<part>» in their pages).
 */
export const TASK_PARTS = [
  { key: 'prepare', label: 'تجهيز وإنشاء مهمة', hint: 'زرّا «تجهيز مهمة» و«مهمة جديدة» وتعديل/حذف المجهّزة' },
  { key: 'give', label: 'إعطاء الفني وتحويل المهمة', hint: '«أعطيها لفني» والإرسال وتحويل مهمة بين الفنيين' },
  { key: 'archive', label: 'الأرشيف والكشوف', hint: 'أرشيف الفنيين وكشف الإنجاز وملف المشترك' },
  { key: 'cancel', label: 'إلغاء وإنجاز', hint: 'إلغاء المهمة وتسجيل إنجازها نيابة عن الفني' },
] as const
export type TaskPart = (typeof TASK_PARTS)[number]['key']
export const canTaskPart = (e: Pick<Employee, 'role' | 'pages'>, part: TaskPart) => e.role === 'admin' || e.role === 'manager' || !e.pages?.includes(`tasks-no-${part}`)

/** Managers see every page; anyone else only the pages given to them. */
export const hasPage = (e: Pick<Employee, 'role' | 'pages'>, key: PageKey) => e.role === 'admin' || e.role === 'manager' || !!e.pages?.includes(key)

/** The tasks office can open the daily statement when granted both source pages. */
export const canViewDailyWork = (e: Pick<Employee, 'role' | 'pages'>) =>
  e.role === 'manager' || (e.role === 'staff' && hasPage(e, 'tasks') && hasPage(e, 'seal-work'))
