import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';

import { PhotoUploader, type PhotoUploaderProps } from '../uploads/PhotoUploader';
import { controlledParts, invented, uploadHost } from './uploadFixtures';

function show(props: PhotoUploaderProps = {}, responses: Record<string, unknown> = {}, permissions?: string[]) {
  const host = uploadHost(responses, permissions);
  const parts = controlledParts();
  const view = render(
    <MemoryRouter>
      <PlatformHostProvider host={host}>
        <PhotoUploader putPart={parts.putPart} {...props} />
      </PlatformHostProvider>
    </MemoryRouter>,
  );
  return { host, parts, view };
}

const choose = (...files: File[]) => fireEvent.change(screen.getByTestId('file-input'), { target: { files } });

describe('PhotoUploader', () => {
  it('shows each file uploading, failed with a retry, then saved', async () => {
    const next = vi.fn();
    const { parts } = show({ primaryAction: { label: 'Continue', onClick: next } });
    await screen.findByRole('button', { name: 'Choose photos' });
    choose(invented('jar.jpg'), invented('bulb.jpg'));

    await waitFor(() => expect(parts.calls).toHaveLength(2));
    expect(screen.getByText('0 of 2 saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await act(async () => parts.calls[0].finish());
    await act(async () => parts.calls[1].fail());

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 saved')).toBeInTheDocument();
    expect(screen.getByText(/Keep this screen open/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Failed\. Tap to retry/ }));
    await waitFor(() => expect(parts.calls).toHaveLength(3));
    await act(async () => parts.calls[2].finish());
    expect(await screen.findByText('2 of 2 saved')).toBeInTheDocument();
    expect(screen.getByText(/You can leave this screen/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(next).toHaveBeenCalledWith([expect.objectContaining({ id: 'e1' }), expect.objectContaining({ id: 'e1' })]);
  });

  it('says storage is not set up and offers no upload button', async () => {
    show({ primaryAction: { label: 'Continue', onClick: vi.fn() } }, { 'GET /storage/status': { configured: false } }, [
      'inventory:write',
      'storage_config:read',
    ]);
    expect(await screen.findByRole('alert')).toHaveTextContent('An administrator can set it up in Administration, Storage');
    expect(screen.getByRole('link', { name: 'Administration, Storage' })).toHaveAttribute('href', '/admin/settings/storage');
    expect(screen.queryByRole('button', { name: /Choose/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('file-input')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
  });

  it('takes a PDF only where documents are allowed', async () => {
    const pdf = invented('manual.pdf', 'application/pdf');
    const first = show();
    await screen.findByRole('button', { name: 'Choose photos' });
    choose(pdf);
    expect(screen.getByRole('alert')).toHaveTextContent('Only photos can be added here.');
    first.view.unmount();

    const { parts, host } = show({ allowDocuments: true, documentKind: 'manual' });
    await screen.findByRole('button', { name: 'Choose files' });
    choose(pdf);
    await waitFor(() => expect(parts.calls).toHaveLength(1));
    await act(async () => parts.calls[0].finish());
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(host.requests.find((r) => r.path === '/evidence')?.body).toMatchObject({ kind: 'manual' });
  });

  it('accepts dropped and pasted photos, and cancel stops them', async () => {
    const cancel = vi.fn();
    const { parts } = show({ onCancel: cancel });
    await screen.findByRole('button', { name: 'Choose photos' });

    fireEvent.drop(screen.getByRole('region', { name: 'Add photos' }), { dataTransfer: { files: [invented('dropped.jpg')] } });
    fireEvent.paste(document, { clipboardData: { files: [invented('pasted.jpg')] } });
    await waitFor(() => expect(parts.calls).toHaveLength(2));

    fireEvent.click(screen.getByRole('button', { name: 'Cancel dropped.jpg' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(parts.calls.every((call) => call.signal.aborted)).toBe(true);
    expect(cancel).toHaveBeenCalled();
  });

  it('is not there for someone who may only read', () => {
    const { view } = show({}, {}, ['inventory:read']);
    expect(view.container).toBeEmptyDOMElement();
  });
});
