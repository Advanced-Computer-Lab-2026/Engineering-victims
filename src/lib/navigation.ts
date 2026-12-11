import type { ComponentType } from 'react';
import {
  Bell,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  ClipboardX,
  Contact,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Layers,
  ScrollText,
  SlidersHorizontal,
  Scale,
  TriangleAlert,
  Briefcase,
  UserCog,
  Users,
  Video,
  Wallet,
  Receipt,
  ArrowRightLeft,
  Sparkles,
} from 'lucide-react';
import type { Role, StudentType } from './types';

/**
 * The single source of truth for navigation.
 *
 * The sidebar and the dashboard "Getting started" grid both read this list, so
 * a page added here appears in both for exactly the same roles — the dashboard
 * cannot fall behind the sidebar the way it did when it carried its own copy.
 *
 * Rendering stays in the components: this module only describes destinations
 * and who may see them.
 */
/** Sidebar sections, in display order. Empty sections are not shown. */
export const NAV_GROUPS = ['Overview', 'Schedule', 'Studies', 'People', 'Requests', 'Catalogue', 'Finance', 'Account'] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export interface NavItem {
  to: string;
  group: NavGroup;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** One-line explanation shown on the dashboard tile. The sidebar ignores it. */
  description?: string;
  /** Roles allowed to see the item. Omit to show it to everyone. */
  roles?: Role[];
  /** Further limits a student item to these student types, e.g. the wallet. */
  studentTypes?: StudentType[];
  /** Per-role overrides for `label`, e.g. "Students" is "My Students" for an Advisor. */
  labels?: Partial<Record<Role, string>>;
  /**
   * Marks a destination that is not built yet. It stays visible but inert, so
   * the nav does not grow dead links that bounce the user to the login page.
   */
  unavailable?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/dashboard', group: 'Overview',
    label: 'Dashboard',
    icon: LayoutDashboard,
    description: 'Overview and shortcuts for everything your role can reach.',
  },
  { to: '/billing', group: 'Finance', label: 'Installment Billing', labels: { Student: 'My Installments' }, icon: Wallet,
    roles: ['Student', 'Coordinator', 'Administrator'], description: 'University installments, charges and recorded payments.' },
  {
    to: '/my-extra-hours-requests', group: 'Requests', label: 'My Extra-hours Requests', icon: ClipboardList,
    roles: ['Student'], studentTypes: ['Advising Student'], description: 'View approved extra-hours requests and itemized costs.',
  },
  {
    to: '/extra-hours-requests', group: 'Requests', label: 'Extra-hours Requests', icon: ClipboardList,
    roles: ['Coordinator'], description: 'Review extra-hours requests, eligibility checks and itemized costs.',
  },
  // Req 65-66: Coordinator list and search of mandatory-course removal requests
  {
    to: '/coordinator/mandatory-removals', group: 'Requests', label: 'Mandatory-course Removals', icon: ClipboardX,
    roles: ['Coordinator'], description: 'View and search the requests to remove a mandatory course from a student.',
  },
  // Req 98-102, 127
  {
    to: '/extra-hours-finance', group: 'Finance', label: 'Extra-hours Payments', icon: Receipt,
    roles: ['Coordinator', 'Administrator'], description: 'Search, filter, refund or cancel and export extra-hours payments and deferred charges.',
  },
  // Req 122: Coordinator pending-work dashboard
  {
    to: '/coordinator/pending-work', group: 'Overview',
    label: 'Pending-Work Dashboard',
    icon: Layers,
    roles: ['Coordinator', 'Administrator'],
    description: "Every student's workflow status, blocking step and awaiting requests grouped by student type, request type and Advisor.",
  },
  {
    to: '/coordinator/queue', group: 'Overview',
    label: 'Approval Queue',
    icon: Bell,
    roles: ['Coordinator', 'Administrator'],
    description: 'Work waiting on your decision — reviews, swaps and slot changes.',
  },
  // Req 123–125: Global schedule activity history for Coordinator / Administrator
  {
    to: '/schedule-history', group: 'Schedule',
    label: 'Schedule History',
    icon: ScrollText,
    roles: ['Coordinator', 'Administrator'],
    description: 'Automatically recorded history of advising schedule processing and reopening actions.',
  },
  // FR-01 – FR-12: the Coordinator's exam conflict detection and resolution workspace.
  {
    to: '/exam-conflicts', group: 'Schedule',
    label: 'Exam Conflicts',
    icon: TriangleAlert,
    roles: ['Coordinator', 'Administrator'],
    description: 'Import exam sittings, detect conflicts across every enrolled student, resolve them and publish versioned timetables.',
  },
  // Internship Verification System: register, evidence, advisor review and completion decision.
  {
    to: '/internships', group: 'Studies',
    label: 'Internship Verification',
    labels: { Student: 'My Internships', Advisor: 'Assigned Internships' },
    icon: Briefcase,
    roles: ['Student', 'Advisor', 'Coordinator', 'Administrator'],
    description: 'Register internships, upload company evidence, log and review hours and reports, and record the completion decision.',
  },
  // Group Project Matchmaking: per-course team formation, private code requests, autofill and 1-day notice review.
  {
    to: '/projects', group: 'Studies',
    label: 'Group Projects',
    icon: Users,
    roles: ['Student', 'Advisor', 'Coordinator', 'Administrator'],
    description: 'Host or join course project teams, opt into post-deadline autofill, and manage 1-day notice merges.',
  },
  {
    to: '/students', group: 'People',
    label: 'Students',
    icon: Users,
    // An Advisor is shown their own assigned students, not the whole school.
    labels: { Advisor: 'My Students' },
    roles: ['Coordinator', 'Administrator', 'Advisor'],
    description: 'Search, filter and review the scheduling workflow for every student.',
  },
  {
    to: '/schedule-templates', group: 'Schedule',
    label: 'Schedule Groups',
    icon: CalendarRange,
    roles: ['Coordinator', 'Administrator'],
    description: 'Standard schedule templates per major, semester and group.',
  },
  // Req 50: the school-wide list, next to the Advisor's own roster above.
  {
    to: '/advising-students', group: 'People',
    label: 'All Advising Students',
    icon: GraduationCap,
    roles: ['Advisor'],
    description: 'Every advising student in the school, not only the ones assigned to you.',
  },
  {
    to: '/course-availability', group: 'Schedule',
    label: 'Course Slot Availability',
    icon: BookOpen,
    roles: ['Advisor', 'Coordinator'],
    description: 'Select a course to review its lecture, tutorial and lab slots and remaining capacity.',
  },
  // Req 103-113: Advisors build plans; Coordinators review submitted plans.
  {
    to: '/graduation-plans', group: 'People',
    label: 'Graduation Plans',
    icon: GraduationCap,
    roles: ['Advisor', 'Coordinator'],
    description: 'Advisors build plans; Coordinators review submissions and track decisions.',
  },
  // Req 43: Advisors see their assigned students' requests; Coordinators see all.
  {
    to: '/slot-change-review', group: 'Requests',
    label: 'Slot-Change Requests',
    icon: ClipboardList,
    roles: ['Advisor', 'Coordinator'],
    description: 'Advising-student slot-change requests, their statuses and outcomes.',
  },
  {
    to: '/exit-exam-requests', group: 'Requests',
    label: 'Exit-exam Requests',
    icon: GraduationCap,
    roles: ['Coordinator'],
    description: 'Review exit-exam requests for a single remaining failed course.',
  },
  {
    to: '/semester-standings', group: 'People',
    label: 'Semester Standings',
    icon: Scale,
    roles: ['Coordinator', 'Administrator'],
    description: "Finalize advising students' semester GPA and review probation history.",
  },
  // Matches the /advisors route guard, so the item is not hidden from a role
  // that is allowed to open the page.
  {
    to: '/advisors', group: 'People',
    label: 'Advisors',
    icon: UserCog,
    roles: ['Coordinator', 'Administrator'],
    description: 'Add advisors to the advising system or remove them.',
  },
  {
    to: '/terms', group: 'Catalogue',
    label: 'Academic Terms',
    icon: CalendarDays,
    roles: ['Administrator'],
    description: 'Create terms and set registration and advising deadlines.',
  },
  {
    to: '/courses', group: 'Catalogue',
    label: 'Course Catalogue',
    icon: BookOpen,
    roles: ['Administrator'],
    description: 'Course codes, credit hours, types and prerequisites.',
  },
  // The route existed with no nav entry, so the offerings seeded for each term
  // were only reachable by typing the URL.
  {
    to: '/offerings', group: 'Catalogue',
    label: 'Course Offerings',
    icon: Layers,
    roles: ['Administrator'],
    description: 'Publish, duplicate and manage offerings and their lecture, tutorial and lab slots.',
  },
  // Req 89: Normal Students have no wallet, so the item is hidden from them.
  {
    to: '/wallet', group: 'Finance',
    label: 'My Wallet',
    icon: Wallet,
    roles: ['Student'],
    studentTypes: ['Advising Student'],
    description: 'Balance, transactions and extra-hours requests.',
  },
  {
    to: '/my-graduation-plan', group: 'Studies',
    label: 'My Graduation Plan',
    icon: GraduationCap,
    roles: ['Student'],
    studentTypes: ['Advising Student'],
    description: 'View the graduation plan accepted by the Coordinator.',
  },
  // Sprint 3 extra feature: routes to graduation, explained by Gemini when configured.
  {
    to: '/academic-path', group: 'Studies',
    label: 'AI Academic Path',
    icon: Sparkles,
    roles: ['Student'],
    description: 'Compare routes to graduation, see what to take first and when you could finish.',
  },
  // Req 32: both student types see their own registered courses and credits.
  {
    to: '/my-courses', group: 'Studies',
    label: 'My Registered Courses',
    icon: BookOpen,
    roles: ['Student'],
    description: 'Your registered courses and the credit hours behind each one.',
  },
  // Req 34: Normal Students can view eligible groups for whole-schedule swap.
  {
    to: '/eligible-swap-groups', group: 'Schedule',
    label: 'Eligible Swap Groups',
    icon: ArrowRightLeft,
    roles: ['Student'],
    studentTypes: ['Normal Student'],
    description: 'View other groups with the same courses for schedule swapping.',
  },
  // Req 35–39: Normal Students submit, view, complete, and withdraw whole-schedule swaps.
  {
    to: '/swaps', group: 'Schedule',
    label: 'Schedule Swaps',
    icon: ArrowRightLeft,
    roles: ['Student'],
    studentTypes: ['Normal Student'],
    description: 'Submit a whole-schedule swap request, complete an open peer swap, or withdraw your request.',
  },
  // Req 41: Advising Students follow their slot-change requests and responses.
  {
    to: '/slot-change-requests', group: 'Requests',
    label: 'My Slot-Change Requests',
    icon: ClipboardList,
    roles: ['Student'],
    studentTypes: ['Advising Student'],
    description: 'Your slot-change requests, their statuses and the Advisor or Coordinator response.',
  },
  // Req 54: staff reach a student's history from the student lists instead.
  {
    to: '/academic-history', group: 'Studies',
    label: 'Academic History',
    icon: ScrollText,
    roles: ['Student'],
    studentTypes: ['Advising Student'],
    description: 'Grades, credit hours and standing, term by term.',
  },
  // Req 55: staff reach a student's transcript from their academic history.
  {
    to: '/transcript', group: 'Studies',
    label: 'Transcript',
    icon: FileText,
    roles: ['Student'],
    studentTypes: ['Advising Student'],
    description: 'Pick an academic year to see its Winter, Spring, Summer and makeup results.',
  },
  // Req 57: only Advising Students have their schedule built by an Advisor.
  {
    to: '/preferences', group: 'Schedule',
    label: 'Scheduling Preferences',
    icon: SlidersHorizontal,
    roles: ['Student'],
    studentTypes: ['Advising Student'],
    description: 'Rank the slots your advisor should build your draft around.',
  },
  // Online advising meetings (Google Meet or a pasted Meet, Zoom or Teams link).
  {
    to: '/meetings',
    group: 'Studies',
    label: 'Meetings',
    icon: Video,
    roles: ['Advisor', 'Coordinator', 'Student'],
    studentTypes: ['Advising Student'],
    description: 'Online advising meetings: schedule one, join it, or cancel it.',
  },
  {
    to: '/notifications', group: 'Account',
    label: 'Notifications',
    icon: Bell,
    description: 'Updates from every workflow, ready to mark as read.',
  },
  // Req 31: staff open a student's schedule from the student lists instead.
  {
    to: '/schedule', group: 'Schedule',
    label: 'My Schedule',
    icon: CalendarDays,
    roles: ['Student'],
    description: 'Your weekly timetable for the current term.',
  },
  // FR-07/FR-09: read-only exam timetable for students, Advisors and oversight.
  {
    to: '/exam-timetable', group: 'Schedule',
    label: 'Exam Timetable',
    labels: { Student: 'My Exam Timetable' },
    icon: CalendarClock,
    roles: ['Student', 'Advisor', 'Coordinator', 'Administrator'],
    description: 'Published exam dates, rooms and conflict status. Students can report an issue; Advisors see assigned students read-only.',
  },
  {
    to: '/profile', group: 'Account',
    label: 'My Profile',
    icon: Contact,
    description: 'Your account details, role and directory record.',
  },
];

