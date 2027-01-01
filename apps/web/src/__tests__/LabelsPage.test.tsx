import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformHostProvider } from '@marinoscar/platform-web/core';
import { createTestApiError, createTestPlatformHost } from '@marinoscar/platform-web/testing';
import { create } from 'qrcode';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { LabelRedirectPage } from '../pages/properties/LabelRedirectPage';
import { LabelsPage } from '../pages/properties/LabelsPage';
import { PropertiesPage } from '../pages/properties/PropertiesPage';
import { housePlaces, place, responses } from './propertiesFixtures';

function Address() {
  const location = useLocation();
  return <div data-testid="address">{location.pathname + location.search}</div>;
}

function renderAt(path: string, { permissions = ['places:read', 'places:write'], answers = {} as Record<string, unknown> } = {}) {
  const host = createTestPlatformHost({ permissions, responses: { ...responses, ...answers } });
  render(
    <PlatformHostProvider host={host}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="properties" element={<PropertiesPage />}>
            <Route path=":propertyId" element={null} />
            <Route path=":propertyId/places/:placeId" element={null} />
          </Route>
          <Route path="properties/:propertyId/labels" element={<LabelsPage />} />
          <Route path="l/:code" element={<LabelRedirectPage />} />
        </Routes>
        <Address />
      </MemoryRouter>
    </PlatformHostProvider>,
  );
  return host;
}

const address = () => screen.getByTestId('address').textContent;
const codes = (within_: Element) => [...within_.querySelectorAll('svg[data-value]')];
const preview = () => screen.findByRole('region', { name: 'Preview' });
const printed = () => document.body.querySelector(':scope > .label-print-root')!;

