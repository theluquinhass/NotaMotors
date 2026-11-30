import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type ReactNode } from 'react';

export interface PickerOption {
  id: string;
  title: string;
  meta?: string;
}

interface SearchPickerProps {
  label: string;
  placeholder: string;
  /** Chave do cache (ex.: 'parties'); a busca entra junto. */
  queryKey: string;
  search: (term: string) => Promise<PickerOption[]>;
  value: PickerOption | null;
  onChange: (option: PickerOption | null) => void;
  error?: string;
  /** Mostrado quando a busca não encontra nada (ex.: link para cadastrar). */
  notFound?: ReactNode;
}

/** Campo de escolha com busca na API: digita, escolhe um resultado, pode trocar depois. */
export function SearchPicker({
  label,
  placeholder,
  queryKey,
  search,
  value,
  onChange,
  error,
  notFound,
}: SearchPickerProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');

  // Espera a pessoa parar de digitar antes de buscar.
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const results = useQuery({
    queryKey: [queryKey, 'picker', term],
    queryFn: () => search(term),
    enabled: term.length > 0 && !value,
  });

  const errorId = `${id}-error`;

  if (value) {
    return (
      <div className="field">
        <span className="field-label" id={`${id}-label`}>
          {label}
        </span>
        <div className="picker-selected" aria-labelledby={`${id}-label`}>
          <div>
            <span className="list-title">{value.title}</span>
            {value.meta ? <span className="list-meta">{value.meta}</span> : null}
          </div>
          <button
            type="button"
            className="button"
            onClick={() => {
              onChange(null);
              setText('');
            }}
          >
            Trocar
          </button>
        </div>
        {error ? (
          <p id={errorId} className="field-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="search"
        autoComplete="off"
        placeholder={placeholder}
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => setText(e.target.value)}
      />
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {term && results.isFetching && !results.data ? <p role="status">Buscando…</p> : null}
      {term && results.data && results.data.length === 0 ? (
        <p className="field-hint">
          Nada encontrado para “{term}”. {notFound}
        </p>
      ) : null}
      {term && results.data && results.data.length > 0 ? (
        <ul className="picker-results" aria-label={`Resultados para ${label}`}>
          {results.data.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => onChange(o)}>
                <span className="list-title">{o.title}</span>
                {o.meta ? <span className="list-meta">{o.meta}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