/**
 * The items one account may see, in list order.
 *
 * Shared by the sidebar and the dashboard so both stay in step. `role` may be
 * null while the session is still loading, which hides the role-gated items
 * rather than briefly flashing them.
 */
export const visibleNavItems = (role: Role | null, studentType: StudentType | null = null): NavItem[] =>
  NAV_ITEMS.filter(
    (item) =>
      (!item.roles || (role !== null && item.roles.includes(role))) &&
      // A student type only narrows what students see; staff items shared with
      // students (e.g. Meetings) stay visible to staff.
      (!item.studentTypes || role !== 'Student' || (studentType !== null && item.studentTypes.includes(studentType)))
  );

/** The label a given role reads, honouring per-role overrides. */
export const navLabel = (item: NavItem, role: Role | null): string =>
  (role !== null && item.labels?.[role]) || item.label;
/** Visible items split into sidebar sections, in NAV_GROUPS order. */
export const groupedNavItems = (items: NavItem[]) =>
  NAV_GROUPS.map((group) => ({ group, items: items.filter((item) => item.group === group) })).filter(
    (section) => section.items.length > 0
  );

/** The most specific item for a path, e.g. /students/123 -> Students. Feeds the page title and breadcrumb. */
export const navItemForPath = (pathname: string): NavItem | undefined =>
  NAV_ITEMS.filter((item) => pathname === item.to || pathname.startsWith(`${item.to}/`)).sort(
    (a, b) => b.to.length - a.to.length
  )[0];
