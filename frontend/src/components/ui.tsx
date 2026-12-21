import * as RDialog from '@radix-ui/react-dialog';
import * as RTooltip from '@radix-ui/react-tooltip';
import { X } from 'lucide-react';
import {
  cloneElement,
  forwardRef,
  isValidElement,
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import type { StepKey, StepState } from '../lib/types';
import { useTitle } from '../lib/useTitle';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/* ---------- Buttons ---------- */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'danger' | 'ghost' | 'icon';
  size?: 'md' | 'sm';
  busy?: boolean;
  block?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size = 'md', busy, block, className, disabled, type = 'button', children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        'btn',
        variant !== 'default' && `btn-${variant}`,
        size === 'sm' && 'btn-sm',
        block && 'btn-block',
        className,
      )}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {children}
    </button>
  );
});

export function Tip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <RTooltip.Root delayDuration={350}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content className="tooltip" sideOffset={6}>
          {label}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

export function IconButton({ label, children, ...rest }: ButtonProps & { label: string }) {
  return (
    <Tip label={label}>
      <Button variant="icon" aria-label={label} {...rest}>
        {children}
      </Button>
    </Tip>
  );
}

/* ---------- Fields ---------- */

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactElement;
  className?: string;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy,
      })
    : children;
  return (
    <div className={cx('field', className)}>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {control}
      {hint && !error ? (
        <span id={`${id}-hint`} className="field-hint">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={`${id}-err`} className="field-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cx('input', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest },
  ref,
) {
  return <textarea ref={ref} className={cx('textarea', className)} dir="auto" {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, ...rest },
  ref,
) {
  return <select ref={ref} className={cx('select', className)} {...rest} />;
});

export function Check({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function FormError({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <div className="form-error" role="alert">
      {error}
    </div>
  );
}

/* ---------- Notation ---------- */

export const STEP_LABEL: Record<StepKey, string> = {
  intake: 'Visit details',
  records: 'Records',
  brief: 'Brief',
  review: 'Review',
  instructions: 'Instructions',
};

const FILL: Record<StepState, string> = {
  done: 'fill-done',
  current: 'fill-you',
  flag: 'fill-clash',
  empty: 'fill-none',
  busy: 'fill-busy',
  stale: 'fill-stale',
};

const STATE_WORD: Record<StepState, string> = {
  done: 'done',
  current: 'needs attention',
  flag: 'needs attention, conflict or flag',
  empty: 'not started',
  busy: 'processing',
  stale: 'out of date',
};

export function fillFor(state: StepState): string {
  return FILL[state];
}

/** The five-step staff. Fill carries state, so it reads without colour; the label carries it for screen readers. */
export function Staff({
  steps,
  size,
  flagAsClash = true,
}: {
  steps: { key: StepKey; state: StepState }[];
  size?: 'sm' | 'lg';
  flagAsClash?: boolean;
}) {
  const summary = steps.map((s) => `${STEP_LABEL[s.key]}: ${STATE_WORD[s.state]}`).join('; ');
  return (
    <span className={cx('staff', size && `staff-${size}`)} role="img" aria-label={summary} title={summary}>
      {steps.map((s) => (
        <i key={s.key} className={s.state === 'flag' && !flagAsClash ? 'fill-wait' : FILL[s.state]} />
      ))}
    </span>
  );
}

export function Mark({ fill, className }: { fill: string; className?: string }) {
  return <i className={cx('mark', fill, className)} aria-hidden="true" />;
}

export function Legend({ compact }: { compact?: boolean }) {
  const items: [string, string][] = [
    ['fill-done', 'Done'],
    ['fill-you', 'Needs you'],
    ['fill-wait', 'With patient'],
    ['fill-clash', 'Conflict'],
  ];
  if (!compact) items.push(['fill-none', 'Not started']);
  return (
    <div className="legend label muted" aria-label="Legend">
      {items.map(([fill, label]) => (
        <span key={label}>
          <i className={fill} />
          {label}
        </span>
      ))}
    </div>
  );
}

export function Glyph({ className }: { className?: string }) {
  return <span className={cx('glyph', className)} aria-hidden="true" />;
}

/* ---------- Small pieces ---------- */

export function Avatar({
  initials,
  online,
  size = 34,
  label,
}: {
  initials: string;
  online?: boolean;
  size?: number;
  label?: string;
}) {
  return (
    <span
      className="avatar"
      data-online={online || undefined}
      style={{ ['--size' as string]: `${size}px` }}
      aria-label={label}
      role={label ? 'img' : undefined}
    >
      {initials}
    </span>
  );
}

export function Tag({ tone, children }: { tone?: 'ink' | 'clash' | 'solid'; children: ReactNode }) {
  return <span className={cx('tag', tone && `tag-${tone}`)}>{children}</span>;
}

export function Notice({
  tone,
  title,
  children,
  action,
}: {
  tone?: 'clash' | 'quiet';
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={cx('notice', tone && `notice-${tone}`)} role={tone === 'clash' ? 'alert' : undefined}>
      <Mark fill={tone === 'clash' ? 'fill-clash' : tone === 'quiet' ? 'fill-wait' : 'fill-you'} />
      <div className="stack" style={{ gap: 6 }}>
        <div className="strong">{title}</div>
        {children ? <div className="small">{children}</div> : null}
        {action ? <div style={{ marginTop: 4 }}>{action}</div> : null}
      </div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-staff" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <h3>{title}</h3>
      {children ? <p className="muted">{children}</p> : null}
      {action}
    </div>
  );
}

export function Skeleton({ lines = 3, height = 14 }: { lines?: number; height?: number }) {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" style={{ height, width: `${92 - i * 17}%` }} />
      ))}
    </div>
  );
}

export function PageHead({
  title,
  tab,
  sub,
  actions,
  small,
}: {
  title: ReactNode;
  /** Browser tab name, when the title is a person's name: names must not end up in the browser history. */
  tab?: string;
  sub?: ReactNode;
  actions?: ReactNode;
  small?: boolean;
}) {
  useTitle(tab ?? (typeof title === 'string' ? title : undefined));
  return (
    <header className="page-head">
      <div>
        <h1 className={cx('page-title', small && 'page-title-sm')}>{title}</h1>
        {sub ? <div className="page-sub">{sub}</div> : null}
      </div>
      {actions ? <div className="cluster">{actions}</div> : null}
    </header>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Something went wrong.';
  return (
    <Notice
      tone="clash"
      title="This did not load"
      action={
        retry ? (
          <Button size="sm" onClick={retry}>
            Try again
          </Button>
        ) : undefined
      }
    >
      {message}
    </Notice>
  );
}

/* ---------- Dialog ---------- */

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="dialog-overlay" />
        <RDialog.Content
          className={cx('dialog', wide && 'dialog-wide')}
          aria-describedby={description ? undefined : undefined}
        >
          <div className="dialog-head">
            <div className="stack" style={{ gap: 6 }}>
              <RDialog.Title>{title}</RDialog.Title>
              {description ? (
                <RDialog.Description className="muted small">{description}</RDialog.Description>
              ) : (
                <RDialog.Description className="visually-hidden">{title}</RDialog.Description>
              )}
            </div>
            <RDialog.Close asChild>
              <Button variant="icon" aria-label="Close">
                <X size={18} />
              </Button>
            </RDialog.Close>
          </div>
          <div className="dialog-body">{children}</div>
          {footer ? <div className="dialog-foot">{footer}</div> : null}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
