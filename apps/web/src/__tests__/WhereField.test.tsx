import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import { WhereField, type WhereValue } from '../pages/capture/WhereField';
import type { Places } from '../pages/capture/usePlaces';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';

const empty = { options: [], properties: [], loaded: false, error: null, load: async () => {} } as unknown as Places;
const loaded = { ...empty, loaded: true, options: [{ placeId: 'garage', propertyId: 'h', label: 'House / Garage', path: ['Garage'], propertyName: 'House', name: 'Garage' }] } as unknown as Places;

describe('WhereField', () => {
  it('takes the one place that fits words typed before the places loaded', async () => {
    const onChange = vi.fn();
    function Field({ places }: { places: Places }) {
      const [value, setValue] = useState<WhereValue>({ placeId: null, unresolved: false });
      return <WhereField label="Where" places={places} value={value} onChange={(next) => (onChange(next), setValue(next))} />;
    }
    const host = createTestPlatformHost({});
    const view = (places: Places) => (
      <PlatformHostProvider host={host}>
        <Field places={places} />
      </PlatformHostProvider>
    );
    const { rerender } = render(view(empty));

    fireEvent.change(screen.getByRole('textbox', { name: 'Where' }), { target: { value: 'garage' } });
    expect(onChange).toHaveBeenLastCalledWith({ placeId: null, unresolved: true });
    rerender(view(loaded));

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ placeId: 'garage', unresolved: false }));
  });
});
