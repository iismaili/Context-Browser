import type { ValidationResult } from './validation';

/** Programs on this computer that the research needs. */
export const SERVICE_IDS = ['search', 'model', 'answers'] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

export const SERVICE_STATES = ['starting', 'running', 'external', 'missing', 'failed'] as const;
/** external: already running when the app needed it, so the app never stops it. */
export type ServiceState = (typeof SERVICE_STATES)[number];

export interface ServiceStatus {
  id: ServiceId;
  state: ServiceState;
  /** What went wrong or what to install; empty when all is well. */
  detail: string;
}

const isServiceId = (value: unknown): value is ServiceId =>
  SERVICE_IDS.includes(value as ServiceId);

export function validateServiceId(payload: unknown): ValidationResult<ServiceId> {
  return isServiceId(payload)
    ? { ok: true, value: payload }
    : { ok: false, message: 'Geçersiz servis.' };
}

export function isServiceList(value: unknown): value is ServiceStatus[] {
  return (
    Array.isArray(value) &&
    value.length <= SERVICE_IDS.length &&
    value.every(
      (item: Partial<ServiceStatus> | null) =>
        typeof item === 'object' &&
        item !== null &&
        isServiceId(item.id) &&
        SERVICE_STATES.includes(item.state as ServiceState) &&
        typeof item.detail === 'string' &&
        item.detail.length <= 500,
    )
  );
}
