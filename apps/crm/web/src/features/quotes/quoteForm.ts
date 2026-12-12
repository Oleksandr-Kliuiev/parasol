import { blankToNull } from '../../shared/utils/format';
import { emptyLine, lineIssue, pricedOnSave, quoteNumber, toDraft, usedLine, type LineDraft } from './lineDraft';
import type { Quote, QuoteRequest } from './types';

export interface FormState {
  organization: { id: string; name: string } | null;
  contactId: string;
  title: string;
  ownerId: string | null;
  ownerName: string | null;
  language: string;
  validUntil: string;
  termMonths: string;
  templateId: string;
  introText: string;
  termsText: string;
  customerReference: string;
  lines: LineDraft[];
}

export function emptyForm(organization: { id: string; name: string } | null): FormState {
  return {
    organization,
    contactId: '',
    title: '',
    ownerId: null,
    ownerName: null,
    language: 'nb',
    validUntil: '',
    termMonths: '12',
    templateId: '',
    introText: '',
    termsText: '',
    customerReference: '',
    lines: [emptyLine()],
  };
}

export function formOf(quote: Quote): FormState {
  return {
    organization: { id: quote.organization.id, name: quote.organization.name },
    contactId: quote.contactId ?? '',
    title: quote.title,
    ownerId: quote.owner?.id ?? null,
    ownerName: quote.owner?.name ?? null,
    language: quote.language,
    validUntil: quote.validUntil,
    termMonths: String(quote.termMonths),
    templateId: '',
    introText: quote.introText ?? '',
    termsText: quote.termsText ?? '',
    customerReference: quote.customerReference ?? '',
    lines: quote.lines.map(toDraft),
  };
}

export function requestOf(form: FormState, opportunityId: string | null): QuoteRequest {
  if (form.lines.some(lineIssue)) throw new Error('Incomplete quote line');
  return {
    organizationId: form.organization?.id ?? '',
    contactId: form.contactId === '' ? null : form.contactId,
    opportunityId,
    title: form.title.trim(),
    ownerId: form.ownerId,
    language: form.language,
    validUntil: form.validUntil === '' ? null : form.validUntil,
    termMonths: Number(form.termMonths) || 0,
    templateId: form.templateId === '' ? null : form.templateId,
    introText: blankToNull(form.introText),
    termsText: blankToNull(form.termsText),
    customerReference: blankToNull(form.customerReference),
    lines: form.lines
      .filter(usedLine)
      .map((line) => ({
        productId: line.productId,
        sku: line.sku,
        name: line.name.trim() || line.product?.name || '',
        description: blankToNull(line.description),
        quantity: quoteNumber(line.quantity),
        unitPrice: pricedOnSave(line) ? null : quoteNumber(line.unitPrice),
        discountPct: quoteNumber(line.discountPct),
        recurrence: line.recurrence,
        vatRate: line.vatRate,
      })),
  };
}
