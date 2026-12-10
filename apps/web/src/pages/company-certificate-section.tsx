import {
  CERTIFICATE_EXPIRY_WARNING_DAYS,
  CERTIFICATE_MAX_BYTES,
  formatCnpj,
  type StoreCertificateSummary,
  type StoreFiscalResponse,
} from '@notamotors/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, ApiError } from '../api/client';
import { Field } from '../components/field';
import { applyServerErrors } from '../components/form-errors';

interface CertificateForm {
  fileBase64: FileList | undefined;
  password: string;
}

const brDate = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/** Conteúdo do arquivo em base64 (sem o prefixo "data:...;base64,"). */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('Não foi possível ler o arquivo'));
    reader.readAsDataURL(file);
  });
}

function CertificateStatus({ certificate }: { certificate: StoreCertificateSummary }) {
  if (!certificate.matchesStoreCnpj) {
    return (
      <p className="form-error" role="alert">
        Este certificado é do CNPJ {formatCnpj(certificate.cnpj)}, diferente do CNPJ da empresa.
        Envie o certificado do CNPJ atual.
      </p>
    );
  }
  if (certificate.daysToExpire < 0) {
    return (
      <p className="form-error" role="alert">
        Certificado vencido em {brDate(certificate.validTo)}. Sem ele, a loja não emite nota. Renove
        com a sua certificadora e envie o novo arquivo.
      </p>
    );
  }
  if (certificate.daysToExpire <= CERTIFICATE_EXPIRY_WARNING_DAYS) {
    const days = certificate.daysToExpire;
    const when =
      days === 0
        ? 'O certificado vence hoje.'
        : `O certificado vence em ${days} dia${days === 1 ? '' : 's'}.`;
    return (
      <p className="notice" role="status">
        {when} Renove com a sua certificadora e envie o novo arquivo.
      </p>
    );
  }
  return null;
}

/** Certificado digital A1 da empresa: resumo para todos, envio e remoção só para o dono. */
export function CertificateSection({
  fiscal,
  isOwner,
  queryKey,
}: {
  fiscal: StoreFiscalResponse;
  isOwner: boolean;
  queryKey: readonly unknown[];
}) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const { certificate } = fiscal;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<CertificateForm>({ defaultValues: { password: '' } });

  const updated = (data: StoreFiscalResponse, text: string) => {
    queryClient.setQueryData(queryKey, data);
    void queryClient.invalidateQueries({ queryKey: ['stores', 'current'], exact: true });
    setMessage(text);
  };

  const onSubmit = handleSubmit(async ({ fileBase64: files, password }) => {
    setMessage(null);
    clearErrors();
    const file = files?.[0];
    if (!file) {
      setError('fileBase64', { message: 'Escolha o arquivo do certificado' });
      return;
    }
    if (file.size > CERTIFICATE_MAX_BYTES) {
      setError('fileBase64', {
        message: 'Arquivo grande demais para um certificado A1 (máximo 50 KB)',
      });
      return;
    }
    try {
      const data = await api<StoreFiscalResponse>('/stores/current/certificate', {
        method: 'PUT',
        body: { fileBase64: await readAsBase64(file), password },
      });
      // A senha e o arquivo saem do formulário assim que o envio termina.
      reset({ fileBase64: undefined, password: '' });
      updated(data, 'Certificado salvo.');
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  const onRemove = async () => {
    if (!window.confirm('Remover o certificado digital? Sem ele, a loja não emite nota.')) return;
    setRemoving(true);
    setRemoveError(null);
    setMessage(null);
    try {
      updated(
        await api<StoreFiscalResponse>('/stores/current/certificate', { method: 'DELETE' }),
        'Certificado removido.',
      );
    } catch (error) {
      setRemoveError(error instanceof ApiError ? error.message : 'Algo deu errado. Tente de novo.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <section className="card stack" aria-labelledby="certificate-title">
      <h2 id="certificate-title">Certificado digital (A1)</h2>

      {certificate ? (
        <>
          <dl className="details">
            <div>
              <dt>Titular</dt>
              <dd>{certificate.holderName}</dd>
            </div>
            <div>
              <dt>CNPJ</dt>
              <dd>{formatCnpj(certificate.cnpj)}</dd>
            </div>
            <div>
              <dt>Válido até</dt>
              <dd>{brDate(certificate.validTo)}</dd>
            </div>
            <div>
              <dt>Enviado em</dt>
              <dd>{brDate(certificate.uploadedAt)}</dd>
            </div>
          </dl>
          <CertificateStatus certificate={certificate} />
        </>
      ) : (
        <p>
          Para emitir nota, a empresa precisa do certificado e-CNPJ do tipo A1 (arquivo .pfx ou
          .p12), comprado numa certificadora ICP-Brasil.
        </p>
      )}

      {message ? (
        <p className="form-success" role="status">
          {message}
        </p>
      ) : null}

      {isOwner ? (
        <form onSubmit={onSubmit} noValidate>
          <fieldset disabled={isSubmitting || removing}>
            <Field
              label="Arquivo do certificado"
              type="file"
              accept=".pfx,.p12,application/x-pkcs12"
              hint="Arquivo .pfx ou .p12 do e-CNPJ A1"
              registration={register('fileBase64')}
              error={errors.fileBase64}
            />
            <Field
              label="Senha do certificado"
              type="password"
              autoComplete="off"
              hint="Guardada criptografada; usada só para emitir as notas"
              registration={register('password', { required: 'Informe a senha do certificado' })}
              error={errors.password}
            />
            {errors.root ? (
              <p className="form-error" role="alert">
                {errors.root.message}
              </p>
            ) : null}
            {removeError ? (
              <p className="form-error" role="alert">
                {removeError}
              </p>
            ) : null}
            <div className="section-actions">
              <button type="submit" className="button primary">
                {isSubmitting
                  ? 'Enviando…'
                  : certificate
                    ? 'Trocar certificado'
                    : 'Enviar certificado'}
              </button>
              {certificate ? (
                <button type="button" className="button danger" onClick={() => void onRemove()}>
                  {removing ? 'Removendo…' : 'Remover certificado'}
                </button>
              ) : null}
            </div>
          </fieldset>
        </form>
      ) : (
        <p className="notice">Só o dono da loja pode enviar ou trocar o certificado.</p>
      )}
    </section>
  );
}
