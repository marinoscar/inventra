import { Module } from '@nestjs/common';

/**
 * How much of a product is held, where, and every change to it.
 *
 * Owns:
 * - Stock lot: a quantity of one product in one place, with its own dates.
 * - Movement: receive, use, move, adjust or dispose.
 * - Purchase: where things came from, for how much, and until when they can go back.
 *
 * Rules:
 * - Movements are append-only. A mistake is corrected by a new movement.
 * - A balance changes only in the same transaction as its movement, and never goes below zero.
 * - Every command takes an idempotency key.
 *
 * Status: skeleton, no routes or tables yet. Built by E03, issue #4 (lots: E02, issue #3; purchases: E10, issue #58).
 */
@Module({})
export class StockModule {}
