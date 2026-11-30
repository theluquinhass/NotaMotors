import { zodResolver } from '@hookform/resolvers/zod';
import {
  saleCancelInputSchema,
  saleInvoiceInputSchema,
  type SaleCancelInput,
  type SaleInvoiceInput,
} from '@notamotors/shared';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Field } from '../../components/field';
import { applyServerErrors } from '../../components/form-errors';
import { formatNfeKey } from '../../format';

/** Motivo do cancelamento (ou do descarte do rascunho). */
export function CancelForm({
  title,
  submitLabel,
  onSubmit,
  onBack,
}: {
  title: string;
  submitLabel: string;
  onSubmit: (input: SaleCancelInput) => Promise<unknown>;
  onBack: () => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SaleCancelInput>({
    resolver: zodResolver(saleCancelInputSchema),
    defaultValues: { reason: '' },
  });
  const submit = handleSubmit(async (input) => {
    try {
      await onSubmit(input);
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });
  return (
    <form className="subform" onSubmit={submit} noValidate aria-label={title}>
      <fieldset disabled={isSubmitting}>
        <Field label="Motivo" registration={register('reason')} error={errors.reason} />
        {errors.root ? (
          <p className="form-error" role="alert">
            {errors.root.message}
          </p>
        ) : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onBack}>
            Voltar
          </button>
          <button type="submit" className="button primary inline">
            {isSubmitting ? 'Salvando…' : submitLabel}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

/** Chave da nota emitida fora do sistema (até o marco 2). */
export function InvoiceForm({
  current,
  onSubmit,
}: {
  current: string | null;
  onSubmit: (input: SaleInvoiceInput) => Promise<unknown>;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm<z.input<typeof saleInvoiceInputSchema>, unknown, SaleInvoiceInput>({
    resolver: zodResolver(saleInvoiceInputSchema),
    defaultValues: { externalInvoiceKey: current ? formatNfeKey(current) : '' },
  });
  const submit = handleSubmit(async (input) => {
    try {
      await onSubmit(input);
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });
  return (
    <form onSubmit={submit} noValidate aria-label="Nota fiscal da venda">
      <fieldset disabled={isSubmitting}>
        <Field
          label="Chave da nota emitida (fora do NotaMotors)"
          hint="44 números. A emissão pelo NotaMotors chega numa próxima etapa."
          inputMode="numeric"
          registration={register('externalInvoiceKey')}
          error={errors.externalInvoiceKey}
        />
        {errors.root ? (
          <p className="form-error" role="alert">
            {errors.root.message}
          </p>
        ) : null}
        {isSubmitSuccessful ? (
          <p className="form-success" role="status">
            Chave salva.
          </p>
        ) : null}
        <div className="form-actions">
          <button type="submit" className="button">
            {isSubmitting ? 'Salvando…' : 'Salvar chave'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
