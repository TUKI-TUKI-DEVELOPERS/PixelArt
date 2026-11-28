import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import CustomPhotobookCodeAccessClient from './CustomPhotobookCodeAccessClient';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));

describe('CustomPhotobookCodeAccessClient', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('prefills a normalized code from the ?code= link without submitting it', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState({}, '', '/photobooks/acceso?code=abcd-efgh jklm');

    render(<CustomPhotobookCodeAccessClient />);

    const input = screen.getByLabelText('Código de acceso') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('ABCD-EFGH-JKLM'));
    expect((screen.getByRole('button', { name: 'Continuar a mi photobook' }) as HTMLButtonElement).disabled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('starts empty when the link carries no code', () => {
    window.history.replaceState({}, '', '/photobooks/acceso');

    render(<CustomPhotobookCodeAccessClient />);

    expect((screen.getByLabelText('Código de acceso') as HTMLInputElement).value).toBe('');
  });
});
