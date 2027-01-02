import { ConflictException, Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { stockError } from '../stock/stock.errors';
import { captureError, captureNotFound } from './capture.errors';
import { CaptureReader } from './capture.reader';
import { CaptureRecovery } from './capture.recovery';
import { LIMITS, lockAcceptKey, lockSession } from './capture.scope';
import type { AcceptPlaceInput, AcceptedPlace } from './capture.schemas';
import { namesake } from './place.map';

type Tx = Prisma.TransactionClient;

const requestHashOf = (sessionId: string, input: AcceptPlaceInput) =>
  createHash('sha256').update(JSON.stringify(['place', sessionId, input])).digest('hex');

/**
 * The one way a photo becomes a place. It writes no table of places or
 * evidence: it calls their commands inside one transaction, all or nothing.
 * It needs nothing from AI, so it also saves a capture that failed.
 */
@Injectable()
export class PlaceAcceptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly evidence: EvidenceService,
    private readonly reader: CaptureReader,
    private readonly recovery: CaptureRecovery,
  ) {}

  async accept(principal: Principal, sessionId: string, input: AcceptPlaceInput, key: string) {
    const requestHash = requestHashOf(sessionId, input);
    const accept = await inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        await lockAcceptKey(tx, orgId, key);
        const first = await tx.captureAccept.findUnique({ where: { orgId_idempotencyKey: { orgId, idempotencyKey: key } } });
        if (first) {
          if (first.requestHash !== requestHash) throw stockError('IDEMPOTENCY_KEY_REUSED');
          return { id: first.id, ...(first.result as unknown as AcceptedPlace) };
        }
        await lockSession(tx, sessionId);
        await this.recovery.failAbandonedCapture(tx, sessionId);
        const session = await tx.captureSession.findUnique({
          where: { id: sessionId },
          select: {
            purpose: true,
            status: true,
            photos: { where: { isLabel: false }, select: { evidenceId: true }, orderBy: { position: 'asc' } },
          },
        });
        if (!session) throw captureNotFound();
        if (session.purpose !== 'place' || (session.status !== 'ready' && session.status !== 'failed')) {
          throw captureError('CAPTURE_STATE');
        }

        const result = await this.save(principal, tx, input);
        for (const { evidenceId } of session.photos) {
          await this.evidence.addLink(principal, evidenceId, { placeId: result.placeId }, tx);
        }
        // What is photographed next starts in this place.
        await tx.captureSession.update({
          where: { id: sessionId },
          data: { status: 'done', failureCode: null, placeId: result.placeId },
        });
        const { id } = await tx.captureAccept.create({
          data: { orgId, sessionId, idempotencyKey: key, requestHash, result },
          select: { id: true },
        });
        return { id, ...result };
      },
      undefined,
      LIMITS,
    );
    return { accept, capture: await this.reader.get(principal, sessionId) };
  }

  /** The place (new, or the one named) and the ticked spots inside it. */
  private async save(principal: Principal, tx: Tx, input: AcceptPlaceInput): Promise<AcceptedPlace> {
    const existing = input.existingPlaceId;
    let placeId: string;
    let propertyId: string;
    if (existing) {
      await this.places.lockUsable(tx, existing);
      placeId = existing;
      propertyId = (await this.places.locate(tx, [existing])).get(existing)!.propertyId;
    } else {
      // The schema requires all three without `existingPlaceId`.
      const { propertyId: target, parentId = null, name, kind, description, extraDetails } = input;
      propertyId = target!;
      if (!input.createAnyway) {
        const taken = namesake(await this.places.directory(tx), propertyId, parentId, name!);
        if (taken) {
          throw new ConflictException({
            code: 'CAPTURE_PLACE_EXISTS',
            message: `You have a ${taken.path.at(-1)}. Add this photo to it?`,
            details: { placeId: taken.id, propertyName: taken.propertyName, path: taken.path },
          });
        }
      }
      const created = await this.places.create(
        principal,
        { propertyId, parentId, name: name!, kind: kind!, description, extraDetails },
        tx,
      );
      placeId = created.id;
    }

    const there = existing
      ? ((await this.places.directory(tx)).find((property) => property.id === propertyId)?.places ?? [])
      : [];
    const spots: AcceptedPlace['spots'] = [];
    for (const { name, kind } of input.spots) {
      const held = there.find((place) => place.parentId === placeId && place.name.toLowerCase() === name.toLowerCase());
      const id = held?.id ?? (await this.places.create(principal, { propertyId, parentId: placeId, name, kind }, tx)).id;
      spots.push({ placeId: id, name: held?.name ?? name, created: !held });
    }
    return { placeId, createdPlace: !existing, spots };
  }
}
