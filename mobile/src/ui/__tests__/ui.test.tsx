import { fireEvent, render, screen } from '@testing-library/react-native';
import { Button, Check, Input, Segmented } from '@/ui';

test('a busy button cannot be pressed twice', async () => {
  const press = jest.fn();
  await render(<Button title="Book visit" busy onPress={press} />);
  const button = screen.getByRole('button', { name: 'Book visit' });
  await fireEvent.press(button);
  expect(press).not.toHaveBeenCalled();
  expect(button).toBeBusy();
});

test('an error takes the place of the hint and is announced', async () => {
  await render(<Input label="Password" hint="At least 10 characters." error="That password is too easy to guess." />);
  expect(screen.getByRole('alert')).toHaveTextContent('That password is too easy to guess.');
  expect(screen.queryByText('At least 10 characters.')).toBeNull();
});

test('choices say which one is chosen', async () => {
  const choose = jest.fn();
  const options = [
    { value: 'open', label: 'Open' },
    { value: 'closed', label: 'Closed' },
  ];
  await render(<Segmented label="Show" value="open" onChange={choose} options={options} />);
  expect(screen.getByRole('radio', { name: 'Open' })).toBeChecked();
  await fireEvent.press(screen.getByRole('radio', { name: 'Closed' }));
  expect(choose).toHaveBeenCalledWith('closed');
});

test('a check box reports the opposite of what it was', async () => {
  const change = jest.fn();
  await render(<Check label="Bring your reports" checked onChange={change} />);
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Bring your reports' }));
  expect(change).toHaveBeenCalledWith(false);
});