describe('LabelsPage', () => {
  it('prints exactly the link, with no name in it', async () => {
    renderAt('/properties/h/labels?place=pantry');

    await preview();
    const links = codes(printed()).map((svg) => svg.getAttribute('data-value'));
    expect(links).toEqual(['pantry', 'rack', 'shelf'].map((code) => `${window.location.origin}/l/${code}`));

    // The drawing itself is that link's code (level M) with a 4-module quiet zone, black on white.
    const svg = codes(printed())[0]!;
    const { modules } = create(links[0]!, { errorCorrectionLevel: 'M' });
    const dark = [...modules.data].filter(Boolean).length;
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${modules.size + 8} ${modules.size + 8}`);
    expect(svg.querySelector('path')!.getAttribute('d')!.split('M').length - 1).toBe(dark);
    expect(svg.querySelector('rect')).toHaveAttribute('fill', '#ffffff');
    expect(svg.querySelector('path')).toHaveAttribute('fill', '#000000');
  });

  it('shows the names, how many, and where each sits', async () => {
    renderAt('/properties/h/labels?place=pantry');

    const labels = within(await preview());
    expect(screen.getByRole('heading', { level: 1, name: 'Labels for Pantry' })).toBeInTheDocument();
    expect(screen.getByText('3 places. Scan one with a phone to open it.')).toBeInTheDocument();
    expect(labels.getByText('Shelf 1')).toBeInTheDocument();
    expect(labels.getByText('Hillside house, Pantry, Rack')).toBeInTheDocument();
  });

  it('prints one place only, or the whole property', async () => {
    renderAt('/properties/h/labels?place=rack');

    await preview();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only this place' }));
    expect(codes(printed())).toHaveLength(1);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Places' }));
    fireEvent.click(screen.getByRole('option', { name: 'Everything in Hillside house' }));
    expect(codes(printed())).toHaveLength(housePlaces.length);
  });

  it('leaves archived places out, unless one is the place chosen', async () => {
    const old = place({ id: 'old', name: 'Old bin', parentId: 'pantry', path: ['Pantry', 'Old bin'], archivedAt: '2027-01-01T00:00:00.000Z' });
    const answers = { 'GET /properties/h/places': [...housePlaces, old] };
    renderAt('/properties/h/labels?place=old', { answers });

    await preview();
    expect(codes(printed()).map((svg) => svg.getAttribute('aria-label'))).toEqual(['QR code for Old bin']);
  });

  it.each([
    ['62x29', '62mm 29mm', '62mm', '29mm'],
    ['50x25', '50mm 25mm', '50mm', '25mm'],
    ['a4', '210mm 297mm', '63.5mm', '33.9mm'],
    ['letter', '215.9mm 279.4mm', '66.7mm', '31.75mm'],
  ])('sets the page and label size for %s', async (size, page, width, height) => {
    renderAt(`/properties/h/labels?size=${size}`);

    await preview();
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('').replace(/\s+/g, '');
    expect(css).toContain(`@page{size:${page.replace(/\s/g, '')};margin:0;}`);
    const label = printed().querySelector<HTMLElement>('.label')!;
    expect([label.style.width, label.style.height]).toEqual([width, height]);
    const code = parseFloat(label.querySelector<SVGElement>('svg')!.style.width);
    expect(code).toBeGreaterThanOrEqual(25);
  });

  it('puts 24 labels on a sheet', async () => {
    const many = Array.from({ length: 30 }, (_, i) => place({ id: `p${i}`, name: `Box ${i}`, path: [`Box ${i}`] }));
    renderAt('/properties/h/labels?size=a4', { answers: { 'GET /properties/h/places': many } });

    await preview();
    expect([...printed().querySelectorAll('.label-sheet')].map((sheet) => sheet.querySelectorAll('.label').length)).toEqual([24, 6]);
  });

  it('falls back to the first size for a size it does not have', async () => {
    renderAt('/properties/h/labels?size=toString');

    await preview();
    expect(printed().querySelector('.label')).toHaveStyle({ width: '62mm' });
  });

  it('prints from the Print button', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderAt('/properties/h/labels');

    await preview();
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalled();
    print.mockRestore();
  });
});

describe('labels on the Properties page', () => {
  it('lets a viewer print but not replace', async () => {
    renderAt('/properties/h/places/rack', { permissions: ['places:read'] });

    expect(await screen.findByRole('link', { name: 'Print place labels' })).toHaveAttribute('href', '/properties/h/labels?place=rack');
    expect(screen.queryByRole('button', { name: 'Replace this label' })).not.toBeInTheDocument();
  });

  it('asks before replacing a label, then offers the new one', async () => {
    const host = renderAt('/properties/h/places/rack', { answers: { 'POST /places/rack/label': { ...housePlaces[1], labelCode: 'new' } } });

    fireEvent.click(await screen.findByRole('button', { name: 'Replace this label' }));
    expect(host.requests.filter((r) => r.method === 'POST')).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Replace label' }));

    expect(await screen.findByRole('link', { name: 'Print it' })).toHaveAttribute('href', '/properties/h/labels?place=rack&only=1');
    expect(host.requests.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/places/rack/label']);
  });
});

describe('LabelRedirectPage', () => {
  it('opens the place of a scanned label, archived or not', async () => {
    const attic = place({ id: 'attic', name: 'Attic', path: ['Attic'], archivedAt: '2027-01-01T00:00:00.000Z' });
    renderAt('/l/ABC123', {
      answers: { 'GET /places/by-label/ABC123': { id: 'attic', propertyId: 'h' }, 'GET /properties/h/places': [...housePlaces, attic] },
    });

    await waitFor(() => expect(address()).toBe('/properties/h/places/attic'));
    expect(await screen.findByRole('region', { name: 'Attic' })).toHaveTextContent('This place is archived.');
  });

  it('says not found for an unknown, replaced or foreign code', async () => {
    renderAt('/l/nope', {
      answers: {
        'GET /places/by-label/nope': () => {
          throw createTestApiError(404, 'Not found');
        },
      },
    });

    expect(await screen.findByText(/^Not found\./)).toBeInTheDocument();
    expect(address()).toBe('/l/nope');
  });
});
