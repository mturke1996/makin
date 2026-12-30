import type { ReactNode } from 'react';
import { Avatar, Segmented } from '../../../design-system/primitives';
import { cn } from '../../../design-system/primitives/cn';
import { PERIODS, type AuditFilter, type PersonCount, type SectionId } from './auditView';

interface AuditFiltersProps {
  filter: AuditFilter;
  onChange: (patch: Partial<AuditFilter>) => void;
  people: PersonCount[];
  sections: { id: SectionId; label: string; count: number }[];
}

const ROLE: Record<string, string> = { admin: 'مدير النظام', employee: 'موظف' };

/** Period, people and parts of the company. Beside the list on wide screens, in a sheet on the others. */
export function AuditFilters({ filter, onChange, people, sections }: AuditFiltersProps) {
  return (
    <div className="space-y-6">
      <Block title="الفترة">
        <Segmented size="sm" aria-label="الفترة" options={[...PERIODS]} value={filter.period} onChange={(period) => onChange({ period })} />
      </Block>

      <Block title="من نفّذ العملية">
        {people.map((p) => (
          <Choice key={p.key} active={filter.person === p.key} count={p.count} onClick={() => onChange({ person: filter.person === p.key ? null : p.key })}>
            <Avatar name={p.name} size="sm" className="!h-8 !w-8" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{p.name}</span>
              {p.role && <span className="block text-2xs text-fg-muted">{ROLE[p.role] ?? p.role}</span>}
            </span>
          </Choice>
        ))}
      </Block>

      <Block title="القسم">
        {sections.map((s) => (
          <Choice key={s.id} active={filter.section === s.id} count={s.count} onClick={() => onChange({ section: filter.section === s.id ? null : s.id })}>
            <span className="min-w-0 flex-1 truncate font-medium">{s.label}</span>
          </Choice>
        ))}
      </Block>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-fg">{title}</h2>
      <div className="flex flex-col gap-0.5">{children}</div>
    </section>
  );
}

function Choice({ active, count, onClick, children }: { active: boolean; count: number; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-start text-sm transition-colors duration-fast ease-out',
        'focus:outline-none focus-visible:shadow-focus',
        active ? 'bg-accent-soft text-accent-ink' : 'text-fg-subtle hover:bg-surface-hover hover:text-fg',
      )}
    >
      {children}
      <span className={cn('flex-none text-xs tabular-nums', active ? 'font-semibold' : 'text-fg-muted')}>{count}</span>
    </button>
  );
}
