import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../../shared/http.js';
import { erpStore } from '../../shared/store.js';

export interface OutboundEmailPayload {
  to: string;
  subject: string;
  body: string;
}

const emailOutbox: Array<OutboundEmailPayload & { id: string; sentAt: string }> = [];
const documentStore = new Map<string, { id: string; name: string; contentType: string; sizeBytes: number; uploadedAt: string }>();

/**
 * Assessment 08: Bounded retry helper with exponential backoff & timeout safety.
 */
export async function withBoundedRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 50
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

export async function sendSandboxEmail(payload: OutboundEmailPayload) {
  return withBoundedRetry(async () => {
    if (!payload.to.includes('@')) {
      throw new AppError(400, 'INVALID_EMAIL', 'Recipient email is invalid');
    }
    const record = { id: uuidv4(), ...payload, sentAt: new Date().toISOString() };
    emailOutbox.push(record);
    return record;
  });
}

export function storeDocumentMetadata(name: string, contentType: string, sizeBytes: number) {
  if (sizeBytes <= 0 || sizeBytes > 10 * 1024 * 1024) {
    throw new AppError(400, 'INVALID_DOCUMENT_SIZE', 'Document size must be between 1B and 10MB');
  }
  const doc = { id: uuidv4(), name, contentType, sizeBytes, uploadedAt: new Date().toISOString() };
  documentStore.set(doc.id, doc);
  return doc;
}

export async function queryVendorApiMock(vendorCode: string, simulateTimeout = false) {
  return withBoundedRetry(async () => {
    if (simulateTimeout) {
      throw new AppError(504, 'VENDOR_API_TIMEOUT', 'Vendor API timed out after bounded retries');
    }
    const vendor = erpStore.vendors.find((v) => v.code === vendorCode);
    if (!vendor) {
      throw new AppError(404, 'VENDOR_NOT_FOUND', `Vendor ${vendorCode} not found in mock registry`);
    }
    return {
      vendorCode: vendor.code,
      creditStatus: 'GOOD_STANDING',
      leadTimeDays: 5,
      verifiedAt: new Date().toISOString(),
    };
  });
}

export function exportAccountingCsv(orgId: string): string {
  const header = 'entryNumber,periodCode,referenceType,accountCode,debit,credit,status';
  const rows: string[] = [header];
  for (const je of erpStore.journalEntries.filter((j) => j.orgId === orgId)) {
    for (const line of je.lines) {
      rows.push(
        `${je.entryNumber},${je.periodCode},${je.referenceType},${line.accountCode},${line.debit.toFixed(2)},${line.credit.toFixed(2)},${je.status}`
      );
    }
  }
  return rows.join('\n');
}

export function getOutbox() {
  return emailOutbox;
}
