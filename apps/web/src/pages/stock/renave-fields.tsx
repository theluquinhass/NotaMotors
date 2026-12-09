import {
  ENTRY_CHECK_KIND_LABELS,
  ENTRY_CHECK_KINDS,
  SELLER_SIGNATURE_KIND_LABELS,
  SELLER_SIGNATURE_KINDS,
  type RenaveDocumentsFormValues,
  type RenaveDocumentsResponse,
} from '@notamotors/shared';
import type { FieldErrors, UseFormRegisterReturn } from 'react-hook-form';
import { Field } from '../../components/field';
import { SelectField } from '../../components/select-field';

export const EMPTY_RENAVE_FORM: RenaveDocumentsFormValues = {
  crvNumber: '',
  crvSecurityCode: '',
  sellerSignatureKind: '',
  sellerSignedAt: '',
  entryCheckKind: '',
  entryCheckReference: '',
  entryCheckOn: '',
};

/** Valores do formulário a partir do que está salvo (o código só vem para o dono). */
export function renaveToForm(d: RenaveDocumentsResponse): RenaveDocumentsFormValues {
  return {
    crvNumber: d.crvNumber ?? '',
    crvSecurityCode: d.crvSecurityCode ?? '',
    sellerSignatureKind: d.sellerSignatureKind ?? '',
    sellerSignedAt: d.sellerSignedAt ?? '',
    entryCheckKind: d.entryCheckKind ?? '',
    entryCheckReference: d.entryCheckReference ?? '',
    entryCheckOn: d.entryCheckOn ?? '',
  };
}

interface RenaveFieldsProps {
  /** `register` já com o prefixo certo (ex.: `documents.` na entrada por compra). */
  register: (name: keyof RenaveDocumentsFormValues) => UseFormRegisterReturn;
  errors: FieldErrors<RenaveDocumentsFormValues> | undefined;
  /** Forma de assinatura escolhida: eletrônica pede data e hora; firma, só a data. */
  signatureKind: string | null | undefined;
}

/** CRV, assinatura do vendedor e conferência de entrada (Res. Contran 1.026/2026). */
export function RenaveFields({ register, errors, signatureKind }: RenaveFieldsProps) {
  const electronic = signatureKind === 'electronic';
  return (
    <div className="grid-3">
      <Field
        label="Número do CRV"
        inputMode="numeric"
        autoComplete="off"
        registration={register('crvNumber')}
        error={errors?.crvNumber}
      />
      <Field
        label="Código de segurança do CRV"
        inputMode="numeric"
        autoComplete="off"
        hint="Só o dono da loja vê este código"
        registration={register('crvSecurityCode')}
        error={errors?.crvSecurityCode}
      />
      <SelectField
        label="Como o vendedor assinou"
        placeholder="Não informado"
        options={SELLER_SIGNATURE_KINDS.map((k) => ({
          value: k,
          label: SELLER_SIGNATURE_KIND_LABELS[k],
        }))}
        registration={register('sellerSignatureKind')}
        error={errors?.sellerSignatureKind}
      />
      <Field
        key={electronic ? 'datetime' : 'date'}
        label={electronic ? 'Data e hora da assinatura' : 'Data da assinatura'}
        type={electronic ? 'datetime-local' : 'date'}
        hint={electronic ? 'Horário de Brasília' : 'Data do reconhecimento de firma'}
        registration={register('sellerSignedAt')}
        error={errors?.sellerSignedAt}
      />
      <SelectField
        label="Conferência na entrada"
        placeholder="Não feita"
        options={ENTRY_CHECK_KINDS.map((k) => ({ value: k, label: ENTRY_CHECK_KIND_LABELS[k] }))}
        registration={register('entryCheckKind')}
        error={errors?.entryCheckKind}
      />
      <Field
        label="Protocolo ou nº do laudo"
        autoComplete="off"
        hint="Opcional"
        registration={register('entryCheckReference')}
        error={errors?.entryCheckReference}
      />
      <Field
        label="Data da conferência"
        type="date"
        hint="Opcional"
        registration={register('entryCheckOn')}
        error={errors?.entryCheckOn}
      />
    </div>
  );
}
