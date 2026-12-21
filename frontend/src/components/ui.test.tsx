import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Field, Input, Staff } from './ui';

describe('Staff', () => {
  it('describes every step in words for screen readers', () => {
    render(
      <Staff
        steps={[
          { key: 'intake', state: 'done' },
          { key: 'records', state: 'done' },
          { key: 'brief', state: 'done' },
          { key: 'review', state: 'flag' },
          { key: 'instructions', state: 'empty' },
        ]}
      />,
    );
    const staff = screen.getByRole('img');
    expect(staff).toHaveAccessibleName(/Review: needs attention, conflict or flag/);
    expect(staff).toHaveAccessibleName(/Instructions: not started/);
    expect(staff.querySelectorAll('i.fill-clash')).toHaveLength(1);
  });
});

describe('Field', () => {
  it('labels the control and announces its error', () => {
    render(
      <Field label="Email" error="Enter a valid email address.">
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a valid email address.');
  });
});
