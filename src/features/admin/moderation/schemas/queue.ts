import { z } from 'zod';
import { first, lenient, pageNumber, type SearchParams } from '../../schemas/list-params';
import { REVIEW_KINDS, type ReviewKind } from './review';

/** Éléments à vérifier affichés par page. */
export const QUEUE_PAGE_SIZE = 20;

export type QueueFilters = { kind: ReviewKind; page: number };

export function parseQueueFilters(params: SearchParams): QueueFilters {
  return {
    kind: lenient(z.enum(REVIEW_KINDS), first(params, 'kind')) ?? 'restaurant',
    page: pageNumber(params),
  };
}
