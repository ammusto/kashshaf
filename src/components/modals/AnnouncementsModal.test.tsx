import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import i18n from '../../i18n';
import { AnnouncementsModal } from './AnnouncementsModal';
import { localizeAnnouncement } from '../../utils/announcements';
import type { Announcement } from '../../types';

vi.mock('../../utils/openExternal', () => ({ openExternal: vi.fn(async () => {}) }));
import { openExternal } from '../../utils/openExternal';

const base: Announcement = {
  id: 'a1',
  title: 'Closed testing',
  body: 'Write to [me](mailto:someone@example.org).',
  body_format: 'markdown',
  type: 'info',
  priority: 'normal',
  target: 'all',
  min_app_version: null,
  max_app_version: null,
  starts_at: '2026-12-14T00:00:00Z',
  expires_at: null,
  dismissible: true,
  show_once: false,
  action: { label: 'Website', url: 'https://example.org' },
  translations: {
    ar: { title: 'اختبار مغلق', body: 'نص عربي.' },
    fr: { body: 'Texte français.' },
  },
};

afterEach(async () => {
  await i18n.changeLanguage('en');
  vi.clearAllMocks();
});

describe('an announcement in the interface language', () => {
  it('uses the translation, falls back part by part, and is English otherwise', () => {
    expect(localizeAnnouncement(base, 'ar')).toEqual({ title: 'اختبار مغلق', body: 'نص عربي.', actionLabel: 'Website', lang: 'ar' });
    expect(localizeAnnouncement(base, 'fr-FR')).toEqual({ title: 'Closed testing', body: 'Texte français.', actionLabel: 'Website', lang: 'fr' });
    expect(localizeAnnouncement(base, 'de').lang).toBe('en');
    expect(localizeAnnouncement({ ...base, translations: undefined }, 'ar').body).toBe(base.body);
  });

  it('shows the Arabic text right to left when the interface is Arabic', async () => {
    await i18n.changeLanguage('ar');
    render(<AnnouncementsModal announcements={[base]} onDismiss={() => {}} />);
    const body = screen.getByTestId('announcement-body');
    expect(body).toHaveTextContent('نص عربي.');
    expect(body).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('heading', { name: 'اختبار مغلق' })).toBeInTheDocument();
  });

  it('opens a link in the body outside the app', () => {
    render(<AnnouncementsModal announcements={[base]} onDismiss={() => {}} />);
    fireEvent.click(screen.getByRole('link', { name: 'me' }));
    expect(openExternal).toHaveBeenCalledWith('mailto:someone@example.org');
  });
});

describe('past announcements', () => {
  const old: Announcement = { ...base, id: 'old', title: 'Introducing the beta', body: 'An earlier note.', starts_at: '2026-01-10T00:00:00Z', translations: null };

  it('are hidden until asked for, then listed with title and content', () => {
    render(<AnnouncementsModal announcements={[base]} past={[old]} onDismiss={() => {}} />);
    expect(screen.queryByText('An earlier note.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show past announcements (1)' }));
    expect(screen.getByTestId('past-announcements')).toHaveTextContent('Introducing the beta');
    expect(screen.getByText('An earlier note.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide past announcements (1)' }));
    expect(screen.queryByText('An earlier note.')).not.toBeInTheDocument();
  });

  it('offer nothing when there are none', () => {
    render(<AnnouncementsModal announcements={[base]} onDismiss={() => {}} />);
    expect(screen.queryByRole('button', { name: /past announcements/ })).not.toBeInTheDocument();
  });
});

describe('"Don\'t show on startup"', () => {
  it('can be ticked when nothing is forced', () => {
    const onDismiss = vi.fn();
    render(<AnnouncementsModal announcements={[base]} onDismiss={onDismiss} />);
    const box = screen.getByRole('checkbox');
    expect(box).toBeEnabled();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledWith(true, ['a1']);
  });

  it('is greyed out beside a forced announcement, and dismissing never sets it', () => {
    const onDismiss = vi.fn();
    render(<AnnouncementsModal announcements={[{ ...base, priority: 'forced' }]} onDismiss={onDismiss} />);
    const box = screen.getByRole('checkbox');
    expect(box).toBeDisabled();
    expect(box).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledWith(false, ['a1']);
  });
});
