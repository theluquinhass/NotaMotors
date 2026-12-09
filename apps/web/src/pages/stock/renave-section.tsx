import { zodResolver } from '@hookform/resolvers/zod';
import {
  ENTRY_CHECK_KIND_LABELS,
  renaveChecklist,
  renaveDocumentsInputSchema,
  SELLER_SIGNATURE_KIND_LABELS,
  type RenaveDocumentsFormValues,
  type RenaveDocumentsInput,
  type RenaveDocumentsResponse,
  type StockEntryDetailResponse,
} from '@notamotors/shared';
import { useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { api } from '../../api/client';
import { applyServerErrors } from '../../components/form-errors';
import { formatDate } from '../../format';
import { RenaveFields, renaveToForm } from './renave-fields';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** "2026-11-20T14:30" → "20/11/2026 14:30"; "2026-11-20" → "20/11/2026". */
function formatSignedAt(v: string): string {
  const [date, time] = v.split('T');
  return time ? `${formatDate(date!)} ${time}` : formatDate(date!);
}

/** Código de segurança mascarado, com botão para mostrar (só o dono recebe o código). */
function SecurityCode({ documents }: { documents: RenaveDocumentsResponse }) {
  const [visible, setVisible] = useState(false);
  if (!documents.hasCrvSecurityCode) return <>Não informado</>;
  if (documents.crvSecurityCode === null) return <>Informado (só o dono vê)</>;
  return (
    <span className="inline-actions">
      <span className="mono">{visible ? documents.crvSecurityCode : '••••••••'}</span>
      <button type="button" className="link-button" onClick={() => setVisible((v) => !v)}>
        {visible ? 'Esconder' : 'Mostrar'}
      </button>
    </span>
  );
}

function DocumentsForm({
  entry,
  onSaved,
  onCancel,
}: {
  entry: StockEntryDetailResponse;
  onSaved: (data: StockEntryDetailResponse) => void;
  onCancel: () => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<RenaveDocumentsFormValues, unknown, RenaveDocumentsInput>({
    resolver: zodResolver(renaveDocumentsInputSchema),
    defaultValues: renaveToForm(entry.acquisition!.documents),
  });
  const signatureKind = useWatch({ control, name: 'sellerSignatureKind' });

  const onSubmit = handleSubmit(async (input) => {
    try {
      onSaved(
        await api<StockEntryDetailResponse>(`/stock/${entry.id}/documents`, {
          method: 'PUT',
          body: input,
        }),
      );
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  return (
    <form className="subform" onSubmit={onSubmit} noValidate aria-label="Dados para o RENAVE">
      <fieldset disabled={isSubmitting}>
        <RenaveFields
          register={(name) => register(name)}
          errors={errors}
          signatureKind={signatureKind}
        />
        {errors.root ? (
          <p className="form-error" role="alert">
            {errors.root.message}
          </p>
        ) : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="button primary inline">
            {isSubmitting ? 'Salvando…' : 'Salvar dados'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

/**
 * O que o RENAVE vai pedir desta compra e da venda futura (Res. Contran 1.026/2026, arts. 15
 * e 18), com o que já foi preenchido. A lista é calculada na tela, nunca gravada.
 */
export function RenaveSection({
  entry,
  canEdit,
  onSaved,
}: {
  entry: StockEntryDetailResponse;
  canEdit: boolean;
  onSaved: (data: StockEntryDetailResponse) => void;
}) {
  const [editing, setEditing] = useState(false);
  const a = entry.acquisition;
  if (!a) return null;
  const d = a.documents;
  const items = renaveChecklist(a);
  const missing = items.filter((i) => !i.done).length;
  const editable = canEdit && entry.status !== 'sold';

  return (
    <section className="card" aria-labelledby="renave-title">
      <h2 id="renave-title">Dados para o RENAVE</h2>
      <p className="field-hint section-hint">
        {missing === 0
          ? 'Tudo pronto para o registro no RENAVE.'
          : `${missing === 1 ? 'Falta 1 item' : `Faltam ${missing} itens`} para o registro no RENAVE.`}
      </p>
      <ul className="checklist" aria-label="Itens do RENAVE">
        {items.map((i) => (
          <li key={i.key} className={i.done ? 'done' : undefined}>
            <span className="sr-only">{i.done ? 'Feito:' : 'Falta:'}</span>
            {i.label}
          </li>
        ))}
      </ul>

      {editing ? (
        <DocumentsForm
          entry={entry}
          onCancel={() => setEditing(false)}
          onSaved={(data) => {
            onSaved(data);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <dl className="details">
            <Detail label="Número do CRV">{d.crvNumber ?? 'Não informado'}</Detail>
            <Detail label="Código de segurança">
              <SecurityCode documents={d} />
            </Detail>
            <Detail label="Assinatura do vendedor">
              {d.sellerSignatureKind && d.sellerSignedAt
                ? `${SELLER_SIGNATURE_KIND_LABELS[d.sellerSignatureKind]}, ${formatSignedAt(d.sellerSignedAt)}`
                : 'Não informada'}
            </Detail>
            <Detail label="Conferência na entrada">
              {d.entryCheckKind
                ? [
                    ENTRY_CHECK_KIND_LABELS[d.entryCheckKind],
                    d.entryCheckReference,
                    d.entryCheckOn ? formatDate(d.entryCheckOn) : null,
                  ]
                    .filter(Boolean)
                    .join(', ')
                : 'Não feita'}
            </Detail>
          </dl>
          {editable ? (
            <div className="section-actions">
              <button type="button" className="button" onClick={() => setEditing(true)}>
                {missing === 0 ? 'Editar dados' : 'Preencher dados'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
