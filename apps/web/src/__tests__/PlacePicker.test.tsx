import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';

import { PlacePicker, type PlacePickerProps, type PlaceSelection } from '../pages/properties/PlacePicker';
import { housePlaces, place, responses } from './propertiesFixtures';

function renderPicker({
  permissions = ['places:read', 'places:write'],
  answers = {} as Record<string, unknown>,
  onSubmit = undefined as (() => void) | undefined,
  ...props
}: Partial<PlacePickerProps> & { permissions?: string[]; answers?: Record<string, unknown>; onSubmit?: () => void } = {}) {
  const host = createTestPlatformHost({ permissions, responses: { ...responses, ...answers } });
  const onChange = vi.fn();
  function Form() {
    const [value, setValue] = useState<PlaceSelection | null>(null);
    return (
      <form onSubmit={onSubmit}>
        <PlacePicker
          {...props}
          value={value}
          onChange={(next) => {
            setValue(next);
            onChange(next);
          }}
        />
      </form>
    );
  }
  render(
    <PlatformHostProvider host={host}>
      <Form />
    </PlatformHostProvider>,
  );
  const input = screen.getByRole('combobox', { name: 'Place' });
  const open = async () => {
    await waitFor(() => expect(host.requests.length).toBeGreaterThan(2));
    input.focus();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await screen.findByRole('listbox');
  };
  const type = (text: string) => fireEvent.change(input, { target: { value: text } });
  const options = () => screen.getAllByRole('option').map((option) => option.textContent);
  return { host, onChange, input, open, type, options };
}

describe('PlacePicker', () => {
  it('searches as you type and shows the full path, so two "Shelf 1" differ', async () => {
    const { open, type, options } = renderPicker();
    await open();

    type('shelf');

    await waitFor(() =>
      expect(options()).toEqual(['Hillside house › Pantry › Rack › Shelf 1', 'Hillside house › Garage › Shelf 1', 'Add "shelf"']),
    );
    type('garage shelf');
    expect(options()).toEqual(['Hillside house › Garage › Shelf 1', 'Add "garage shelf"']);
  });

  it('disables a branch and offers a property itself when asked', async () => {
    const { open } = renderPicker({ disabledBranchId: 'rack', allowTopLevel: true });
    await open();

    expect(await screen.findByRole('option', { name: 'Hillside house › Pantry' })).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('option', { name: 'Hillside house › Pantry › Rack' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('option', { name: 'Hillside house › Pantry › Rack › Shelf 1' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('option', { name: 'Lake cabin' })).toBeInTheDocument();
  });

  it('is usable by keyboard only', async () => {
    const { open, type, input, onChange } = renderPicker();
    await open();
    type('garage');
    await screen.findByRole('option', { name: 'Hillside house › Garage' });

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith({ propertyId: 'h', placeId: 'gshelf' });
    expect(input).toHaveValue('Hillside house › Garage › Shelf 1');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('adds a place without submitting the form around it', async () => {
    const drawer = place({ id: 'drawer', name: 'Drawer', parentId: 'garage', path: ['Garage', 'Drawer'] });
    let added = false;
    const onSubmit = vi.fn();
    const { host, open, type, input, onChange } = renderPicker({
      onSubmit,
      answers: {
        'POST /places': () => {
          added = true;
          return drawer;
        },
        'GET /properties/h/places': () => (added ? [...housePlaces, drawer] : housePlaces),
      },
    });
    await open();
    type('Drawer');
    fireEvent.click(await screen.findByRole('option', { name: 'Add "Drawer"' }));

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('textbox', { name: /Name/ })).toHaveValue('Drawer');
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Inside' }));
    fireEvent.click(screen.getByRole('option', { name: 'Hillside house › Garage' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Add place' }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ propertyId: 'h', placeId: 'drawer' }));
    expect(host.requests.find((r) => r.method === 'POST')?.body).toEqual({ propertyId: 'h', parentId: 'garage', name: 'Drawer', kind: 'room' });
    expect(input).toHaveValue('Hillside house › Garage › Drawer');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('offers no "add" to someone who cannot edit', async () => {
    const { open, type } = renderPicker({ permissions: ['places:read'] });
    await open();

    type('nothing like this');

    expect(await screen.findByText('No options')).toBeInTheDocument();
  });

  it('lists a place and what is inside it first', async () => {
    const { open, options } = renderPicker({ firstBranchId: 'garage' });
    await open();
    expect(options()[0]).toBe('Hillside house › Garage');
  });
});
