import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { SearchFormProvider } from '../../contexts/SearchFormContext';
import { BooleanSearchPanel } from './BooleanSearchPanel';
import { NameSearchForm } from '../name-search/NameSearchForm';
import { createEmptyNameForm, type NameFormData } from '../../utils/namePatterns';

/**
 * Each search form is headed by what it searches for (Terms, Name) and,
 * once it is no longer as it starts, a Clear Form button. Switching between
 * AND and OR is not a change to the form.
 */
vi.mock('../../contexts/OperatingModeContext', () => ({
  useOperatingMode: () => ({ capabilities: { wildcard_grammar: 'glob' }, refreshCapabilities: vi.fn() }),
}));

const clear = () => screen.queryByRole('button', { name: 'Clear Form' });

describe('the Boolean form', () => {
  function renderPanel() {
    render(
      <SearchFormProvider>
        <BooleanSearchPanel onSearch={() => {}} onClearForm={() => {}} loading={false} showToast={() => {}} />
      </SearchFormProvider>
    );
  }

  it('is headed Terms, with no Clear Form as it starts', () => {
    renderPanel();
    expect(screen.getByText('Terms')).toBeInTheDocument();
    expect(clear()).toBeNull();
  });

  it('switching from AND to OR is not a change', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'OR' }));
    expect(clear()).toBeNull();
  });

  it('typing a word is, and Clear Form empties it', () => {
    renderPanel();
    const input = document.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'قال' } });
    expect(clear()).not.toBeNull();
    fireEvent.click(clear()!);
    expect((document.querySelector('input[type="text"]') as HTMLInputElement).value).toBe('');
    expect(clear()).toBeNull();
  });

  it('adding a term is', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /Add/ }));
    expect(clear()).not.toBeNull();
  });
});

describe('the Names form', () => {
  function Shell() {
    const [forms, setForms] = useState<NameFormData[]>([createEmptyNameForm('form-0')]);
    return <NameSearchForm forms={forms} onFormsChange={setForms} onSearch={() => {}} loading={false} generatedPatterns={[]} />;
  }

  it('is headed Name, with no Clear Form as it starts and none at its foot', () => {
    render(<Shell />);
    expect(screen.getByText('Name')).toBeInTheDocument();
    expect(clear()).toBeNull();
    expect(screen.queryByText('Reset Search')).toBeNull();
  });

  it('shows Clear Form once a name is typed, and it empties the form', () => {
    render(<Shell />);
    const input = document.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'أبو بكر' } });
    expect(clear()).not.toBeNull();
    fireEvent.click(clear()!);
    expect((document.querySelector('input[type="text"]') as HTMLInputElement).value).toBe('');
    expect(clear()).toBeNull();
  });

  it('keeps its looser forms together under Advanced options, closed, and without the ism alone', () => {
    render(<Shell />);
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Advanced options' }));
    const options = [...screen.getByTestId('name-advanced').querySelectorAll('label > span.text-app-text-primary')].map((l) => l.textContent);
    expect(options).toEqual(['Include kunya + nisba', 'Include kunya + first name', 'Include first name + nisba', 'Include first two names']);
  });

  it('shows Clear Form once an option is ticked', () => {
    render(<Shell />);
    fireEvent.click(screen.getByRole('button', { name: 'Advanced options' }));
    fireEvent.click(document.querySelector('input[type="checkbox"]') as HTMLInputElement);
    expect(clear()).not.toBeNull();
  });

  it('has a laqab field and a death year that takes digits only', () => {
    render(<Shell />);
    fireEvent.change(screen.getByLabelText('لقب'), { target: { value: 'الحافظ' } });
    expect(clear()).not.toBeNull();
    const death = screen.getByLabelText('Death year (AH)') as HTMLInputElement;
    fireEvent.change(death, { target: { value: '4x00' } });
    expect(death.value).toBe('400');
  });
});
