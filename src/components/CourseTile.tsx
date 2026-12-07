import React from 'react';

interface DepartmentStyle {
  container: string;
  onContainer: string;
  ink: string;
  border: string;
  bar: string;
  /** A pattern class from index.css, so the department never depends on hue alone. */
  pattern: string | null;
}

/** Department colour by course-code prefix (decisions/008). CSEN is the brand primary. */
const DEPARTMENTS: Record<string, DepartmentStyle> = {
  CSEN: {
    container: 'bg-primary-container',
    onContainer: 'text-on-primary-container',
    ink: 'text-primary',
    border: 'border-primary',
    bar: 'bg-primary',
    pattern: 'dept-pattern-dots',
  },
  MATH: {
    container: 'bg-dept-math-container',
    onContainer: 'text-on-dept-math-container',
    ink: 'text-dept-math',
    border: 'border-dept-math',
    bar: 'bg-dept-math',
    pattern: 'dept-pattern-stripes',
  },
  DMET: {
    container: 'bg-dept-dmet-container',
    onContainer: 'text-on-dept-dmet-container',
    ink: 'text-dept-dmet',
    border: 'border-dept-dmet',
    bar: 'bg-dept-dmet',
    pattern: 'dept-pattern-rings',
  },
};

/** Every other prefix stays neutral: no colour, no pattern. */
const NEUTRAL: DepartmentStyle = {
  container: 'bg-surface-container-highest',
  onContainer: 'text-on-surface',
  ink: 'text-outline',
  border: 'border-outline',
  bar: 'bg-outline',
  pattern: null,
};

export const departmentStyle = (courseCode: string): DepartmentStyle =>
  DEPARTMENTS[courseCode.match(/^[A-Za-z]+/)?.[0].toUpperCase() ?? ''] ?? NEUTRAL;

/** The department mark on its own: patterned for the three departments, solid for the rest. */
export const DeptSwatch: React.FC<{ courseCode: string; className?: string }> = ({
  courseCode,
  className = 'h-3 w-3',
}) => {
  const dept = departmentStyle(courseCode);
  return (
    <span
      aria-hidden
      className={`shrink-0 rounded-sm ${dept.ink} ${dept.pattern ? `dept-pattern ${dept.pattern}` : 'bg-current'} ${className}`}
    />
  );
};

/** A course code chip in its department colour, with the pattern swatch beside the code. */
const CourseTile: React.FC<{ courseCode: string; className?: string }> = ({ courseCode, className = '' }) => {
  const dept = departmentStyle(courseCode);
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-caption font-semibold ${dept.container} ${dept.onContainer} ${className}`}
    >
      <DeptSwatch courseCode={courseCode} />
      {courseCode}
    </span>
  );
};

export default CourseTile;
