import { fireEvent, render, screen } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { takeHandedOver } from '../pages/capture/handoff';
import { CaptureButton } from '../pages/inventory/CaptureButton';
import { invented } from './uploadFixtures';

function Address() {
  return <div data-testid="address">{useLocation().pathname}</div>;
}

function renderButton(permissions: string[]) {
  const host = createTestPlatformHost({ permissions, features: { ai: true } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={['/inventory']}>
        <CaptureButton />
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('CaptureButton', () => {
  it('is a link to /capture, and absent without capture:use', () => {
    renderButton(['capture:use']);
    expect(screen.getByRole('link', { name: 'Capture' })).toHaveAttribute('href', '/capture');
  });

  it('is not offered to a viewer', () => {
    renderButton(['inventory:read']);
    expect(screen.queryByText('Capture')).not.toBeInTheDocument();
  });

  it('on a phone takes the photo first and hands it to /capture', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }));
    renderButton(['capture:use']);
    expect(screen.getByRole('button', { name: 'Capture' })).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('capture-camera'), { target: { files: [invented('drill.jpg')] } });
    expect(screen.getByTestId('address')).toHaveTextContent('/capture');
    expect(takeHandedOver().map((file) => file.name)).toEqual(['drill.jpg']);
  });
});
