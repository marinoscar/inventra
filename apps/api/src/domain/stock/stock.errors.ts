import { NotFoundException } from '@nestjs/common';

/** Another household's record answers the same as a missing one. */
export const lotNotFound = () => new NotFoundException('Lot not found');
